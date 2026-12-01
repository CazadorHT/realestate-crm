import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { generateText } from "@/lib/ai/gemini";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";

export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface ExtensionPolishRequest {
  rawText: string;
  authorName?: string;
  authorUrl?: string;
  postUrl?: string;
  groupName?: string;
  phones?: string[];
  lineIds?: string[];
  images?: string[];
}

async function uploadImagesToStorage(
  imageUrls: string[],
  draftId: string,
): Promise<string[]> {
  const uniqueUrls = Array.from(
    new Set(imageUrls.filter((u) => /^https?:\/\//i.test(u))),
  ).slice(0, 25);
  if (uniqueUrls.length === 0) return [];

  const adminSupabase = createAdminClient();
  const uploadedPaths: string[] = [];

  // Process in batches of 4 for speed without overwhelming memory
  const BATCH_SIZE = 4;
  for (let i = 0; i < uniqueUrls.length; i += BATCH_SIZE) {
    const batch = uniqueUrls.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (url, idx) => {
        const num = String(i + idx + 1).padStart(2, "0");
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 12000);
          const res = await fetch(url, {
            signal: controller.signal,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            },
          });
          clearTimeout(timer);
          if (!res.ok) return null;

          const rawBuf = Buffer.from(await res.arrayBuffer());
          if (rawBuf.length < 2000) return null;

          const webpBuf = await sharp(rawBuf)
            .rotate()
            .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 84 })
            .toBuffer();

          const storagePath = `vcc-import/${draftId}/${num}.webp`;
          const { error } = await adminSupabase.storage
            .from("property-images")
            .upload(storagePath, webpBuf, {
              contentType: "image/webp",
              upsert: true,
            });

          if (error) {
            console.warn("[VCC Extension] image upload error:", error.message);
            return null;
          }
          return storagePath;
        } catch (err) {
          console.warn("[VCC Extension] image fetch/convert failed:", err);
          return null;
        }
      }),
    );

    for (const p of results) {
      if (p) uploadedPaths.push(p);
    }
  }

  return uploadedPaths;
}

interface StoredImportDraft {
  createdAt: number;
  authorName: string;
  postUrl: string;
  socialPost: string;
  ownerDraft?: {
    full_name: string;
    phone?: string;
    line_id?: string;
    facebook_url?: string;
    other_contact?: string;
  };
  formValues: Record<string, unknown>;
}

const globalStore = globalThis as unknown as {
  __vccImportDrafts?: Map<string, StoredImportDraft>;
};
const draftStore = (globalStore.__vccImportDrafts ??= new Map<string, StoredImportDraft>());

function pruneExpiredDrafts() {
  const cutoff = Date.now() - 30 * 60 * 1000; // 30 minutes
  for (const [key, val] of draftStore.entries()) {
    if (val.createdAt < cutoff) draftStore.delete(key);
  }
}

async function saveImportDraft(id: string, draft: StoredImportDraft): Promise<void> {
  draftStore.set(id, draft);
  if (redis) {
    try {
      await redis.set(`vcc_import:${id}`, draft, { ex: 1800 });
    } catch (err) {
      console.warn("[VCC Extension] Redis save failed, using memory fallback:", err);
    }
  }
}

