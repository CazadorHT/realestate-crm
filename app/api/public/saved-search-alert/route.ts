import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";
import { redis } from "@/lib/redis";
import { sendAdminNotification } from "@/lib/telegram";
import {
  invalidateActiveLeadsMatchCache,
  notifyMatchingPropertiesForNewLead,
} from "@/lib/services/property-lead-alert";

const savedSearchAlertSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional().nullable(),
  lineId: z.string().trim().max(80).optional().nullable(),
  website_hp: z.string().optional().nullable(), // Honeypot
  filters: z.object({
    listingType: z.string().optional(),
    propertyType: z.string().optional(),
    area: z.string().optional(),
    maxPrice: z.string().optional(),
    minPrice: z.string().optional(),
    bedrooms: z.string().optional(),
    maxContract: z.string().optional(),
    petFriendly: z.boolean().optional(),
    nearTrain: z.boolean().optional(),
    transitStation: z.string().optional(),
    maxTransitDist: z.string().optional(),
    minFloor: z.string().optional(),
    keyword: z.string().optional(),
  }),
});

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = savedSearchAlertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "กรุณากรอกชื่อและช่องทางติดต่อให้ครบถ้วน" }, { status: 400 });
    }

    const data = parsed.data;
    // Honeypot check (silent success for bots)
    if (data.website_hp && data.website_hp.trim() !== "") {
      return NextResponse.json({ ok: true });
    }

    if (!data.phone?.trim() && !data.lineId?.trim()) {
      return NextResponse.json({ ok: false, error: "กรุณาระบุเบอร์โทรศัพท์หรือ LINE ID" }, { status: 400 });
    }

    // Rate limit: max 5 alerts per 10 minutes per IP
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (redis && ip !== "unknown") {
      try {
        const rlKey = `vcc_rl_saved_alert:${ip}`;
        const count = await redis.incr(rlKey);
        if (count === 1) await redis.expire(rlKey, 600);
        if (count > 5) {
          return NextResponse.json(
            { ok: false, error: "คุณส่งคำขอบ่อยเกินไป กรุณารอสักครู่" },
            { status: 429 },
          );
        }
      } catch {
        // Proceed if Redis unavailable
      }
    }

    const supabase = createAdminClient();
    const f = data.filters;

    // Resolve default tenant_id
    const { data: defaultTenant } = await supabase
      .from("tenants_v3")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const tenantId = defaultTenant?.id || null;

    // Create identity record with encrypted PII (matching createLeadAction schema)
    const { data: identity, error: idErr } = await supabase
      .from("identities_v3")
      .insert({
        display_name: encrypt(data.fullName) || data.fullName,
        phone: data.phone ? encrypt(data.phone) : null,
        line_id: data.lineId ? encrypt(data.lineId) : null,
        role: "LEAD",
        tenant_id: tenantId,
        updated_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (idErr || !identity) {
      throw idErr || new Error("Failed to create identity");
    }

    const budgetMax = f.maxPrice && Number(f.maxPrice) > 0 ? Number(f.maxPrice) : null;
    const budgetMin = f.minPrice && Number(f.minPrice) > 0 ? Number(f.minPrice) : null;
    const minBedrooms =
      f.bedrooms && f.bedrooms !== "ALL"
        ? parseInt(f.bedrooms.replace("+", ""), 10)
        : null;
    const leaseMonths =
      f.maxContract && f.maxContract !== "ALL" && Number(f.maxContract) > 0
        ? Number(f.maxContract)
        : null;

    const locations =
      f.area && f.area !== "ALL"
        ? f.area.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
    if (f.transitStation) {
      locations.push(f.transitStation.split("|")[0].replace(/_/g, " "));
    }

    const summaryParts = [
      f.listingType && f.listingType !== "ALL" ? f.listingType : null,
      f.propertyType && f.propertyType !== "ALL" ? f.propertyType : null,
      locations.length > 0 ? `ย่าน ${locations.join(", ")}` : null,
      budgetMax ? `งบ ≤ ฿${budgetMax.toLocaleString()}` : null,
      minBedrooms !== null ? `${minBedrooms} ห้องนอน` : null,
      leaseMonths ? `สัญญา ${leaseMonths} เดือน` : null,
      f.petFriendly ? "เลี้ยงสัตว์ได้" : null,
      f.maxTransitDist && f.maxTransitDist !== "ALL" ? `เดินรถไฟฟ้า ≤ ${f.maxTransitDist} ม.` : null,
      f.minFloor && f.minFloor !== "ALL" ? `ชั้น ${f.minFloor}+` : null,
      f.keyword ? `คำค้น "${f.keyword}"` : null,
    ].filter(Boolean);

    const summaryText = `[Saved Search Alert] ${summaryParts.join(" • ") || "ค้นหาทั่วไป"}`;

    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .insert({
        identity_id: identity.id,
        tenant_id: tenantId,
        source: "WEBSITE",
        stage: "NEW",
        status: "ACTIVE",
        budget_min: budgetMin,
        budget_max: budgetMax,
        min_bedrooms: Number.isFinite(minBedrooms) ? minBedrooms : null,
        preferred_locations: locations.length > 0 ? locations : null,
        ai_summary: summaryText,
        utm_data: {
          channel: "saved_search_alert",
          listing_type: f.listingType && f.listingType !== "ALL" ? f.listingType : undefined,
          pet_friendly: !!f.petFriendly,
          lease_months: leaseMonths,
          preferences: {
            note: summaryText,
            has_pets: !!f.petFriendly,
            lease_months: leaseMonths,
            locations: locations.length > 0 ? locations : null,
            property_types:
              f.propertyType && f.propertyType !== "ALL" ? f.propertyType.split(",") : null,
            budget_min: budgetMin,
            budget_max: budgetMax,
            min_bedrooms: Number.isFinite(minBedrooms) ? minBedrooms : null,
          },
        },
      })
      .select("id")
      .single();

    if (leadErr || !lead) {
      throw leadErr || new Error("Failed to create lead");
    }

    await invalidateActiveLeadsMatchCache(tenantId);

    // Post-response TG notification + instant property matching (0ms UI latency)
    after(async () => {
      const contactStr = [
        data.phone ? `📞 ${escapeHtml(data.phone)}` : "",
        data.lineId ? `💬 LINE: ${escapeHtml(data.lineId)}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      await sendAdminNotification(
        `🔔 <b>ลูกค้าตั้งแจ้งเตือนหาห้องใหม่! (Saved Search Alert)</b>\n\n` +
          `👤 <b>${escapeHtml(data.fullName)}</b>\n` +
          `${contactStr}\n` +
          `🎯 เงื่อนไข: ${escapeHtml(summaryParts.join(" • ") || "ไม่ระบุ")}\n\n` +
          `✅ บันทึกเป็น Lead ใน CRM อัตโนมัติแล้ว (เมื่อมีห้องใหม่เข้าตรงสเปก ระบบจะแจ้งเตือนทันที)`,
        { parseMode: "HTML" },
      ).catch(() => {});

      await notifyMatchingPropertiesForNewLead({
        leadId: lead.id,
        tenantId,
      }).catch(() => {});
    });

    return NextResponse.json({ ok: true, leadId: lead.id });
  } catch (err) {
    console.error("[SavedSearchAlert] Error:", err);
    return NextResponse.json(
      { ok: false, error: "ไม่สามารถบันทึกการแจ้งเตือนได้ กรุณาลองใหม่" },
      { status: 500 },
    );
  }
}
