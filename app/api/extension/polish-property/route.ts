import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { generateText } from "@/lib/ai/gemini";
import { requireAuthContext } from "@/lib/authz";
import { redis } from "@/lib/redis";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTransitStationsAction } from "@/features/properties/actions/fetch-master-data";
import {
  type GeoDictEntry,
  findMatchingGeoEntries,
  formatGeoPromptHint,
  guardNonThaiSeoTitles,
  sanitizeSeoTitle,
} from "./seo-title-guard";

export const maxDuration = 60;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function isSafeExternalImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "0.0.0.0" ||
      h === "::1" ||
      h === "[::1]" ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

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
    new Set(imageUrls.filter((u) => isSafeExternalImageUrl(u))),
  ).slice(0, 25);
  if (uniqueUrls.length === 0) return [];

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

          const contentLength = Number(res.headers.get("content-length") || 0);
          if (contentLength > MAX_IMAGE_BYTES) return null;

          const rawBuf = Buffer.from(await res.arrayBuffer());
          if (rawBuf.length < 2000 || rawBuf.length > MAX_IMAGE_BYTES) return null;

          const [webpBuf, thumbBuf] = await Promise.all([
            sharp(rawBuf)
              .rotate()
              .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
              .webp({ quality: 84 })
              .toBuffer(),
            sharp(rawBuf)
              .rotate()
              .resize({ width: 720, height: 720, fit: "inside", withoutEnlargement: true })
              .webp({ quality: 78 })
              .toBuffer(),
          ]);

          // Use vcc-import-v2/ prefix so getThumbnailUrl() serves -thumb.webp without breaking legacy vcc-import/ assets
          const storagePath = `vcc-import-v2/${draftId}/${num}.webp`;
          const thumbPath = `vcc-import-v2/${draftId}/${num}-thumb.webp`;
          const { uploadPropertyImageR2First } = await import("@/lib/r2-worker");
          const [mainRes] = await Promise.all([
            uploadPropertyImageR2First(storagePath, webpBuf, "image/webp", { upsert: true }),
            uploadPropertyImageR2First(thumbPath, thumbBuf, "image/webp", { upsert: true }).catch(
              () => ({ ok: false, storedInR2: false })
            ),
          ]);

          if (!mainRes.ok) {
            console.warn("[VCC Extension] image upload error:", mainRes.error);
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

const getCachedGeoDictionary = unstable_cache(
  async (): Promise<GeoDictEntry[]> => {
    const supabase = createAdminClient();
    const [rawStations, areasRes] = await Promise.all([
      getTransitStationsAction().catch(() => []),
      supabase
        .from("popular_areas_v3")
        .select("name")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]);

    const entries: GeoDictEntry[] = [];

    for (const s of rawStations || []) {
      const lbl = (s.label || {}) as Record<string, unknown>;
      const th = typeof lbl.th === "string" ? lbl.th.trim() : "";
      const en = typeof lbl.en === "string" ? lbl.en.trim() : "";
      const cn = typeof lbl.cn === "string" ? lbl.cn.trim() : "";
      const ru = typeof lbl.ru === "string" ? lbl.ru.trim() : "";
      if (!th && !en && !cn) continue;
      const transitType =
        typeof s.metadata?.transit_type === "string" ? s.metadata.transit_type.trim().toUpperCase() : undefined;
      entries.push({ kind: "station", transitType, th, en, cn, ru });
    }

    if (!areasRes.error && Array.isArray(areasRes.data)) {
      for (const row of areasRes.data as Array<{ name: unknown }>) {
        const n = row.name;
        if (!n || typeof n !== "object") continue;
        const rec = n as Record<string, unknown>;
        const th = typeof rec.th === "string" ? rec.th.trim() : "";
        const en = typeof rec.en === "string" ? rec.en.trim() : "";
        const cn = typeof rec.cn === "string" ? rec.cn.trim() : "";
        const ru = typeof rec.ru === "string" ? rec.ru.trim() : "";
        if (!th && !en && !cn) continue;
        entries.push({ kind: "area", th, en, cn, ru });
      }
    }

    return entries;
  },
  ["vcc-polish-geo-dict-v1"],
  { revalidate: 86400, tags: ["popular-areas", "master-data"] },
);

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  pruneExpiredDrafts();

  // Require either valid Extension Bearer token OR authenticated CRM session (used by /protected/properties/new)
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  const authHeader = req.headers.get("authorization") || "";
  const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
  const hasValidToken = Boolean(expectedToken && provided && provided === expectedToken);

  if (!hasValidToken) {
    try {
      const { user } = await requireAuthContext();
      if (!user) {
        return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
      }
    } catch {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
    }
  }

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

    // Load cached CRM transit stations & popular areas so AI uses the exact official CRM translations
    const geoDict = await getCachedGeoDictionary().catch(() => [] as GeoDictEntry[]);
    const matchedGeoForPrompt = findMatchingGeoEntries(rawText, geoDict);
    const crmGeoHintBlock = formatGeoPromptHint(matchedGeoForPrompt);

    const prompt = `คุณเป็นผู้เชี่ยวชาญด้านอสังหาริมทรัพย์และ SEO ระดับมืออาชีพของ VCC Asset
งานของคุณคืออ่านประกาศดิบจากเจ้าของทรัพย์ด้านล่าง แล้ว:
1) แกะข้อมูลลงฟิลด์ CRM ให้แม่นยำ (ห้ามมั่วตัวเลข ถ้าไม่มีให้ใส่ null)
2) สร้าง **SEO Titles 4 ภาษา (TH / EN / CN / RU)** สำหรับเว็บไซต์ที่เน้นติดค้นหา Google (Search-Intent First):
   - **กฎเหล็ก SEO สำหรับ Google Search:**
     • **Front-Load คีย์เวิร์ดที่คนพิมพ์ค้นหาจริงไว้ต้นประโยค (ภายใน 45 ตัวอักษรแรก):** [ธุรกรรม + ประเภททรัพย์] + [ชื่อโครงการ] + [สถานี BTS/MRT หรือย่าน] แล้วค่อยต่อด้วย [ห้องนอน/ขนาด หรือจุดเด่น 1 อย่าง]
     • **กระชับ ไม่ยาวเยิ่นเย้อ เพื่อไม่ให้ Google ตัดทิ้งเป็น ...**
     • ห้ามใส่ Emoji, แฮชแท็ก (#), ราคา, เบอร์โทร, คำโปรยสแปม ("ด่วน!!", "ถูกมาก", "HOT", "FOR RENT |") หรือจุดเด่นที่โพสต์ปฏิเสธ (เช่น ไม่รับจดทะเบียน / ห้ามเลี้ยงสัตว์)
     • ใช้ภาษาค้นหาจริงของเจ้าของภาษาแต่ละประเทศ (ห้ามแปลตรงตัว)
     • **ห้ามมีอักษรไทย (ก-ฮ) ปนใน title_en, title_cn และ title_ru เด็ดขาด!** ชื่อโครงการ ย่าน ทำเล และสถานี BTS/MRT ต้องแปลหรือทับศัพท์เป็นภาษาเป้าหมาย (สำหรับภาษาจีนและรัสเซีย ใช้ชื่อแบรนด์โครงการเป็นภาษาอังกฤษหรือแปลเป็นภาษาเป้าหมายได้ แต่ห้ามคัดลอกอักษรไทยมาปนเด็ดขาด)
   - **ภาษาไทย (title, 45–68 ตัวอักษร):**
     สูตร: [ให้เช่า/ขาย/ขายและให้เช่า] [ประเภททรัพย์] [ชื่อโครงการภาษาอังกฤษ] [(ชื่อไทย เฉพาะเมื่อชื่อสั้นและรวมทั้งประโยคยัง ≤ 68 ตัวอักษร)] [BTS/MRT หรือย่าน] [ห้องนอน + ขนาด ตร.ม.]
     • ใช้ **ชื่อโครงการภาษาอังกฤษเป็นหลัก** ตามพฤติกรรมการค้นหาจริงของคนไทย (ยกเว้นโครงการที่คนไทยพิมพ์ไทยล้วน เช่น ศุภาลัย/ลุมพินี)
     • ถ้าชื่อโครงการยาว ห้ามใส่วงเล็บชื่อไทยใน Title เพื่อไม่ให้ BTS/ทำเลโดน Google ตัดทิ้ง (ให้เอาชื่อโครงการภาษาไทยไปใส่ใน <h2> และย่อหน้าแรกของ description_html แทน)
     ตัวอย่างชื่อสั้น: "ให้เช่า คอนโด Life Asoke (ไลฟ์ อโศก) MRT เพชรบุรี 1 นอน 35 ตร.ม."
     ตัวอย่างชื่อยาว: "ให้เช่า คอนโด Ideo Q Sukhumvit 36 BTS ทองหล่อ 1 นอน 35 ตร.ม."
   - **ภาษาอังกฤษ (title_en, 45–62 ตัวอักษร, ห้ามมีอักษรไทย):**
     สูตร: [Project Name] [Property Type] for [Rent/Sale] [Area/BTS], [X Bed / X Sqm]
     ตัวอย่าง: "Ideo Q Sukhumvit 36 Condo for Rent near BTS Thong Lo, 1 Bed"
   - **ภาษาจีนตัวย่อ (title_cn, 20–35 ตัวอักษร, ห้ามมีอักษรไทยเด็ดขาด):**
     สูตร: [城市 เช่น 曼谷][Project EN/CN Name][公寓/别墅/联排别墅/办公楼][出租/出售] 近[BTS/MRT中文站名或商圈中文名] [X房X㎡]
     • ชื่อโครงการหากต้นฉบับเป็นภาษาไทย ให้ใช้ชื่อภาษาอังกฤษ (project_name_en) หรือแปลเป็นภาษาจีน ห้ามใส่อักษรไทยเด็ดขาด
     • ชื่อสถานี BTS/MRT และย่านต้องใช้คำแปลภาษาจีนจากพจนานุกรม CRM ด้านล่าง (หากไม่มีในรายการให้แปลเป็นภาษาจีนทั้งหมด ห้ามคงอักษรไทยไว้)
     ตัวอย่าง: "曼谷Ideo Q Sukhumvit 36公寓出租 近BTS通罗站 1房35㎡"
   - **ภาษารัสเซีย (title_ru, 45–65 ตัวอักษร, ห้ามมีอักษรไทยเด็ดขาด):**
     สูตร: [Аренда/Продажа] [кондо/виллы/таунхауса/офиса] [Project EN Name] Бангкок, [BTS/Area EN or RU], [X сп. / X кв.м]
     ตัวอย่าง: "Аренда кондо Ideo Q Sukhumvit 36 Бангкок, BTS Thong Lo, 1 сп."${crmGeoHintBlock}
3) เกลาโพสต์ประกาศตามโครงสร้างมาตรฐานของ VCC Asset (ตัดเบอร์โทรและ LINE ของเจ้าของออกทั้งหมด เพื่อนำไปลงเว็บและโซเชียลของเอเจนซี่):
   - **กฎเหล็กห้ามตัดเงื่อนไขละเอียดอ่อน (โดยเฉพาะ ออฟฟิศ / สำนักงาน / โกดัง / พื้นที่เชิงพาณิชย์ / ทรัพย์ที่มีหลายเรทราคา):**
     • ห้ามสรุปรวบจนรายละเอียดทางการเงินและเงื่อนไขสำคัญหายเด็ดขาด! ถ้าต้นฉบับมีข้อมูลต่อไปนี้ **ต้องคงไว้ให้ครบทุกข้อในส่วนที่ 3 (เงื่อนไขราคาและสัญญา)** ทั้งใน \`description_html\` และ \`social_post\`:
       1. **โปรโมชั่น / ราคาพิเศษ** (เช่น โปรโมชั่น Early Bird, เรทเริ่มต้น xxx บาท/ตร.ม./เดือน, ฟรีค่าเช่า/ฟรีตกแต่ง) พร้อมเงื่อนไขที่ผูกกับโปรนั้นๆ (เช่น เงินประกัน 3 เดือน ล่วงหน้า 6 เดือน)
       2. **ตัวอย่างการคำนวณพื้นที่และค่าเช่า** ถ้าต้นฉบับระบุไว้ (เช่น ตัวอย่างพื้นที่ 150 ตร.ม. ค่าเช่า 99,900 บาท/เดือน)
       3. **แพ็กเกจค่าเช่า / ตารางราคาหลายระดับครบทุกแพ็กเกจ** (เช่น แพ็กเกจ 1 / 2 / 3 พร้อมเรทบาท/ตร.ม. และเงื่อนไขมัดจำ+ล่วงหน้าของแต่ละแพ็กเกจ แยกเป็น \`<ul><li>\` ชัดเจน ห้ามตัดทิ้งหรือรวมเป็นบรรทัดเดียว)
       4. **สิ่งที่รวมในค่าเช่า / ไม่รวมในค่าเช่า** (เช่น ค่าตกแต่งสำนักงาน ค่าส่วนกลาง อินเทอร์เน็ต ค่าน้ำประปา ค่าไฟ ค่าที่จอดรถ ภาษีหัก ณ ที่จ่าย/VAT)
       5. **เงื่อนไขเฉพาะและข้อจำกัดการใช้งาน** (เช่น ระยะเวลาสัญญา 1–3 ปี, ระบบแอร์ 24 ชม. เหมาะสำหรับทำงานล่วงเวลา/วันหยุด/Live Streaming, ปรับ Layout/กั้นห้องได้, จดทะเบียนบริษัทได้/ไม่ได้, รับต่างชาติ/สัตว์เลี้ยง/ห้ามสูบบุหรี่)
     • **อิโมจิต้องตรงบริบทจริง** (เช่น แอร์ 24 ชม. ใช้ ❄️, อินเทอร์เน็ต/Wi-Fi ใช้ 🌐, ค่าเช่ารวม/แพ็กเกจ ใช้ 💵 หรือ 📋 — ห้ามใส่อิโมจิ 🏊 สระว่ายน้ำ กับแอร์หรือออฟฟิศเด็ดขาด)
   - ส่วนที่ 2: พาดหัวหลักและสรุปจุดเด่นทำเล **ต้องแยกบรรทัดชัดเจนห้ามต่อท้ายในบรรทัดเดียวกันเด็ดขาด**:
     • บรรทัดที่ 1 (ใน <h2>): เฉพาะประเภทธุรกรรม + ชื่อโครงการ (ใส่ทั้งชื่ออังกฤษและชื่อไทยเพื่อเก็บ SEO คีย์เวิร์ดครบ 2 ภาษา) เช่น <h2>FOR RENT | ให้เช่า คอนโด Metro Sky Wutthakat (เมโทร สกาย วุฒากาศ)</h2> (หรือ FOR SALE | ขาย ... / FOR SALE & RENT | ขายและให้เช่า ...)
     • บรรทัดที่ 2 (ขึ้นบรรทัดใหม่ใน <p> แยกต่างหาก): <p><strong>✅ Prime [ย่าน] Location</strong></p>
     • บรรทัดที่ 3 (ใน <p>): ประโยคสรุปจุดเด่นทำเลและห้อง 1-2 บรรทัด
   - ส่วนที่ 3: เงื่อนไขราคาและสัญญา (🏷️ ราคาขาย, 💵 ค่าเช่า/เรทต่อ ตร.ม., 🔥 โปรโมชั่นพิเศษ, 📦 แพ็กเกจค่าเช่าทั้งหมดถ้ามี, 🔒 มัดจำ+ล่วงหน้าของแต่ละเงื่อนไข, 📄 ระยะเวลาสัญญา, ✅ สิ่งที่รวมในค่าเช่า, ✨ สถานะห้อง)
   - ส่วนที่ 4: ข้อมูลพื้นฐานของทรัพย์ (📏 ขนาด ตร.ม./ตร.ว. หรือช่วงขนาด เช่น 63–900 ตร.ม., 🏢 อาคาร, ชั้น, ทิศ/วิว, 🛋️ รูปแบบห้อง/สภาพส่งมอบ)
   - ส่วนที่ 5: จุดเด่นการตกแต่ง เครื่องใช้ไฟฟ้า ระบบอาคาร (เช่น ❄️ แอร์ 24 ชม.) และเฟอร์นิเจอร์/สิทธิประโยชน์ในพื้นที่ (✨ 📺 🛋️)
   - ส่วนที่ 6: ส่วนกลางโครงการ ความปลอดภัย และสถานที่ใกล้เคียง (เลือกอิโมจิให้ตรงประเภททรัพย์ เช่น 🏢 ❄️ 🌐 🛡️ 📍 หรือ 🏊 สำหรับคอนโด/บ้านที่มีสระว่ายน้ำ)
   - ส่วนที่ 7: Call to Action & แฮชแท็ก (#ชื่อโครงการ #ทำเล #ประเภททรัพย์) โดยเว้นช่องติดต่อเป็น [ติดต่อ VCC Asset] (ห้ามใส่เบอร์/LINE เจ้าของ)

ข้อความประกาศต้นฉบับจากเจ้าของ:
"""
${rawText}
"""

ตอบกลับเป็น JSON เท่านั้น (ห้ามใส่ markdown code block \`\`\`json) ตามโครงสร้างนี้:
{
  "title": "SEO Title ภาษาไทยเน้นติดค้นหา Google (45–68 ตัวอักษร, ไม่มี Emoji/ราคา/แฮชแท็ก)",
  "title_en": "SEO Title English search-intent first (45–62 chars, no emoji/price/hashtags, ZERO Thai characters)",
  "title_cn": "SEO Title Simplified Chinese search-intent first (20–35 chars, 曼谷+项目英文或中文名+出租/出售+近BTS中文站名, 严禁包含任何泰语字符)",
  "title_ru": "SEO Title Russian search-intent first (45–65 chars, Аренда/Продажа+Бангкок+BTS, ZERO Thai characters)",
  "project_name": "ชื่อโครงการภาษาไทย หรือชื่อโครงการตามประกาศ (เฉพาะชื่อโครงการ ไม่มีคำว่าให้เช่า/ขาย เช่น เดอะ ไลน์ พหลโยธิน พาร์ค หรือ Noble Ploenchit) หรือ null",
  "project_name_en": "ชื่อโครงการภาษาอังกฤษ (เฉพาะชื่อโครงการ เช่น The Line Phahonyothin Park หรือ Noble Ploenchit) หรือ null",
  "description_html": "เนื้อหาส่วนที่ 2-6 จัดรูปแบบด้วย HTML Tags (<h2>, <p>, <ul>, <li>, <strong>) พร้อม Emoji สวยงาม ห้ามใส่เบอร์เจ้าของ",
  "social_post": "โพสต์พร้อมลงโซเชียลครบทั้ง 7 ส่วน (รวมหัวข้อและแฮชแท็ก) พร้อม Emoji แบบ Plain Text ห้ามใส่เบอร์เจ้าของ",
  "property_type": "CONDO | HOUSE | TOWNHOME | LAND | COMMERCIAL_BUILDING | WAREHOUSE | OFFICE_BUILDING | VILLA | POOL_VILLA | HOME_OFFICE | OTHER",
  "unit_layout": "STUDIO | SIMPLEX | ONE_BED_PLUS | DUPLEX | LOFT | PENTHOUSE | COMBINE | TWIN_HOUSE | SERVICED_OFFICE | null (สำหรับคอนโดให้ระบุประเภทห้อง เช่น 1 Bed Plus=ONE_BED_PLUS, ดูเพล็กซ์=DUPLEX, ลอฟท์/เพดานสูง=LOFT, เพนท์เฮาส์=PENTHOUSE, สตูดิโอ=STUDIO, ห้อง Combine=COMBINE, ห้องปกติ=SIMPLEX; สำหรับบ้านแฝด=TWIN_HOUSE; Serviced Office=SERVICED_OFFICE)",
  "listing_type": "SALE | RENT | SALE_AND_RENT",
  "price": number หรือ null (ราคาขายสุทธิเป็นตัวเลขบาท เช่น 4500000),
  "rental_price": number หรือ null (ค่าเช่าต่อเดือนเป็นตัวเลขบาท เช่น 18000),
  "size_sqm": number หรือ null,
  "land_size_sqwah": number หรือ null,
  "bedrooms": number หรือ null (สำหรับคอนโด/บ้าน/ทาวน์โฮม/วิลล่า ถ้าโพสต์ไม่ได้ระบุไว้ชัดเจน ให้ประเมินจากขนาดพื้นที่ ตร.ม. และบริบท เช่น คอนโด 22-55 ตร.ม. มักเป็น 1 ห้องนอน เว้นแต่ระบุสตูดิโอให้ใส่ 0, 56-95 ตร.ม. มักเป็น 2 ห้องนอน),
  "bathrooms": number หรือ null (ถ้าโพสต์ไม่ได้ระบุไว้ชัดเจน ให้ประเมินจากขนาดพื้นที่และจำนวนห้องนอน เช่น คอนโด 1 ห้องนอน/สตูดิโอ มักเป็น 1 ห้องน้ำ),
  "parking_slots": number หรือ null (จำนวนที่จอดรถ เช่น 1, 2, 4),
  "floor": number หรือ null (ถ้าเป็นคอนโด/ออฟฟิศให้เช่าชั้นเดียว = อยู่ชั้นที่เท่าไหร่; ถ้าเป็นบ้าน/ทาวน์โฮม/โฮมออฟฟิศ/อาคารทั้งหลัง = จำนวนชั้นทั้งหมด เช่น 2, 3, 4),
  "is_total_floors": boolean (true ถ้าเป็นจำนวนชั้นทั้งหมดของบ้าน/ทาวน์โฮม/วิลล่า/โฮมออฟฟิศ/ตึกแถว, false ถ้าเป็นเลขชั้นของคอนโด/ห้องเช่า),
  "maid_rooms": number หรือ null (จำนวนห้องแม่บ้าน ถ้ามี),
  "office_capacity": "จำนวนที่นั่ง/พนักงานที่รองรับ เช่น 10-15 หรือ null" หรือ null,
  "halls": number หรือ null (จำนวนห้องโถง/ห้องรับแขก ถ้ามี),
  "dining_rooms": number หรือ null (จำนวนห้องอาหาร ถ้ามี),
  "min_contract_months": number หรือ null (จำนวนเดือนของสัญญาเช่าขั้นต่ำ เช่น 1 เดือน=1, 3 เดือน=3, 6 เดือน=6, 1 ปี=12, 2 ปี=24, 3 ปี=36; ห้ามใส่เลขปีตรงๆ ต้องแปลงเป็นเดือนเสมอ),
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
  "special_features": ["เลือกเฉพาะคีย์ที่ตรงกับเงื่อนไข/จุดเด่นในโพสต์จริงเท่านั้น (ห้ามเดาถ้าโพสต์ปฏิเสธ เช่น ห้ามเลี้ยงสัตว์/ห้ามสูบบุหรี่) จากชุดคีย์: is_pet_friendly, is_foreigner_quota, allow_smoking, allow_airbnb, is_selling_with_tenant, has_flexible_lease, is_tax_registered, is_cbd, near_transit, is_renovated, is_corner_unit, is_fully_furnished, is_bare_shell, is_fully_fitted, is_never_lived_in, is_high_floor, is_smart_home, has_private_pool, is_high_ceiling, has_private_elevator, has_garden_view, has_pool_view, has_city_view, has_unblocked_view, has_river_view, facing_north, facing_south, facing_east, facing_west, is_grade_a, has_raised_floor, is_column_free, is_central_air, is_split_air, has_247_access, has_fiber_optic, has_multi_parking, is_green_building, has_large_kitchen, has_western_kitchen, has_separate_thai_kitchen, has_bar_counter, has_bathtub, has_walk_in_closet, has_private_garden, has_garage, has_bbq_area, has_home_theatre, has_private_gym, has_wine_cellar"],
  "owner_name_in_post": "ชื่อเจ้าของที่ระบุในโพสต์ เช่น คุณมิน หรือ K'Aoomeko (ถ้าไม่มีใส่ null)" หรือ null,
  "owner_phone": "เบอร์โทรเจ้าของจากโพสต์ (เฉพาะตัวเลข เช่น 0869266699) หรือ null" หรือ null,
  "owner_line_id": "LINE ID เจ้าของจากโพสต์ เช่น Aoomeko หรือ null" หรือ null,
  "owner_other_contact": "ช่องทางติดต่ออื่นๆ เช่น WhatsApp / WeChat / Email ถ้ามี หรือ null" หรือ null
}`;

    let modelName: string | undefined;
    try {
      const { getAiModelConfig } = await import("@/features/ai-settings/actions");
      const aiConfig = await getAiModelConfig();
      modelName = aiConfig.description_model || "gemini-flash-latest";
    } catch {
      modelName = "gemini-flash-latest";
    }

    const aiResponse = await generateText(prompt, modelName);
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
    // and fix context-wrong emojis (e.g. swimming pool emoji before air-conditioning)
    let formattedDescHtml = rawDescHtml
      .replace(
        /(<h[1-3][^>]*>)([\s\S]*?)\s*((?:✅|📍|✨)\s*Prime[\s\S]*?)(<\/h[1-3]>)/gi,
        (_, openTag: string, headline: string, primePart: string, closeTag: string) =>
          `${openTag}${headline.trim()}${closeTag}\n<p><strong>${primePart.trim()}</strong></p>`,
      )
      .replace(/🏊\s*(แอร์|ระบบปรับอากาศ)/g, "❄️ $1");

    const rawSocialPost = typeof parsed.social_post === "string" ? parsed.social_post : "";
    let formattedSocialPost = rawSocialPost
      .replace(
        /(FOR\s+(?:RENT|SALE(?:\s*&\s*RENT)?)\s*\|[^\n]+?)\s+((?:✅|📍|✨)\s*Prime)/gi,
        "$1\n$2",
      )
      .replace(/🏊\s*(แอร์|ระบบปรับอากาศ)/g, "❄️ $1");

    // Deterministic safety net: if rawText contains sensitive commercial/office pricing terms
    // (Early Bird / price per sqm / multi-tier packages / what's included in rent / advance payment)
    // and the AI omitted any of them, preserve them automatically without duplicating.
    const rawLines = rawText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const isContactOrSpamLine = (line: string) =>
      /(?:โทร|tel\.?|call|line\s*id|@[\w.-]+|whatsapp|wechat|inbox|ทักแชท|ติดต่อ|0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}|https?:\/\/)/i.test(
        line,
      );
    const stripLeadingDecor = (line: string) =>
      line.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D•\-*▪︎▶►]+\s*/u, "").trim();

    const sensitiveBlocks: Array<{ text: string; mustMatchTokens: string[] }> = [];
    let inPackageBlock = false;
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i] ?? "";
      if (!line || isContactOrSpamLine(line)) {
        inPackageBlock = false;
        continue;
      }
      const clean = stripLeadingDecor(line);
      if (!clean) continue;

      const isNearbyDistanceLine = /\d+(?:\.\d+)?\s*(?:กม\.?|km\b|เมตร|นาที|mins?\b)/i.test(clean);
      const isPackageHeader =
        !isNearbyDistanceLine &&
        /(?:แพ็กเกจ|แพคเกจ|\bpackage\b|\boption\b|\btier\b|\bplan\b|แบบที่|ทางเลือก(?:ที่)?|ตัวเลือก(?:ที่)?)\s*(?:ค่าเช่า|มาตรฐาน|\d+|[A-C]\b)/i.test(
          clean,
        );
      if (isPackageHeader) {
        inPackageBlock = true;
        const pkgLines = [clean];
        // Collect indented/bullet sub-lines belonging to this package (rate + deposit/advance)
        let j = i + 1;
        while (j < rawLines.length) {
          const nextLine = rawLines[j] ?? "";
          if (!nextLine || isContactOrSpamLine(nextLine)) break;
          const nextClean = stripLeadingDecor(nextLine);
          if (
            /(?:แพ็กเกจ|แพคเกจ|\bpackage\b|\boption\b|\btier\b|\bplan\b|แบบที่|ทางเลือก(?:ที่)?|ตัวเลือก(?:ที่)?)\s*(?:\d+|[A-C]\b)/i.test(
              nextClean,
            )
          ) {
            break;
          }
          if (
            /(?:บาท\s*\/\s*ตร\.?\s*ม\.?|บาท\s*\/\s*เดือน|เงินประกัน|ประกัน|มัดจำ|ล่วงหน้า|สัญญา|THB|deposit|advance|month)/i.test(
              nextClean,
            ) &&
            nextClean.length <= 110
          ) {
            pkgLines.push(nextClean);
            j++;
          } else {
            break;
          }
        }
        i = j - 1;
        const combined = pkgLines.join(" — ");
        const nums = combined.match(/\d{3,}/g) ?? [];
        sensitiveBlocks.push({
          text: combined,
          mustMatchTokens: nums.length > 0 ? nums : [clean.slice(0, 14)],
        });
        continue;
      }

      if (inPackageBlock && !/(?:บาท\s*\/\s*ตร\.?\s*ม\.?|เงินประกัน|ประกัน|มัดจำ|ล่วงหน้า)/i.test(clean)) {
        inPackageBlock = false;
      }

      // Collect multi-line "รายการที่รวมในค่าเช่า" or "ที่จอดรถ" blocks with their sub-bullets
      const isIncludedHeader = /^(?:รายการที่รวมในค่าเช่า|สิ่งที่รวมในค่าเช่า|ค่าเช่ารวม(?:อะไรบ้าง)?)\s*:?$/i.test(
        clean,
      );
      if (isIncludedHeader) {
        const incItems: string[] = [];
        let j = i + 1;
        while (j < rawLines.length && incItems.length < 8) {
          const nextLine = rawLines[j] ?? "";
          if (!nextLine || isContactOrSpamLine(nextLine)) break;
          if (/^[✓✔•\-*▪︎✅]/.test(nextLine)) {
            incItems.push(stripLeadingDecor(nextLine));
            j++;
          } else {
            break;
          }
        }
        if (incItems.length > 0) {
          i = j - 1;
          sensitiveBlocks.push({
            text: `รวมในค่าเช่า: ${incItems.join(", ")}`,
            mustMatchTokens: [incItems[0]!.slice(0, 10)],
          });
          continue;
        }
      }

      const isPromoOrRate =
        /(?:โปรโมชั่น|โปรฯ|โปรพิเศษ|Early\s*Bird|ราคาพิเศษ|บาท\s*\/\s*ตร\.?\s*ม\.?|THB\s*\/\s*sq\.?\s*m\.?|ตัวอย่างพื้นที่|ค่าเช่ารวม|ราคารวม|รวมค่าส่วนกลาง|ฟรีค่าส่วนกลาง|ไม่รวมค่าไฟ|ไม่รวมค่าน้ำ|ค่าไฟ(?:ฟ้า)?\s*:?\s*\d|ค่าน้ำ(?:ประปา)?\s*:?\s*\d|รถยนต์\s*:?\s*[\d,]+\s*บาท|รถจักรยานยนต์\s*:?\s*[\d,]+\s*บาท|Visitor\s*Parking|ไม่รวม\s*VAT|รวม\s*VAT|ภาษีมูลค่าเพิ่ม|หัก\s*ณ\s*ที่จ่าย)/i.test(
          clean,
        );
      const isDepositAdvance =
        /(?:เงินประกัน|ประกัน|มัดจำ).*(?:ล่วงหน้า)|(?:ล่วงหน้า).*(?:เงินประกัน|ประกัน|มัดจำ)|(?:deposit).*(?:advance)/i.test(
          clean,
        );
      const isSensitiveRestriction =
        /(?:จดทะเบียนบริษัท|จดบริษัท|รับต่างชาติ|ไม่รับต่างชาติ|ไม่รับสัตว์เลี้ยง|ห้ามเลี้ยงสัตว์|ห้ามสูบบุหรี่|แอร์\s*24\s*ช|ปรับอากาศ.*24|ไลฟ์สด|live\s*stream)/i.test(
          clean,
        );

      if ((isPromoOrRate || isDepositAdvance || isSensitiveRestriction) && clean.length <= 160) {
        const nums = clean.match(/\d[\d,.]*/g) ?? [];
        const keyToken = clean.match(
          /(?:Early\s*Bird|ค่าเช่ารวม|ราคารวม|รวมค่า|ไม่รวมค่า|ค่าไฟ|ค่าน้ำ|รถยนต์|รถจักรยานยนต์|Visitor|ไม่รวม\s*VAT|VAT|ภาษีมูลค่าเพิ่ม|ตัวอย่างพื้นที่|โปรโมชั่น|จดทะเบียนบริษัท|จดบริษัท|แอร์\s*24|ไลฟ์สด|ห้ามสูบบุหรี่|ไม่รับสัตว์เลี้ยง|ห้ามเลี้ยงสัตว์)/i,
        )?.[0];
        const tokens = [...nums.slice(0, 2), ...(keyToken ? [keyToken] : [])];
        if (tokens.length > 0) {
          sensitiveBlocks.push({ text: clean, mustMatchTokens: tokens });
        }
      }
    }

    if (sensitiveBlocks.length > 0) {
      const descPlain = formattedDescHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const missingForHtml = sensitiveBlocks.filter(
        (b) => !b.mustMatchTokens.every((tok) => descPlain.toLowerCase().includes(tok.toLowerCase())),
      );
      if (missingForHtml.length > 0) {
        const escapeHtml = (s: string) =>
          s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const extraHtmlBlock = `\n<p><strong>📌 รายละเอียดราคา แพ็กเกจ และเงื่อนไขเพิ่มเติม</strong></p>\n<ul>\n${missingForHtml
          .map((b) => `<li>${escapeHtml(b.text)}</li>`)
          .join("\n")}\n</ul>`;
        // Insert right after the pricing/terms </ul> if found, otherwise append at end
        const termsAnchor = formattedDescHtml.match(/(เงื่อนไขราคาและสัญญา[\s\S]*?<\/ul>)/i);
        if (termsAnchor?.[0]) {
          formattedDescHtml = formattedDescHtml.replace(
            termsAnchor[0],
            `${termsAnchor[0]}${extraHtmlBlock}`,
          );
        } else {
          formattedDescHtml = `${formattedDescHtml}${extraHtmlBlock}`;
        }
      }

      const missingForSocial = sensitiveBlocks.filter(
        (b) =>
          !b.mustMatchTokens.every((tok) =>
            formattedSocialPost.toLowerCase().includes(tok.toLowerCase()),
          ),
      );
      if (missingForSocial.length > 0) {
        const extraSocialBlock = `\n\n📌 รายละเอียดราคา แพ็กเกจ และเงื่อนไขเพิ่มเติม\n${missingForSocial
          .map((b) => `• ${b.text}`)
          .join("\n")}`;
        const ctaIdx = formattedSocialPost.search(/\n(?:#|\[ติดต่อ|📞|📲|สนใจติดต่อ)/);
        if (ctaIdx > 0) {
          formattedSocialPost = `${formattedSocialPost.slice(0, ctaIdx)}${extraSocialBlock}${formattedSocialPost.slice(ctaIdx)}`;
        } else {
          formattedSocialPost = `${formattedSocialPost}${extraSocialBlock}`;
        }
      }
    }

    const draftId = randomUUID();
    const uploadedImagePaths = await uploadImagesToStorage(body.images ?? [], draftId);

    // Auto-detect all Step 2 Special Features (AI special_features + negation-safe Thai/EN regex)
    const ALLOWED_SPECIAL_FEATURES = new Set<string>([
      "is_pet_friendly",
      "is_foreigner_quota",
      "allow_smoking",
      "allow_airbnb",
      "is_selling_with_tenant",
      "has_flexible_lease",
      "is_tax_registered",
      "is_cbd",
      "near_transit",
      "is_renovated",
      "is_corner_unit",
      "is_fully_furnished",
      "is_bare_shell",
      "is_fully_fitted",
      "is_never_lived_in",
      "is_high_floor",
      "is_smart_home",
      "has_private_pool",
      "is_high_ceiling",
      "has_private_elevator",
      "has_garden_view",
      "has_pool_view",
      "has_city_view",
      "has_unblocked_view",
      "has_river_view",
      "facing_north",
      "facing_south",
      "facing_east",
      "facing_west",
      "is_grade_a",
      "has_raised_floor",
      "is_column_free",
      "is_central_air",
      "is_split_air",
      "has_247_access",
      "has_fiber_optic",
      "has_multi_parking",
      "is_green_building",
      "has_large_kitchen",
      "has_western_kitchen",
      "has_separate_thai_kitchen",
      "has_bar_counter",
      "has_bathtub",
      "has_walk_in_closet",
      "has_private_garden",
      "has_garage",
      "has_bbq_area",
      "has_home_theatre",
      "has_private_gym",
      "has_wine_cellar",
    ]);

    const detectedFeatures: Record<string, boolean> = {};
    if (Array.isArray(parsed.special_features)) {
      for (const k of parsed.special_features) {
        if (typeof k === "string" && ALLOWED_SPECIAL_FEATURES.has(k)) {
          detectedFeatures[k] = true;
        }
      }
    }

    // Negation guards for sensitive rules
    const noPets =
      /(?:ไม่รับ|ไม่ให้|ห้าม|งด|ไม่อนุญาต)[^\n]{0,15}(?:สัตว์เลี้ยง|สัตว์|หมา|แมว)|(?:เลี้ยงสัตว์|สัตว์เลี้ยง|pets?)[^\n]{0,12}(?:ไม่ได้|ไม่รับ|ไม่อนุญาต|not\s*allowed|prohibited)|\bno\s*pets?\b|\bnot\s*pet[\s-]?friendly\b/i.test(
        rawText,
      );
    const noSmoking =
      /(?:ไม่รับ|ไม่ให้|ห้าม|งด|ปลอด|ไม่อนุญาต)[^\n]{0,12}(?:สูบบุหรี่|บุหรี่)|(?:สูบบุหรี่|smoking)[^\n]{0,10}(?:ไม่ได้|not\s*allowed|prohibited)|\bno\s*smoking\b/i.test(
        rawText,
      );
    const noAirbnb =
      /(?:ห้าม|งด|ไม่รับ|ไม่อนุญาต)[^\n]{0,12}(?:airbnb|ปล่อยรายวัน)|airbnb[^\n]{0,12}(?:ไม่ได้|not\s*allowed|prohibited)|\bno\s*airbnb\b/i.test(
        rawText,
      );
    const noTaxReg =
      /(?:ไม่รับ|ไม่ให้|ไม่สะดวก|ห้าม|งด|ไม่อนุญาต|ไม่สามารถ)[^\n]{0,15}(?:จดทะเบียน(?:บริษัท)?|จดบริษัท|company\s*registrat)/i.test(
        rawText,
      ) ||
      /ไม่\s*(?:จดทะเบียน(?:บริษัท)?|จดบริษัท)/i.test(rawText) ||
      /(?:จดทะเบียน(?:บริษัท)?|จดบริษัท|company\s*registrat)[^\n]{0,12}(?:ไม่ได้|ไม่รับ|ไม่อนุญาต|no\b|not\s*allowed)/i.test(
        rawText,
      ) ||
      /\bno\s*company\s*registrat/i.test(rawText);
    const noShortTerm =
      /(?:ไม่รับ|ไม่ให้|ห้าม|งด|ไม่อนุญาต)[^\n]{0,15}(?:สัญญาระยะสั้น|เช่าระยะสั้น|ระยะสั้น|รายเดือน|short[\s-]?term)|(?:สัญญาระยะสั้น|เช่าระยะสั้น|short[\s-]?term)[^\n]{0,12}(?:ไม่ได้|ไม่รับ|not\s*allowed)|\bno\s*short[\s-]?term\b/i.test(
        rawText,
      );
    const noForeigner =
      /(?:ไม่รับ|งดรับ|งด|ห้าม)[^\n]{0,12}(?:ต่างชาติ|ชาวต่างชาติ|expat|foreigners?)|เฉพาะคนไทย|\bthai\s*(?:only|quota\s*only)\b|\bno\s*foreigners?\b/i.test(
        rawText,
      );
    const noMaidRoom = /(?:ไม่มี|no)\s*(?:ห้องแม่บ้าน|maid(?:'s)?\s*room)/i.test(rawText);
    const noBathtub = /(?:ไม่มี|no)\s*(?:อ่างอาบน้ำ|bathtub|jacuzzi)/i.test(rawText);
    const notRenovated = /(?:ยังไม่|ไม่ได้)\s*รีโนเวท|not\s*renovated/i.test(rawText);
    const noFurniture =
      /(?:ไม่มี|ไม่รวม|ไม่ให้)\s*เฟอร์(?:นิเจอร์)?|\bno\s*furniture\b|\bunfurnished\b/i.test(rawText);
    const noTenant = /(?:ไม่มีผู้เช่า|ห้องว่างพร้อมอยู่|\bvacant\b)/i.test(rawText);

    if (noPets) delete detectedFeatures.is_pet_friendly;
    if (noSmoking) delete detectedFeatures.allow_smoking;
    if (noAirbnb) delete detectedFeatures.allow_airbnb;
    if (noTaxReg) delete detectedFeatures.is_tax_registered;
    if (noShortTerm) delete detectedFeatures.has_flexible_lease;
    if (noForeigner) delete detectedFeatures.is_foreigner_quota;
    if (noBathtub) delete detectedFeatures.has_bathtub;
    if (notRenovated) delete detectedFeatures.is_renovated;
    if (noFurniture) delete detectedFeatures.is_fully_furnished;
    if (noTenant) delete detectedFeatures.is_selling_with_tenant;

    const regexFeatureRules: Array<[string, RegExp, boolean?]> = [
      ["is_pet_friendly", /pet[\s-]?friendly|เลี้ยงสัตว์ได้|รับสัตว์เลี้ยง|อนุญาตให้เลี้ยงสัตว์/i, !noPets],
      ["is_foreigner_quota", /foreign(?:er)?\s*quota|โควต้า?ต่างชาติ|รับต่างชาติ|รับชาวต่างชาติ|expat\s*welcome/i, !noForeigner],
      ["allow_smoking", /สูบบุหรี่ได้|smoking\s*allowed/i, !noSmoking],
      ["allow_airbnb", /airbnb\s*(?:friendly|allowed|ok)|รองรับ\s*airbnb|ปล่อย\s*airbnb\s*ได้/i, !noAirbnb],
      ["is_selling_with_tenant", /ขายพร้อมผู้เช่า|sell(?:ing)?\s*with\s*tenant/i, !noTenant],
      ["has_flexible_lease", /สัญญาระยะสั้น|เช่าระยะสั้น|short[\s-]?term|flexible\s*lease|สัญญา\s*[1-6]\s*เดือน/i, !noShortTerm],
      ["is_tax_registered", /จดทะเบียนบริษัท|จดบริษัทได้|company\s*registrat/i, !noTaxReg],
      ["is_renovated", /รีโนเวท|ตกแต่งใหม่|renovated/i, !notRenovated],
      ["is_corner_unit", /ห้องมุม|หลังมุม|corner\s*unit/i],
      ["is_fully_furnished", /เฟอร์นิเจอร์ครบ|เฟอร์ครบ|ตกแต่งครบ|fully\s*furnished/i, !noFurniture],
      ["is_bare_shell", /ห้องเปล่า|บ้านเปล่า|bare\s*shell|unfurnished/i],
      ["is_fully_fitted", /fully\s*fitted/i],
      ["is_never_lived_in", /มือหนึ่ง|มือ\s*1\b|ห้องใหม่ไม่เคยเข้าอยู่|ไม่เคยเข้าอยู่|brand\s*new|never\s*lived\s*in/i],
      ["is_high_floor", /ชั้นสูง|high\s*floor/i],
      ["is_smart_home", /smart\s*home|สมาร์ทโฮม|digital\s*door\s*lock/i],
      ["has_private_pool", /สระว่ายน้ำส่วนตัว|สระส่วนตัว|private\s*pool|pool\s*villa|พูลวิลล่า/i],
      ["is_high_ceiling", /เพดานสูง|double\s*volume|high\s*ceiling|\bduplex\b|\bloft\b|ดูเพล็กซ์/i],
      ["has_private_elevator", /ลิฟต์ส่วนตัว|private\s*(?:lift|elevator)/i],
      ["has_garden_view", /วิวสวน|garden\s*view|park\s*view/i],
      ["has_pool_view", /วิวสระ|pool\s*view/i],
      ["has_city_view", /วิวเมือง|city\s*view/i],
      ["has_unblocked_view", /วิวโล่ง|ไม่บล็อกวิว|ไม่บังวิว|unblocked\s*view/i],
      ["has_river_view", /วิวแม่น้ำ|วิวโค้งน้ำ|river\s*view/i],
      ["is_grade_a", /grade\s*a\b|เกรด\s*a\b|เกรดเอ/i],
      ["has_raised_floor", /raised\s*floor|พื้นยก/i],
      ["is_column_free", /column[\s-]?free|ไม่มีเสา/i],
      ["is_central_air", /central\s*air|แอร์ส่วนกลาง/i],
      ["is_split_air", /split[\s-]?type|แอร์แยก/i],
      ["has_247_access", /เข้าออก\s*24\s*(?:ชม\.|ชั่วโมง)|24\/7\s*access/i],
      ["has_fiber_optic", /fiber\s*optic|ไฟเบอร์ออปติก/i],
      ["has_multi_parking", /จอดรถได้หลายคัน|multi\s*parking|ที่จอดรถ\s*[3-9]\d*\s*คัน/i],
      ["is_green_building", /green\s*building|\bleed\b/i],
      ["has_large_kitchen", /ครัวใหญ่|large\s*kitchen/i],
      ["has_western_kitchen", /ครัวฝรั่ง|western\s*kitchen/i],
      ["has_separate_thai_kitchen", /ครัวไทย|thai\s*kitchen/i],
      ["has_bar_counter", /เคาน์เตอร์บาร์|bar\s*counter/i],
      ["has_bathtub", /อ่างอาบน้ำ|bathtub|jacuzzi|จากุซซี่/i, !noBathtub],
      ["has_walk_in_closet", /walk[\s-]?in\s*closet|ห้องแต่งตัว/i],
      ["has_private_garden", /สวนส่วนตัว|private\s*garden/i],
      ["has_garage", /โรงจอดรถ|garage/i],
      ["has_bbq_area", /บาร์บีคิว|\bbbq\b/i],
      ["has_home_theatre", /โฮมเธียเตอร์|home\s*theat(?:re|er)/i],
      ["has_private_gym", /ฟิตเนสส่วนตัว|private\s*gym/i],
      ["has_wine_cellar", /ห้องเก็บไวน์|ตู้ไวน์|wine\s*cellar/i],
    ];

    for (const [key, re, guard] of regexFeatureRules) {
      if (guard === false) continue;
      if (re.test(rawText)) {
        detectedFeatures[key] = true;
      }
    }
    if (detectedFeatures.is_bare_shell) {
      delete detectedFeatures.is_fully_furnished;
    }

    // Auto-mark is_tax_registered for dedicated Office Buildings unless explicitly disallowed
    if (propTypeStr === "OFFICE_BUILDING" && !noTaxReg) {
      detectedFeatures.is_tax_registered = true;
    }

    // Auto-mark has_flexible_lease from min_contract_months:
    // - Office / Home Office: <= 12 months (1 year)
    // - All other property types: <= 6 months
    if (
      !noShortTerm &&
      typeof parsed.min_contract_months === "number" &&
      parsed.min_contract_months > 0
    ) {
      const isOfficeType =
        propTypeStr === "OFFICE_BUILDING" ||
        propTypeStr === "HOME_OFFICE" ||
        propTypeStr === "COMMERCIAL_BUILDING";
      const maxFlexibleMonths = isOfficeType ? 12 : 6;
      if (parsed.min_contract_months <= maxFlexibleMonths) {
        detectedFeatures.has_flexible_lease = true;
      }
    }

    // Derived signals from floor / total floors / parking / maid / office capacity / orientation / transit
    const floorNum = typeof parsed.floor === "number" && parsed.floor > 0 ? parsed.floor : null;
    const isLandedBuildingType = [
      "HOUSE",
      "TOWNHOME",
      "VILLA",
      "POOL_VILLA",
      "HOME_OFFICE",
      "COMMERCIAL_BUILDING",
    ].includes(propTypeStr);
    const isTotalFloors =
      typeof parsed.is_total_floors === "boolean"
        ? parsed.is_total_floors
        : isLandedBuildingType && (floorNum === null || floorNum <= 8);

    // Parking slots (AI + Thai/EN regex fallback)
    let parkingSlotsNum: number | null =
      typeof parsed.parking_slots === "number" && parsed.parking_slots > 0
        ? parsed.parking_slots
        : null;
    if (parkingSlotsNum === null) {
      const pMatch =
        rawText.match(/(?:ที่จอดรถ|จอดรถ(?:ได้)?|จอดได้|parking)\s*[:：]?\s*(\d{1,2})\s*(?:คัน|cars?|lots?|spaces?)?/i) ??
        rawText.match(/(\d{1,2})\s*(?:ที่จอดรถ|คัน\s*(?:ที่จอด|จอดรถ)|parking\s*(?:spaces?|lots?|cars?))/i);
      if (pMatch?.[1]) {
        const n = Number(pMatch[1]);
        if (n > 0 && n <= 50) parkingSlotsNum = n;
      }
    }
    if (parkingSlotsNum !== null && parkingSlotsNum >= 3) {
      detectedFeatures.has_multi_parking = true;
    }

    // Maid rooms (AI + regex fallback)
    let maidRoomsNum: number | null =
      typeof parsed.maid_rooms === "number" && parsed.maid_rooms > 0 ? parsed.maid_rooms : null;
    if (maidRoomsNum === null) {
      const mMatch =
        rawText.match(/(\d)\s*(?:ห้องแม่บ้าน|maid(?:'s)?\s*rooms?)/i) ??
        rawText.match(/(?:ห้องแม่บ้าน|maid(?:'s)?\s*room)\s*[:：]?\s*(\d)/i);
      if (mMatch?.[1]) {
        maidRoomsNum = Number(mMatch[1]);
      } else if (!noMaidRoom && /ห้องแม่บ้าน|maid(?:'s)?\s*room/i.test(rawText)) {
        maidRoomsNum = 1;
      }
    }

    // Office capacity (AI + regex fallback)
    let officeCapacityStr: string | null =
      typeof parsed.office_capacity === "string" && parsed.office_capacity.trim()
        ? parsed.office_capacity.trim()
        : null;
    if (!officeCapacityStr) {
      const capMatch = rawText.match(
        /(?:รองรับ(?:พนักงาน)?|นั่งได้|capacity)\s*[:：]?\s*(\d{1,3}(?:\s*[-–~]\s*\d{1,3})?)\s*(?:คน|ท่าน|ที่นั่ง|seats?|pax|staff|workstations?)/i,
      );
      if (capMatch?.[1]) officeCapacityStr = capMatch[1].replace(/\s+/g, "");
    }

    const hallsNum = typeof parsed.halls === "number" && parsed.halls > 0 ? parsed.halls : null;
    const diningRoomsNum =
      typeof parsed.dining_rooms === "number" && parsed.dining_rooms > 0 ? parsed.dining_rooms : null;

    if (!isTotalFloors && floorNum !== null && floorNum >= 15) {
      detectedFeatures.is_high_floor = true;
    }
    const orient = typeof parsed.orientation === "string" ? parsed.orientation.toUpperCase() : "";
    if (orient.includes("N")) detectedFeatures.facing_north = true;
    if (orient.includes("S")) detectedFeatures.facing_south = true;
    if (orient.includes("E")) detectedFeatures.facing_east = true;
    if (orient.includes("W")) detectedFeatures.facing_west = true;
    if (parsed.transit_station_name) detectedFeatures.near_transit = true;

    // Detect unit_layout (AI + Thai/EN regex fallback)
    const ALLOWED_UNIT_LAYOUTS = new Set([
      "STUDIO",
      "SIMPLEX",
      "ONE_BED_PLUS",
      "DUPLEX",
      "LOFT",
      "PENTHOUSE",
      "COMBINE",
      "TWIN_HOUSE",
      "SERVICED_OFFICE",
    ]);
    let resolvedUnitLayout: string | null =
      typeof parsed.unit_layout === "string" &&
      ALLOWED_UNIT_LAYOUTS.has(parsed.unit_layout.trim().toUpperCase())
        ? parsed.unit_layout.trim().toUpperCase()
        : null;

    if (!resolvedUnitLayout) {
      if (propTypeStr === "CONDO") {
        if (/penthouse|เพนท์?เฮ้า?ส์?|เพ้นท์?เฮ้า?ส์?|sky\s*villa|สกายวิลล่า|ห้องชั้นบนสุด/i.test(rawText)) {
          resolvedUnitLayout = "PENTHOUSE";
        } else if (
          /\bduplex\b|ดูเพล็?กซ์?|ดูเพ็?กซ์?|คอนโด\s*(?:2|สอง)\s*ชั้น|ห้อง\s*(?:2|สอง)\s*ชั้น|(?:2|two)[\s-]*(?:story|storey|floor)s?\s*(?:condo|unit|room)/i.test(
            rawText,
          )
        ) {
          resolvedUnitLayout = "DUPLEX";
        } else if (
          /\bloft\b|ลอฟท์?|ลอฟต์?|double\s*volume|high\s*ceiling|เพดานสูง|ฝ้าสูง|โถงสูง|ชั้นลอย|mezzanine|duo\s*space|ดูโอ\s*สเปซ|vertiplex|เวอร์ติเพล็กซ์?/i.test(
            rawText,
          )
        ) {
          resolvedUnitLayout = "LOFT";
        } else if (
          /1\s*(?:bed(?:room)?|br|b\b|ห้องนอน|นอน)\s*(?:\+|plus|พลัส|พลาส)|1\s*\+\s*1\s*(?:bed|br|นอน|ห้อง)?|1\s*(?:ห้องนอน|นอน)\s*(?:[+&และ,/\s]|มี)*\s*(?:1\s*)?(?:ห้องทำงาน|ห้องอเนกประสงค์|ห้องหนังสือ|อเนกประสงค์|study|office|multipurpose)|1\s*(?:bed(?:room)?|br)\s*(?:with|\+|and)\s*(?:study|office|multipurpose)|ห้องพลัส/i.test(
            rawText,
          )
        ) {
          resolvedUnitLayout = "ONE_BED_PLUS";
        } else if (/\bcombine(?:d)?\b|คอมบายน์?|ห้องตีทะลุ|ตีทะลุ|ห้องเชื่อมกัน|รวม\s*2\s*ห้อง/i.test(rawText)) {
          resolvedUnitLayout = "COMBINE";
        } else if (inferredBedrooms === 0 || /สตูดิโอ|ห้องสตู|\bสตู\b|\bstudio\b/i.test(rawText)) {
          resolvedUnitLayout = "STUDIO";
        } else {
          resolvedUnitLayout = "SIMPLEX";
        }
      } else if (["HOUSE", "TOWNHOME"].includes(propTypeStr)) {
        if (/บ้านแฝด|แฝดอิสระ|twin\s*house|twin\s*home|semi[\s-]*detached|duplex\s*house/i.test(rawText)) {
          resolvedUnitLayout = "TWIN_HOUSE";
        }
      } else if (["OFFICE_BUILDING", "HOME_OFFICE"].includes(propTypeStr)) {
        if (/serviced?\s*office|ออฟฟิศพร้อมใช้|ออฟฟิศสำเร็จรูป|สำนักงานพร้อมใช้|private\s*office|co[\s-]*working/i.test(rawText)) {
          resolvedUnitLayout = "SERVICED_OFFICE";
        }
      }
    }

    const sanitizedTitleTh = sanitizeSeoTitle(parsed.title);
    const rawSanitizedEn = sanitizeSeoTitle(parsed.title_en);
    const rawSanitizedCn = sanitizeSeoTitle(parsed.title_cn);
    const rawSanitizedRu = sanitizeSeoTitle(parsed.title_ru);

    const postGeoContext = [
      rawText,
      typeof parsed.transit_station_name === "string" ? parsed.transit_station_name : "",
      typeof parsed.popular_area === "string" ? parsed.popular_area : "",
      rawSanitizedEn,
      rawSanitizedCn,
      rawSanitizedRu,
    ].join(" ");
    const matchedGeoAll = findMatchingGeoEntries(postGeoContext, geoDict);

    const guardedTitles = await guardNonThaiSeoTitles({
      titleTh: sanitizedTitleTh,
      titleEn: rawSanitizedEn,
      titleCn: rawSanitizedCn,
      titleRu: rawSanitizedRu,
      fullGeoDict: geoDict,
      matchedGeo: matchedGeoAll,
      projectNameEn: projectNameEn || "",
      propTypeStr,
      popularArea: typeof parsed.popular_area === "string" ? parsed.popular_area : "",
      transitStationName:
        typeof parsed.transit_station_name === "string" ? parsed.transit_station_name : "",
      rewriteWithAi: async (repairPrompt) => {
        const repairRes = await generateText(repairPrompt, modelName);
        return repairRes.text;
      },
    });

    const formValues: Record<string, unknown> = {
      ...detectedFeatures,
      title: sanitizedTitleTh,
      title_en: guardedTitles.titleEn,
      title_cn: guardedTitles.titleCn,
      title_ru: guardedTitles.titleRu,
      address_line1: projectNameTh || projectNameEn || undefined,
      address_line1_en: projectNameEn || projectNameTh || undefined,
      description: formattedDescHtml,
      property_type: propTypeStr,
      unit_layout: resolvedUnitLayout,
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
      parking_slots: parkingSlotsNum,
      floor: floorNum,
      is_total_floors: isTotalFloors,
      maid_rooms: maidRoomsNum,
      office_capacity: officeCapacityStr,
      halls: hallsNum,
      dining_rooms: diningRoomsNum,
      min_contract_months:
        typeof parsed.min_contract_months === "number" ? parsed.min_contract_months : null,
      orientation: parsed.orientation || null,
      province: parsed.province || undefined,
      district: parsed.district || undefined,
      subdistrict: parsed.subdistrict || undefined,
      popular_area: parsed.popular_area || null,
      near_transit: Boolean(parsed.transit_station_name) || Boolean(detectedFeatures.near_transit),
      transit_station_name: parsed.transit_station_name || null,
      transit_distance_meters:
        typeof parsed.transit_distance_meters === "number" ? parsed.transit_distance_meters : null,
      is_pet_friendly: !noPets && (Boolean(parsed.is_pet_friendly) || Boolean(detectedFeatures.is_pet_friendly)),
      is_fully_furnished:
        !noFurniture &&
        !detectedFeatures.is_bare_shell &&
        (Boolean(parsed.is_fully_furnished) || Boolean(detectedFeatures.is_fully_furnished)),
      is_renovated: !notRenovated && (Boolean(parsed.is_renovated) || Boolean(detectedFeatures.is_renovated)),
      is_corner_unit: Boolean(parsed.is_corner_unit) || Boolean(detectedFeatures.is_corner_unit),
      has_pool_view: Boolean(parsed.has_pool_view) || Boolean(detectedFeatures.has_pool_view),
      has_city_view: Boolean(parsed.has_city_view) || Boolean(detectedFeatures.has_city_view),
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