async function loadImportDraft(id: string): Promise<StoredImportDraft | null> {
  if (redis) {
    try {
      const fromRedis = await redis.get<StoredImportDraft>(`vcc_import:${id}`);
      if (fromRedis) return fromRedis;
    } catch (err) {
      console.warn("[VCC Extension] Redis read failed, using memory fallback:", err);
    }
  }
  return draftStore.get(id) ?? null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  pruneExpiredDrafts();
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "Missing draft id" },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const draft = await loadImportDraft(id);
  if (!draft) {
    return NextResponse.json(
      { ok: false, error: "Draft expired or not found" },
      { status: 404, headers: CORS_HEADERS },
    );
  }

  return NextResponse.json({ ok: true, draft }, { headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  pruneExpiredDrafts();

  // Production security: if VCC_EXTENSION_API_TOKEN is set in env, enforce Bearer token
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: Extension API Token ไม่ถูกต้อง กรุณาตั้งค่าในแท็บ CRM" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as ExtensionPolishRequest;
    const rawText = body.rawText?.trim();
    if (!rawText || rawText.length < 10) {
      return NextResponse.json(
        { ok: false, error: "กรุณาส่งข้อความโพสต์อย่างน้อย 10 ตัวอักษร" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const authorName = body.authorName?.trim() || "เจ้าของทรัพย์";
    const postUrl = body.postUrl?.trim() || "";
    const phones = body.phones ?? [];
    const lineIds = body.lineIds ?? [];

    const prompt = `คุณเป็นผู้เชี่ยวชาญด้านอสังหาริมทรัพย์และ SEO ของ VCC Asset
งานของคุณคืออ่านประกาศดิบจากเจ้าของทรัพย์ด้านล่าง แล้ว:
1) แกะข้อมูลลงฟิลด์ CRM ให้แม่นยำ (ห้ามมั่วตัวเลข ถ้าไม่มีให้ใส่ null)
2) เกลาโพสต์ประกาศตามโครงสร้าง 7 ส่วนมาตรฐานของ VCC Asset (ตัดเบอร์โทรและ LINE ของเจ้าของออกทั้งหมด เพื่อนำไปลงเว็บและโซเชียลของเอเจนซี่):
   - ส่วนที่ 1: SEO Titles 4 ภาษา (TH / EN / ZH / RU) สูตร: [ประเภทธุรกรรม + ประเภททรัพย์] + [ชื่อโครงการ] + [จำนวนห้อง + ขนาด + ชั้น/ทิศ] + [จุดขายเด่น] + [แลนด์มาร์ก/รถไฟฟ้า]
   - ส่วนที่ 2: พาดหัวหลักและสรุปจุดเด่นทำเล **ต้องแยกบรรทัดชัดเจนห้ามต่อท้ายในบรรทัดเดียวกันเด็ดขาด**:
     • บรรทัดที่ 1 (ใน <h2>): เฉพาะประเภทธุรกรรม + ชื่อโครงการ เช่น <h2>FOR RENT | ให้เช่า คอนโด เมโทร สกาย วุฒากาศ</h2> (หรือ FOR SALE | ขาย ... / FOR SALE & RENT | ขายและให้เช่า ...)
     • บรรทัดที่ 2 (ขึ้นบรรทัดใหม่ใน <p> แยกต่างหาก): <p><strong>✅ Prime [ย่าน] Location</strong></p>
     • บรรทัดที่ 3 (ใน <p>): ประโยคสรุปจุดเด่นทำเลและห้อง 1-2 บรรทัด
   - ส่วนที่ 3: เงื่อนไขราคาและสัญญา (🏷️ ราคาขาย, 💵 ค่าเช่า, 🔒 มัดจำ+ล่วงหน้า, ✨ สถานะห้อง)
   - ส่วนที่ 4: ข้อมูลพื้นฐานของทรัพย์ (📏 ขนาด ตร.ม./ตร.ว., อาคาร, ชั้น, ทิศ/วิว, 🛋️ รูปแบบห้อง)
   - ส่วนที่ 5: จุดเด่นการตกแต่ง เครื่องใช้ไฟฟ้า และเฟอร์นิเจอร์ในห้อง (✨ 📺 🛏️)
   - ส่วนที่ 6: ส่วนกลางโครงการ ความปลอดภัย และสถานที่ใกล้เคียง (🏊 🛡️ 📍)
   - ส่วนที่ 7: Call to Action & แฮชแท็ก (#ชื่อโครงการ #ทำเล #ประเภททรัพย์) โดยเว้นช่องติดต่อเป็น [ติดต่อ VCC Asset] (ห้ามใส่เบอร์/LINE เจ้าของ)

ข้อความประกาศต้นฉบับจากเจ้าของ:
"""
${rawText}
"""

ตอบกลับเป็น JSON เท่านั้น (ห้ามใส่ markdown code block \`\`\`json) ตามโครงสร้างนี้:
{
  "title": "SEO Title ภาษาไทย",
  "title_en": "SEO Title English",
  "title_cn": "SEO Title Simplified Chinese",
  "title_ru": "SEO Title Russian",
  "project_name": "ชื่อโครงการภาษาไทย หรือชื่อโครงการตามประกาศ (เฉพาะชื่อโครงการ ไม่มีคำว่าให้เช่า/ขาย เช่น เดอะ ไลน์ พหลโยธิน พาร์ค หรือ Noble Ploenchit) หรือ null",
  "project_name_en": "ชื่อโครงการภาษาอังกฤษ (เฉพาะชื่อโครงการ เช่น The Line Phahonyothin Park หรือ Noble Ploenchit) หรือ null",
  "description_html": "เนื้อหาส่วนที่ 2-6 จัดรูปแบบด้วย HTML Tags (<h2>, <p>, <ul>, <li>, <strong>) พร้อม Emoji สวยงาม ห้ามใส่เบอร์เจ้าของ",
  "social_post": "โพสต์พร้อมลงโซเชียลครบทั้ง 7 ส่วน (รวมหัวข้อและแฮชแท็ก) พร้อม Emoji แบบ Plain Text ห้ามใส่เบอร์เจ้าของ",
  "property_type": "CONDO | HOUSE | TOWNHOME | LAND | COMMERCIAL_BUILDING | WAREHOUSE | OFFICE_BUILDING | VILLA | POOL_VILLA | HOME_OFFICE | OTHER",
  "listing_type": "SALE | RENT | SALE_AND_RENT",
  "price": number หรือ null (ราคาขายสุทธิเป็นตัวเลขบาท เช่น 4500000),
  "rental_price": number หรือ null (ค่าเช่าต่อเดือนเป็นตัวเลขบาท เช่น 18000),
  "size_sqm": number หรือ null,
  "land_size_sqwah": number หรือ null,
  "bedrooms": number หรือ null (สำหรับคอนโด/บ้าน/ทาวน์โฮม/วิลล่า ถ้าโพสต์ไม่ได้ระบุไว้ชัดเจน ให้ประเมินจากขนาดพื้นที่ ตร.ม. และบริบท เช่น คอนโด 22-55 ตร.ม. มักเป็น 1 ห้องนอน เว้นแต่ระบุสตูดิโอให้ใส่ 0, 56-95 ตร.ม. มักเป็น 2 ห้องนอน),
  "bathrooms": number หรือ null (ถ้าโพสต์ไม่ได้ระบุไว้ชัดเจน ให้ประเมินจากขนาดพื้นที่และจำนวนห้องนอน เช่น คอนโด 1 ห้องนอน/สตูดิโอ มักเป็น 1 ห้องน้ำ),
  "floor": number หรือ null,
  "min_contract_months": number หรือ null,
  "orientation": "N" | "S" | "E" | "W" | "NE" | "NW" | "SE" | "SW" | null,
  "province": "ชื่อจังหวัดภาษาไทย เช่น กรุงเทพมหานคร" หรือ null,
  "district": "ชื่อเขต/อำเภอภาษาไทย เช่น วัฒนา" หรือ null,
  "subdistrict": "ชื่อแขวง/ตำบลภาษาไทย" หรือ null,
  "popular_area": "ย่านยอดนิยม เช่น อโศก / ทองหล่อ / ราชเทวี" หรือ null,
  "transit_station_name": "ชื่อสถานีรถไฟฟ้าใกล้สุด เช่น BTS ราชเทวี" หรือ null,
  "transit_distance_meters": number หรือ null,
  "is_pet_friendly": boolean,
  "is_fully_furnished": boolean,
  "is_renovated": boolean,
  "is_corner_unit": boolean,
  "has_pool_view": boolean,
  "has_city_view": boolean,
  "owner_name_in_post": "ชื่อเจ้าของที่ระบุในโพสต์ เช่น คุณมิน หรือ K'Aoomeko (ถ้าไม่มีใส่ null)" หรือ null,
  "owner_phone": "เบอร์โทรเจ้าของจากโพสต์ (เฉพาะตัวเลข เช่น 0869266699) หรือ null" หรือ null,
  "owner_line_id": "LINE ID เจ้าของจากโพสต์ เช่น Aoomeko หรือ null" หรือ null,
  "owner_other_contact": "ช่องทางติดต่ออื่นๆ เช่น WhatsApp / WeChat / Email ถ้ามี หรือ null" หรือ null
}`;

    const aiResponse = await generateText(prompt);
    const cleaned = aiResponse.text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) {
        throw new Error("AI ไม่ได้ส่ง JSON กลับมาในรูปแบบที่ถูกต้อง");
      }
      parsed = JSON.parse(match[0]);
    }

    const resolvedOwnerName =
      (typeof parsed.owner_name_in_post === "string" && parsed.owner_name_in_post.trim()) ||
      authorName;
    const resolvedPhone =
      (typeof parsed.owner_phone === "string" && parsed.owner_phone.trim()) ||
      phones[0] ||
      "";
    const resolvedLineId =
      (typeof parsed.owner_line_id === "string" && parsed.owner_line_id.trim()) ||
      lineIds[0] ||
      "";
    const resolvedOtherContact =
      typeof parsed.owner_other_contact === "string" ? parsed.owner_other_contact.trim() : "";
    const resolvedFacebookUrl = body.authorUrl?.trim() || "";

    const ownerDraft = {
      full_name: resolvedOwnerName,
      phone: resolvedPhone || undefined,
      line_id: resolvedLineId || undefined,
      facebook_url: resolvedFacebookUrl || undefined,
      other_contact: resolvedOtherContact || undefined,
    };

    const priceNum = typeof parsed.price === "number" ? parsed.price : null;
    const rentNum = typeof parsed.rental_price === "number" ? parsed.rental_price : null;
    const propTypeStr = String(parsed.property_type || "CONDO").toUpperCase();
    const sizeSqmNum = typeof parsed.size_sqm === "number" && parsed.size_sqm > 0 ? parsed.size_sqm : null;

    // Smart inference for missing bedrooms / bathrooms from property type, size, and text context
    let inferredBedrooms: number | undefined =
      typeof parsed.bedrooms === "number" && parsed.bedrooms >= 0 ? parsed.bedrooms : undefined;
    let inferredBathrooms: number | undefined =
      typeof parsed.bathrooms === "number" && parsed.bathrooms > 0 ? parsed.bathrooms : undefined;

    if (propTypeStr === "CONDO") {
      if (inferredBedrooms === undefined) {
        if (/สตูดิโอ|\bstudio\b/i.test(rawText)) {
          inferredBedrooms = 0;
        } else if (sizeSqmNum !== null && sizeSqmNum >= 95) {
          inferredBedrooms = 3;
        } else if (sizeSqmNum !== null && sizeSqmNum >= 56) {
          inferredBedrooms = 2;
        } else {
          inferredBedrooms = 1;
        }
      }
      if (inferredBathrooms === undefined) {
        if (inferredBedrooms <= 1) {
          inferredBathrooms = 1;
        } else if (inferredBedrooms === 2) {
          inferredBathrooms = sizeSqmNum !== null && sizeSqmNum >= 60 ? 2 : 1;
        } else {
          inferredBathrooms = Math.max(2, inferredBedrooms - 1);
        }
      }
    } else if (["HOUSE", "TOWNHOME", "VILLA", "POOL_VILLA"].includes(propTypeStr)) {
      if (inferredBedrooms === undefined) {
        if (sizeSqmNum !== null && sizeSqmNum >= 250) inferredBedrooms = 4;
        else if (sizeSqmNum !== null && sizeSqmNum >= 140) inferredBedrooms = 3;
        else if (sizeSqmNum !== null && sizeSqmNum < 90) inferredBedrooms = 2;
        else inferredBedrooms = 3;
      }
      if (inferredBathrooms === undefined) {
        inferredBathrooms =
          sizeSqmNum !== null && sizeSqmNum < 80 ? 1 : Math.max(2, inferredBedrooms ?? 2);
      }
    } else if (["HOME_OFFICE", "OFFICE_BUILDING", "COMMERCIAL_BUILDING"].includes(propTypeStr)) {
      if (inferredBathrooms === undefined) {
        inferredBathrooms = sizeSqmNum !== null && sizeSqmNum >= 120 ? 2 : 1;
      }
    }

    const projectNameTh =
      typeof parsed.project_name === "string" ? parsed.project_name.trim() : "";
    const projectNameEn =
      typeof parsed.project_name_en === "string" ? parsed.project_name_en.trim() : "";

    const rawDescHtml = typeof parsed.description_html === "string" ? parsed.description_html : "";
    // Defensive HTML formatting: never allow "✅ Prime ..." to be merged on the same line inside <h2>
    const formattedDescHtml = rawDescHtml.replace(
      /(<h[1-3][^>]*>)([\s\S]*?)\s*((?:✅|📍|✨)\s*Prime[\s\S]*?)(<\/h[1-3]>)/gi,
      (_, openTag: string, headline: string, primePart: string, closeTag: string) =>
        `${openTag}${headline.trim()}${closeTag}\n<p><strong>${primePart.trim()}</strong></p>`,
    );

    const rawSocialPost = typeof parsed.social_post === "string" ? parsed.social_post : "";
    const formattedSocialPost = rawSocialPost.replace(
      /(FOR\s+(?:RENT|SALE(?:\s*&\s*RENT)?)\s*\|[^\n]+?)\s+((?:✅|📍|✨)\s*Prime)/gi,
      "$1\n$2",
    );

    const draftId = randomUUID();
    const uploadedImagePaths = await uploadImagesToStorage(body.images ?? [], draftId);

    const formValues: Record<string, unknown> = {
      title: parsed.title || "",
      title_en: parsed.title_en || "",
      title_cn: parsed.title_cn || "",
      title_ru: parsed.title_ru || "",
      address_line1: projectNameTh || projectNameEn || undefined,
      address_line1_en: projectNameEn || projectNameTh || undefined,
      description: formattedDescHtml,
      property_type: propTypeStr,
      listing_type:
        parsed.listing_type ||
        (priceNum && rentNum ? "SALE_AND_RENT" : priceNum ? "SALE" : "RENT"),
      status: "DRAFT",
      price: priceNum,
      original_price: priceNum ?? undefined,
      rental_price: rentNum,
      original_rental_price: rentNum ?? undefined,
      size_sqm: sizeSqmNum,
      land_size_sqwah: typeof parsed.land_size_sqwah === "number" ? parsed.land_size_sqwah : null,
      bedrooms: inferredBedrooms,
      bathrooms: inferredBathrooms,
      floor: typeof parsed.floor === "number" ? parsed.floor : null,
      min_contract_months:
        typeof parsed.min_contract_months === "number" ? parsed.min_contract_months : null,
      orientation: parsed.orientation || null,
      province: parsed.province || undefined,
      district: parsed.district || undefined,
      subdistrict: parsed.subdistrict || undefined,
      popular_area: parsed.popular_area || null,
      near_transit: Boolean(parsed.transit_station_name),
      transit_station_name: parsed.transit_station_name || null,
      transit_distance_meters:
        typeof parsed.transit_distance_meters === "number" ? parsed.transit_distance_meters : null,
      is_pet_friendly: Boolean(parsed.is_pet_friendly),
      is_fully_furnished: Boolean(parsed.is_fully_furnished),
      is_renovated: Boolean(parsed.is_renovated),
      is_corner_unit: Boolean(parsed.is_corner_unit),
      has_pool_view: Boolean(parsed.has_pool_view),
      has_city_view: Boolean(parsed.has_city_view),
      // Step 4: Images & Clean Reference Post URL
      images: uploadedImagePaths.length > 0 ? uploadedImagePaths : undefined,
      property_source: postUrl || `Facebook: ${resolvedOwnerName}`,
    };

    const socialPost = formattedSocialPost || String(parsed.title || "");

    await saveImportDraft(draftId, {
      createdAt: Date.now(),
      authorName: resolvedOwnerName,
      postUrl,
      socialPost,
      ownerDraft,
      formValues,
    });

    return NextResponse.json(
      {
        ok: true,
        draftId,
        crmPath: `/protected/properties/new?vcc_import=${draftId}`,
        ownerDraft,
        uploadedImageCount: uploadedImagePaths.length,
        socialPost,
        formValues,
      },
      { headers: CORS_HEADERS },
    );
  } catch (error) {
    console.error("[VCC Extension Polish] Error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "ไม่สามารถเกลาข้อมูลด้วย AI ได้",
      },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
