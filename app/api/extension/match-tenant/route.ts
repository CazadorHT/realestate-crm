import { NextRequest, NextResponse } from "next/server";
import { generateText } from "@/lib/ai/gemini";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import {
  getListingTypeFromDb,
  getPropertyTypeFromDb,
  PROPERTY_STATUS_DB_VALUE,
} from "@/features/properties/labels";

export const maxDuration = 45;

const MATCH_PROPS_CACHE_KEY = "vcc_ext_match_props_v2";
const MATCH_PROPS_CACHE_TTL_SEC = 1800; // 30 minutes (invalidated on property CRUD)

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface MatchTenantRequest {
  text: string;
  authorName?: string;
}

interface ParsedTenantNeeds {
  listingType: "RENT" | "SALE";
  maxBudget: number | null;
  bedrooms: number | null;
  zones: string[];
  petFriendly: boolean;
  requestedLeaseMonths: number | null;
  wantShortTerm: boolean;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function extractLeaseFromText(text: string): {
  requestedLeaseMonths: number | null;
  wantShortTerm: boolean;
} {
  // Strip deposit/advance mentions so "ประกัน 2 เดือน ล่วงหน้า 1 เดือน" isn't mistaken for lease length
  const sanitized = text.replace(
    /(?:ประกัน|มัดจำ|ล่วงหน้า|deposit|advance)\s*[:：]?\s*\d{1,2}\s*(?:เดือน|ด\.|months?|mo\.?)/gi,
    " ",
  );

  let requestedLeaseMonths: number | null = null;
  const monthMatch =
    sanitized.match(
      /(?:สัญญา(?:เช่า)?(?:\s*ระยะสั้น)?|เช่าขั้นต่ำ|ขั้นต่ำ|เช่า|อยู่|พัก)\s*[:：]?\s*(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?(?:เดือน|ด\.)/i,
    ) ??
    sanitized.match(
      /(?:contract|lease|stay|term|rent(?:al)?|minimum|min\.?)\s*(?:of|for)?\s*[:：]?\s*(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?(?:months?|mo\.?|mths?)\b/i,
    ) ??
    sanitized.match(
      /\b(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?(?:months?|mo\.?|mths?)\s*(?:contract|lease|stay|rent(?:al)?|term)\b/i,
    ) ??
    sanitized.match(/(?:^|\s)(\d{1,2})\s*(?:เดือน|ด\.|个月|個月)(?:\s|$|[,.!?/])/i);

  const yearMatch =
    sanitized.match(/(?:สัญญา(?:เช่า)?|contract|lease)\s*[:：]?\s*(\d)\s*(?:ปี|years?|yr)\b/i) ??
    sanitized.match(/\b(\d)\s*(?:ปี|years?|yr)\s*(?:contract|lease)\b/i);

  if (monthMatch?.[1]) {
    const m = parseInt(monthMatch[1], 10);
    if (m >= 1 && m <= 36) requestedLeaseMonths = m;
  } else if (yearMatch?.[1]) {
    const y = parseInt(yearMatch[1], 10);
    if (y >= 1 && y <= 5) requestedLeaseMonths = y * 12;
  }

  const noShortTerm =
    /(?:ไม่เอา|ไม่รับ|ไม่ต้องการ|งด)[^\n]{0,12}(?:สัญญาสั้น|ระยะสั้น|เช่าระยะสั้น|short[\s-]?term)|\bno\s*short[\s-]?term\b/i.test(
      sanitized,
    );
  const wantShortTerm =
    !noShortTerm &&
    ((requestedLeaseMonths !== null && requestedLeaseMonths < 12) ||
      /(?:เช่าระยะสั้น|ระยะสั้น|สัญญาสั้น|เช่ารายเดือน|short[\s-]?term|monthly\s*(?:rent|stay|lease)|短租)/i.test(
        sanitized,
      ));

  return { requestedLeaseMonths, wantShortTerm };
}

async function parseTenantNeeds(text: string): Promise<ParsedTenantNeeds> {
  const regexLease = extractLeaseFromText(text);
  // Fast AI extraction for Thai/EN tenant post
  try {
    const prompt = `อ่านโพสต์ผู้เช่า/ผู้ซื้อที่กำลังหาห้องด้านล่าง แล้วแยกเงื่อนไขเป็น JSON เท่านั้น (ห้ามใส่ markdown \`\`\`json):
"""
${text.slice(0, 1000)}
"""
โครงสร้าง JSON:
{
  "listingType": "RENT" หรือ "SALE",
  "maxBudget": number หรือ null (บาท เช่น 18000 หรือ 4500000),
  "bedrooms": number หรือ null (เช่น 1, 2, 3 หรือ 0 สำหรับสตูดิโอ),
  "zones": ["คำค้นทำเล/โซน/สถานีรถไฟฟ้า/ชื่อโครงการ ภาษาไทยและอังกฤษที่เกี่ยวข้อง เช่น ทองหล่อ, Thonglor, BTS พร้อมพงษ์"],
  "petFriendly": boolean,
  "requestedLeaseMonths": number หรือ null (จำนวนเดือนที่ต้องการเช่า เช่น 1, 3, 6, 12 — ห้ามสับสนกับเงินประกัน/ล่วงหน้า),
  "wantShortTerm": boolean (true ถ้าต้องการเช่าระยะสั้นต่ำกว่า 1 ปี เช่น 1-6 เดือน หรือระบุคำว่าระยะสั้น/short-term/รายเดือน)
}`;
    const aiRes = await generateText(prompt);
    const cleaned = aiRes.text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]) as Partial<ParsedTenantNeeds>;
      const aiLeaseMonths =
        typeof parsed.requestedLeaseMonths === "number" &&
        parsed.requestedLeaseMonths >= 1 &&
        parsed.requestedLeaseMonths <= 36
          ? parsed.requestedLeaseMonths
          : null;
      const noShortTerm =
        /(?:ไม่รับ|ไม่เอา|ไม่เช่า|ห้าม|งด)[^\n]{0,12}(?:เช่าระยะสั้น|ระยะสั้น|สัญญาสั้น)|\bno\s*short[\s-]?term\b/i.test(
          text,
        );
      const requestedLeaseMonths = regexLease.requestedLeaseMonths ?? aiLeaseMonths;
      const wantShortTerm =
        !noShortTerm &&
        (regexLease.wantShortTerm ||
          Boolean(parsed.wantShortTerm) ||
          (requestedLeaseMonths !== null && requestedLeaseMonths < 12));
      return {
        listingType: parsed.listingType === "SALE" ? "SALE" : "RENT",
        maxBudget: typeof parsed.maxBudget === "number" ? parsed.maxBudget : null,
        bedrooms: typeof parsed.bedrooms === "number" ? parsed.bedrooms : null,
        zones: Array.isArray(parsed.zones)
          ? parsed.zones.filter((z): z is string => typeof z === "string" && z.trim().length >= 2)
          : [],
        petFriendly:
          !/(?:ไม่มี|ไม่รับ|ไม่เลี้ยง|ห้าม|งด|ปลอด)[^\n]{0,12}(?:สัตว์เลี้ยง|สัตว์|หมา|แมว)|สัตว์เลี้ยง\s*[:：\-]\s*(?:ไม่มี|ไม่|no\b|none\b|-)|\bno\s*pets?\b|\bnot\s*pet[\s-]?friendly\b/i.test(
            text,
          ) && Boolean(parsed.petFriendly),
        requestedLeaseMonths,
        wantShortTerm,
      };
    }
  } catch (err) {
    console.warn("[MatchTenant] AI parse fallback to regex:", err);
  }

  const noPets =
    /(?:ไม่มี|ไม่รับ|ไม่เลี้ยง|ห้าม|งด|ปลอด)[^\n]{0,12}(?:สัตว์เลี้ยง|สัตว์|หมา|แมว)|สัตว์เลี้ยง\s*[:：\-]\s*(?:ไม่มี|ไม่|no\b|none\b|-)|\bno\s*pets?\b|\bnot\s*pet[\s-]?friendly\b/i.test(
      text,
    );

  // Regex fallback
  const budgetMatch = text.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:บาท|บ\.|k|พัน|หมื่น|ล้าน)/i);
  let maxBudget: number | null = null;
  if (budgetMatch?.[1]) {
    const raw = parseFloat(budgetMatch[1].replace(/,/g, ""));
    if (/ล้าน/i.test(budgetMatch[0])) maxBudget = raw * 1_000_000;
    else if (/หมื่น/i.test(budgetMatch[0])) maxBudget = raw * 10_000;
    else if (/k|พัน/i.test(budgetMatch[0])) maxBudget = raw * 1_000;
    else maxBudget = raw;
  }
  const bedMatch = text.match(/(\d)\s*(?:ห้องนอน|นอน|bed)/i);
  return {
    listingType: /ซื้อ|ต้องการซื้อ|หาซื้อ/i.test(text) ? "SALE" : "RENT",
    maxBudget,
    bedrooms: bedMatch?.[1] ? parseInt(bedMatch[1], 10) : null,
    zones: [],
    petFriendly: !noPets && /(?:เลี้ยงสัตว์ได้|รับสัตว์เลี้ยง|pet[\s-]?friendly|มีสัตว์เลี้ยง|น้องหมา|น้องแมว)/i.test(text),
    requestedLeaseMonths: regexLease.requestedLeaseMonths,
    wantShortTerm: regexLease.wantShortTerm,
  };
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: กรุณาตั้งค่า Extension API Token ในแท็บ CRM" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as MatchTenantRequest;
    const text = body.text?.trim();
    if (!text || text.length < 10) {
      return NextResponse.json(
        { ok: false, error: "ข้อความผู้เช่าสั้นเกินไป" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const needs = await parseTenantNeeds(text);

    let data: Array<Record<string, unknown>> | null = null;
    if (redis) {
      try {
        const cached = await redis.get<Array<Record<string, unknown>>>(MATCH_PROPS_CACHE_KEY);
        if (Array.isArray(cached)) {
          data = cached;
        }
      } catch {
        // Fallback to Supabase if Redis read fails
      }
    }

    if (!data) {
      const supabase = createAdminClient();
      const { data: rows, error } = await supabase
        .from("properties_core")
        .select(
          `
          id,
          slug,
          status,
          listing_type,
          property_type,
          sale_price,
          rent_price,
          bedrooms,
          bathrooms,
          floor_area,
          properties_details (
            title,
            description,
            address_info,
            pricing_details,
            amenities,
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
        .eq("status", PROPERTY_STATUS_DB_VALUE.ACTIVE)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(500);

      if (error) throw error;
      data = (rows || []) as Array<Record<string, unknown>>;

      if (redis) {
        try {
          await redis.set(MATCH_PROPS_CACHE_KEY, data, { ex: MATCH_PROPS_CACHE_TTL_SEC });
        } catch {
          // Ignore Redis write failure
        }
      }
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");

    const scored = (data || [])
      .map((row: Record<string, unknown>) => {
        const detailsRaw = Array.isArray(row.properties_details)
          ? row.properties_details[0]
          : row.properties_details;
        const details = (detailsRaw || {}) as {
          title?: { th?: string; en?: string } | string;
          description?: { th?: string; en?: string } | string;
          address_info?: {
            province?: string;
            district?: string;
            subdistrict?: string;
            popular_area?: string;
          };
          pricing_details?: {
            min_contract_months?: number | null;
          };
          amenities?: {
            allow_airbnb?: boolean;
            has_flexible_lease?: boolean;
            is_pet_friendly?: boolean;
          };
          meta_data?: { slug?: string };
        };

        const titleTh =
          typeof details.title === "string"
            ? details.title
            : details.title?.th || details.title?.en || "ทรัพย์ VCC Asset";
        const titleEn =
          typeof details.title === "object" && details.title ? details.title.en || "" : "";
        const descText =
          typeof details.description === "string"
            ? details.description
            : `${details.description?.th || ""} ${details.description?.en || ""}`;

        const salePrice = row.sale_price ? Number(row.sale_price) : null;
        const rentPrice = row.rent_price ? Number(row.rent_price) : null;
        const listingType =
          getListingTypeFromDb(row.listing_type as number) ||
          (salePrice && rentPrice ? "SALE_AND_RENT" : salePrice ? "SALE" : "RENT");
        const propertyType = getPropertyTypeFromDb(row.property_type as number) || "CONDO";
        const bedrooms = row.bedrooms !== null && row.bedrooms !== undefined ? Number(row.bedrooms) : null;
        const sizeSqm = row.floor_area ? Number(row.floor_area) : null;

        // Filter listing type compatibility
        const supportsRent = listingType === "RENT" || listingType === "SALE_AND_RENT";
        const supportsSale = listingType === "SALE" || listingType === "SALE_AND_RENT";
        if (needs.listingType === "RENT" && !supportsRent) return null;
        if (needs.listingType === "SALE" && !supportsSale) return null;

        let score = 10;
        const reasons: string[] = [];

        // 1) Budget scoring
        const activePrice = needs.listingType === "SALE" ? salePrice : rentPrice;
        if (needs.maxBudget && activePrice) {
          if (activePrice <= needs.maxBudget) {
            score += 35;
            reasons.push("อยู่ในงบ");
          } else if (activePrice <= needs.maxBudget * 1.15) {
            score += 18;
            reasons.push("เกินงบเล็กน้อย (ต่อรองได้)");
          } else if (activePrice > needs.maxBudget * 1.4) {
            return null; // Way over budget
          }
        }

        // 2) Zone / Location keyword match
        const searchable = [
          titleTh,
          titleEn,
          details.address_info?.district || "",
          details.address_info?.subdistrict || "",
          details.address_info?.popular_area || "",
          details.address_info?.province || "",
          descText.slice(0, 600),
        ]
          .join(" ")
          .toLowerCase();

        const matchedZones: string[] = [];
        for (const z of needs.zones) {
          if (searchable.includes(z.toLowerCase())) {
            matchedZones.push(z);
          }
        }
        if (matchedZones.length > 0) {
          score += Math.min(45, matchedZones.length * 25);
          reasons.push(`ตรงโซน (${matchedZones[0]})`);
        }

        // 3) Bedrooms match
        if (needs.bedrooms !== null && bedrooms !== null) {
          if (bedrooms === needs.bedrooms) {
            score += 20;
            reasons.push(`${bedrooms} ห้องนอนตรงสเปก`);
          } else if (Math.abs(bedrooms - needs.bedrooms) === 1) {
            score += 5;
          }
        }

        // 4) Short-Term / Minimum Contract gate & scoring
        let propMinMonths: number | null =
          typeof details.pricing_details?.min_contract_months === "number" &&
          details.pricing_details.min_contract_months > 0
            ? details.pricing_details.min_contract_months
            : null;
        if (propMinMonths === null) {
          const minM =
            searchable.match(
              /(?:สัญญา(?:เช่า)?(?:ขั้นต่ำ)?|ขั้นต่ำ|min(?:imum)?\s*(?:contract|lease|stay))\s*[:：]?\s*(\d{1,2})\s*(?:เดือน|ด\.|months?|mo\.?)/i,
            ) ??
            searchable.match(/(?:รับเช่าระยะสั้น|ระยะสั้น)\s*[:：]?\s*(\d{1,2})\s*(?:เดือน|ด\.|months?|mo\.?)/i);
          if (minM?.[1]) {
            propMinMonths = parseInt(minM[1], 10);
          } else if (/(?:สัญญา(?:ขั้นต่ำ)?\s*1\s*ปี|ขั้นต่ำ\s*1\s*ปี|1\s*year\s*(?:contract|lease|min))/i.test(searchable)) {
            propMinMonths = 12;
          }
        }

        if (
          needs.listingType === "RENT" &&
          (needs.wantShortTerm || (needs.requestedLeaseMonths !== null && needs.requestedLeaseMonths < 12))
        ) {
          const propAllowsShortTerm =
            Boolean(details.amenities?.allow_airbnb) ||
            Boolean(details.amenities?.has_flexible_lease) ||
            (propMinMonths !== null && propMinMonths < 12) ||
            /(?:รับระยะสั้น|เช่าระยะสั้นได้|รับเช่าระยะสั้น|สัญญาระยะสั้น|short[\s-]?term\s*(?:ok|allowed|welcome|available|accepted)|flexible\s*lease|รายเดือน)/i.test(
              searchable,
            );
          const propForbidsShortTerm =
            /(?:ไม่รับ(?:เช่า)?ระยะสั้น|ไม่รับสัญญาสั้น|ห้ามเช่าระยะสั้น|no\s*short[\s-]?term)/i.test(searchable);

          if (propForbidsShortTerm || !propAllowsShortTerm) {
            return null;
          }
          if (
            needs.requestedLeaseMonths !== null &&
            propMinMonths !== null &&
            propMinMonths > needs.requestedLeaseMonths
          ) {
            return null;
          }
          score += 25;
          reasons.push(
            propMinMonths !== null
              ? `📅 ขั้นต่ำ ${propMinMonths} เดือน`
              : "📅 รับเช่าระยะสั้น",
          );
        }

        // 5) Pet-Friendly gate & scoring
        if (needs.petFriendly) {
          const propForbidsPets =
            /(?:ไม่รับสัตว์เลี้ยง|ห้ามเลี้ยงสัตว์|งดสัตว์เลี้ยง|no\s*pets?\b|pets?\s*not\s*allowed)/i.test(
              searchable,
            );
          const propAllowsPets =
            Boolean(details.amenities?.is_pet_friendly) ||
            /(?:เลี้ยงสัตว์ได้|รับสัตว์เลี้ยง|pet[\s-]?friendly|pets?\s*(?:allowed|ok|welcome))/i.test(
              searchable,
            );
          if (propForbidsPets || !propAllowsPets) {
            return null;
          }
          score += 25;
          reasons.push("🐾 เลี้ยงสัตว์ได้");
        }

        const rawImages = (Array.isArray(row.property_images) ? row.property_images : []) as Array<{
          image_url?: string | null;
          storage_path?: string | null;
          is_cover?: boolean | null;
          sort_order?: number | null;
        }>;
        const cover =
          rawImages.find((i) => i.is_cover) ||
          [...rawImages].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999))[0];
        const rawCover = cover?.image_url || cover?.storage_path;
        const coverImage = rawCover ? getPublicImageUrl(rawCover) || null : null;

        const slug = String(row.slug || details.meta_data?.slug || row.id);

        return {
          id: String(row.id),
          title: titleTh,
          propertyType,
          listingType,
          price: activePrice,
          bedrooms,
          sizeSqm,
          minContractMonths: propMinMonths,
          area: details.address_info?.popular_area || details.address_info?.district || "",
          coverImage,
          publicUrl: `${siteUrl}/properties/${slug}?src=fb_match`,
          score,
          reasons,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    // Build ready-to-paste Thai reply message pitching the top 1-3 matched rooms
    const firstName = body.authorName?.split(/\s+/)[0] || "";
    const greeting = firstName && firstName !== "ไม่ระบุชื่อ" ? `สวัสดีครับคุณ ${firstName}` : "สวัสดีครับ";
    const top3 = scored.slice(0, 3);
    const suggestedReply =
      top3.length > 0
        ? `${greeting} ผมมีห้องที่ตรงกับสเปกและงบที่หาอยู่พร้อมเข้าอยู่ครับ:\n\n` +
          top3
            .map((m, i) => {
              const priceStr = m.price
                ? needs.listingType === "SALE"
                  ? `${m.price.toLocaleString()} บาท`
                  : `${m.price.toLocaleString()} บาท/เดือน`
                : "สอบถามราคา";
              const spec = [
                m.bedrooms !== null ? `${m.bedrooms} นอน` : "",
                m.sizeSqm ? `${m.sizeSqm} ตร.ม.` : "",
                m.minContractMonths && m.minContractMonths > 0 && m.minContractMonths <= 6
                  ? `รับขั้นต่ำ ${m.minContractMonths} ด.`
                  : "",
              ]
                .filter(Boolean)
                .join(" ");
              return `${i + 1}. ${m.title}\n   💰 ${priceStr}${spec ? ` | 📐 ${spec}` : ""}\n   🔗 ดูรูปเพิ่ม: ${m.publicUrl}`;
            })
            .join("\n\n") +
          `\n\nสนใจห้องไหนทักแชทนัดชมห้องจริงได้เลยนะครับ 🙏`
        : `${greeting} สเปกนี้ผมกำลังเช็กห้องว่างโซนนี้ให้เพิ่มเติมครับ สะดวกคุยทางแชทหรือแอดไลน์ได้เลยนะครับ 🙏`;

    return NextResponse.json(
      {
        ok: true,
        needs,
        matches: scored,
        suggestedReply,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[MatchTenant] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Match failed" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
