import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { sendAdminNotification, telegramBot } from "@/lib/telegram";
import { getPublicImageUrl } from "@/features/properties/image-utils";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface TelegramOwnerCheckRequest {
  propertyId: string;
  agentName?: string;
  customerContext?: string;
  note?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toSafeTitle(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object") {
    const rec = val as Record<string, unknown>;
    if (typeof rec.th === "string" && rec.th.trim()) return rec.th.trim();
    if (typeof rec.en === "string" && rec.en.trim()) return rec.en.trim();
  }
  return "ทรัพย์ VCC Asset";
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as TelegramOwnerCheckRequest;
    const propertyId = (body.propertyId || "").trim();
    if (!propertyId) {
      return NextResponse.json(
        { ok: false, error: "Missing propertyId" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const supabase = createAdminClient();
    const { data: propData, error } = await supabase
      .from("properties_core")
      .select(
        `
        id,
        slug,
        owner_id,
        rent_price,
        sale_price,
        bedrooms,
        bathrooms,
        floor_area,
        properties_details (
          title,
          address_info,
          meta_data
        ),
        property_images (
          image_url,
          storage_path,
          is_cover,
          sort_order
        )
      `,
      )
      .eq("id", propertyId)
      .maybeSingle();

    const prop = propData as {
      id: string;
      slug?: string | null;
      owner_id?: string | null;
      rent_price?: number | null;
      sale_price?: number | null;
      bedrooms?: number | null;
      bathrooms?: number | null;
      floor_area?: number | null;
      properties_details?: unknown;
      property_images?: unknown;
    } | null;

    if (error || !prop) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบทรัพย์นี้ใน CRM" },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    const detailsRaw = Array.isArray(prop.properties_details)
      ? prop.properties_details[0]
      : prop.properties_details;
    const details = (detailsRaw || {}) as {
      title?: unknown;
      address_info?: { popular_area?: string; district?: string };
      meta_data?: {
        slug?: string;
        property_source?: string;
        availability_status?: string;
        available_from?: string;
      };
    };

    let ownerName = "";
    let ownerPhone = "";
    let ownerLine = "";
    let ownerFbUrl = "";

    if (prop.owner_id) {
      const { data: ownerData } = await supabase
        .from("identities_v3")
        .select("display_name, nickname, phone, line_id, social_links")
        .eq("id", prop.owner_id)
        .maybeSingle();
      const owner = ownerData as {
        display_name?: string | null;
        nickname?: string | null;
        phone?: string | null;
        line_id?: string | null;
        social_links?: Record<string, unknown> | null;
      } | null;
      if (owner) {
        ownerName = (decrypt(owner.display_name) || owner.display_name || owner.nickname || "").trim();
        ownerPhone = (decrypt(owner.phone) || owner.phone || "").trim();
        ownerLine = (decrypt(owner.line_id) || owner.line_id || "").trim();
        const social = (owner.social_links || {}) as Record<string, unknown>;
        const fbRaw = typeof social.facebook_url === "string" ? social.facebook_url : "";
        ownerFbUrl = (decrypt(fbRaw) || fbRaw || "").trim();
      }
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");
    const slug = String(prop.slug || details.meta_data?.slug || prop.id);
    const publicUrl = `${siteUrl}/properties/${slug}`;
    const crmEditUrl = `${siteUrl}/admin/properties/${prop.id}`;
    const title = toSafeTitle(details.title);
    const area = details.address_info?.popular_area || details.address_info?.district || "";
    const propertySource = (details.meta_data?.property_source || "").trim();

    const priceParts: string[] = [];
    if (prop.rent_price) priceParts.push(`เช่า ฿${Number(prop.rent_price).toLocaleString()}/ด.`);
    if (prop.sale_price) priceParts.push(`ขาย ฿${Number(prop.sale_price).toLocaleString()}`);

    const lines: string[] = [
      `🔍 <b>เช็คห้องว่างกับเจ้าของด่วน</b> (โดย ${escapeHtml(body.agentName?.trim() || "VCC Team")})`,
      `🏠 <b>${escapeHtml(title)}</b>`,
      area ? `📍 ${escapeHtml(area)}` : "",
      priceParts.length > 0 ? `💰 ${escapeHtml(priceParts.join(" | "))}` : "",
      details.meta_data?.available_from
        ? `📅 ว่าง: ${escapeHtml(details.meta_data.available_from)}`
        : "",
      "",
      `👤 <b>เจ้าของ:</b> ${escapeHtml(ownerName || "ไม่ระบุชื่อใน CRM")}`,
      ownerPhone ? `📞 <b>เบอร์:</b> <code>${escapeHtml(ownerPhone)}</code>` : "",
      ownerLine ? `💬 <b>LINE:</b> <code>${escapeHtml(ownerLine)}</code>` : "",
      ownerFbUrl ? `📘 <b>FB เจ้าของ:</b> ${escapeHtml(ownerFbUrl)}` : "",
      propertySource ? `🔗 <b>ที่มาทรัพย์:</b> ${escapeHtml(propertySource)}` : "",
      body.customerContext?.trim()
        ? `\n📝 <b>ลูกค้าสนใจ:</b> ${escapeHtml(body.customerContext.trim().slice(0, 300))}`
        : "",
      body.note?.trim() ? `💡 <b>หมายเหตุ:</b> ${escapeHtml(body.note.trim())}` : "",
    ].filter(Boolean);

    const buttons: Array<Array<{ text: string; url: string }>> = [
      [
        { text: "🔗 ดูหน้าเว็บ", url: publicUrl },
        { text: "⚙️ แก้ไขใน CRM", url: crmEditUrl },
      ],
    ];
    const secondRow: Array<{ text: string; url: string }> = [];
    if (/^https?:\/\//i.test(ownerFbUrl)) {
      secondRow.push({ text: "👤 เปิด FB เจ้าของ", url: ownerFbUrl });
    }
    if (/^https?:\/\//i.test(propertySource)) {
      secondRow.push({ text: "📌 โพสต์ต้นทาง", url: propertySource });
    }
    if (secondRow.length > 0) buttons.push(secondRow);

    const rawImages = (Array.isArray(prop.property_images) ? prop.property_images : []) as Array<{
      image_url?: string | null;
      storage_path?: string | null;
      is_cover?: boolean | null;
      sort_order?: number | null;
    }>;
    const sorted = [...rawImages].sort((a, b) => {
      if (a.is_cover && !b.is_cover) return -1;
      if (!a.is_cover && b.is_cover) return 1;
      return (a.sort_order ?? 999) - (b.sort_order ?? 999);
    });
    const coverRaw = sorted[0]?.image_url || sorted[0]?.storage_path;
    const coverUrl = coverRaw ? getPublicImageUrl(coverRaw) : "";

    const targetId = process.env.TELEGRAM_ADMIN_GROUP_ID;
    const caption = lines.join("\n").slice(0, 1020);

    if (telegramBot && targetId && coverUrl && /^https?:\/\//i.test(coverUrl)) {
      try {
        await telegramBot.api.sendPhoto(targetId, coverUrl, {
          caption,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: buttons },
        });
      } catch {
        await sendAdminNotification(lines.join("\n"), { parseMode: "HTML" });
      }
    } else {
      await sendAdminNotification(lines.join("\n"), { parseMode: "HTML" });
    }

    return NextResponse.json(
      { ok: true, ownerName, ownerPhone, ownerLine, ownerFacebookUrl: ownerFbUrl, source: propertySource },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TelegramOwnerCheck] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send Telegram owner check" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
