import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { redis } from "@/lib/redis";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
  "Access-Control-Expose-Headers": "ETag, X-VCC-Cache",
};

export interface ActiveInquiryItem {
  id: string;
  clientLabel: string;
  stage?: string;
  listingType: "RENT" | "SALE" | "BOTH";
  budgetMin?: number | null;
  budgetMax?: number | null;
  bedrooms?: number | null;
  preferredAreas: string[];
  aiSummary?: string;
  crmUrl: string;
  updatedAt?: string;
}

interface ActiveInquiriesPayload {
  ok: true;
  version: string;
  inquiries: ActiveInquiryItem[];
}

const CACHE_KEY = "vcc_ext_active_inquiries_v1";
const CACHE_TTL_SEC = 900; // 15 minutes

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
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
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const ifNoneMatch = (req.headers.get("if-none-match") || "").trim();

    if (!forceRefresh && redis) {
      try {
        const cached = await redis.get<ActiveInquiriesPayload>(CACHE_KEY);
        if (cached && cached.ok && cached.version) {
          const etag = `"${cached.version}"`;
          if (ifNoneMatch && ifNoneMatch === etag) {
            return new NextResponse(null, {
              status: 304,
              headers: {
                ...CORS_HEADERS,
                ETag: etag,
                "Cache-Control": "private, max-age=300",
                "X-VCC-Cache": "HIT-304",
              },
            });
          }
          return NextResponse.json(cached, {
            headers: {
              ...CORS_HEADERS,
              ETag: etag,
              "Cache-Control": "private, max-age=300",
              "X-VCC-Cache": "HIT",
            },
          });
        }
      } catch {
        // Ignore Redis error
      }
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("crm_leads_v3")
      .select(
        `
        id,
        stage,
        status,
        budget_min,
        budget_max,
        min_bedrooms,
        preferred_locations,
        ai_summary,
        utm_data,
        updated_at,
        identity:identities_v3!crm_leads_v3_identity_id_fkey (
          display_name,
          nickname,
          role
        )
      `,
      )
      .not("stage", "in", '("CLOSED","WON","LOST","ARCHIVED","REJECTED")')
      .order("updated_at", { ascending: false })
      .limit(300);

    if (error) throw error;

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");

    const inquiries: ActiveInquiryItem[] = [];
    for (const row of (data || []) as Array<Record<string, unknown>>) {
      if (String(row.status || "").toLowerCase() === "archived") continue;
      const identRaw = Array.isArray(row.identity) ? row.identity[0] : row.identity;
      const ident = (identRaw || {}) as {
        display_name?: string | null;
        nickname?: string | null;
        role?: string | null;
      };
      if ((ident.role || "").toUpperCase() === "OWNER") continue;

      const rawName = (decrypt(ident.display_name) || ident.display_name || ident.nickname || "").trim();
      const clientLabel = rawName || `ลูกค้า #${String(row.id).slice(0, 6)}`;

      const utm = (row.utm_data || {}) as Record<string, unknown>;
      const rawListing = String(utm.listing_type || utm.intent || "").toUpperCase();
      const summary = typeof row.ai_summary === "string" ? row.ai_summary.trim() : "";
      let listingType: "RENT" | "SALE" | "BOTH" = "RENT";
      if (rawListing.includes("SALE") && rawListing.includes("RENT")) {
        listingType = "BOTH";
      } else if (rawListing.includes("SALE") || rawListing.includes("BUY")) {
        listingType = "SALE";
      } else if (
        summary.includes("ซื้อ") &&
        !summary.includes("เช่า")
      ) {
        listingType = "SALE";
      }

      const preferredAreas = Array.isArray(row.preferred_locations)
        ? row.preferred_locations.map((x) => String(x || "").trim()).filter(Boolean)
        : [];

      const budgetMin = typeof row.budget_min === "number" ? row.budget_min : null;
      const budgetMax = typeof row.budget_max === "number" ? row.budget_max : null;
      const bedrooms = typeof row.min_bedrooms === "number" ? row.min_bedrooms : null;

      // Skip completely empty leads with no budget, no areas, and no summary
      if (!budgetMax && !budgetMin && preferredAreas.length === 0 && !summary) continue;

      inquiries.push({
        id: String(row.id),
        clientLabel,
        stage: typeof row.stage === "string" ? row.stage : undefined,
        listingType,
        budgetMin,
        budgetMax,
        bedrooms,
        preferredAreas,
        aiSummary: summary ? summary.slice(0, 140) : undefined,
        crmUrl: `${siteUrl}/protected/leads/${row.id}`,
        updatedAt: typeof row.updated_at === "string" ? row.updated_at : undefined,
      });
    }

    const version = crypto
      .createHash("sha1")
      .update(
        JSON.stringify(
          inquiries.map((i) => `${i.id}:${i.updatedAt || ""}:${i.budgetMax || ""}:${i.preferredAreas.join(",")}`),
        ),
      )
      .digest("hex")
      .slice(0, 12);

    const payload: ActiveInquiriesPayload = {
      ok: true,
      version,
      inquiries,
    };

    if (redis) {
      try {
        await redis.set(CACHE_KEY, payload, { ex: CACHE_TTL_SEC });
      } catch {
        // Ignore Redis write error
      }
    }

    const etag = `"${version}"`;
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          "Cache-Control": "private, max-age=300",
          "X-VCC-Cache": "MISS-304",
        },
      });
    }

    return NextResponse.json(payload, {
      headers: {
        ...CORS_HEADERS,
        ETag: etag,
        "Cache-Control": "private, max-age=300",
        "X-VCC-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("[ExtActiveInquiries] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load active inquiries" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
