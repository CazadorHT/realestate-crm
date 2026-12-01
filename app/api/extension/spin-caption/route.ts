import { NextRequest, NextResponse } from "next/server";
import { generateText } from "@/lib/ai/gemini";

export const maxDuration = 45;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface SpinCaptionRequest {
  property: {
    id: string;
    title: string;
    description?: string;
    listingType?: string;
    propertyType?: string;
    salePrice?: number | null;
    rentPrice?: number | null;
    bedrooms?: number | null;
    unitLayout?: string | null;
    bathrooms?: number | null;
    sizeSqm?: number | null;
    district?: string;
    popularArea?: string;
    publicUrl?: string;
  };
  groupName?: string;
  groupId?: string;
  angle?: "general" | "expat_en" | "investor" | "pet_friendly";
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
    const body = (await req.json()) as SpinCaptionRequest;
    const p = body.property;
    if (!p?.title) {
      return NextResponse.json(
        { ok: false, error: "Missing property data" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const angle = body.angle || "general";
    const angleGuide: Record<string, string> = {
      general: "ภาษาไทยอ่านง่าย พรีเมียม น่าทัก เน้นความคุ้มค่าและพร้อมเข้าอยู่",
      expat_en: "Write primarily in crisp, inviting English for Expats/Foreigners with a short Thai summary line",
      investor: "เน้นมุมการลงทุน Yield / ราคาคุ้มค่ากว่าตลาด / ศักยภาพทำเล",
      pet_friendly: "เน้นจุดขาย Pet-Friendly / พื้นที่กว้าง / เหมาะกับคนเลี้ยงสัตว์",
    };

    const cleanGroupId = (body.groupId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    const srcTag = cleanGroupId ? `fb_grp_${cleanGroupId}` : "fb_grp";
    const trackingUrl = p.publicUrl
      ? `${p.publicUrl}${p.publicUrl.includes("?") ? "&" : "?"}src=${srcTag}`
      : "";

    const prompt = `คุณคือนายหน้ามืออาชีพของ VCC Asset
ช่วยเขียนแคปชันโพสต์ลงกลุ่ม Facebook / Marketplace สำหรับทรัพย์นี้ โดย **เปลี่ยนพาดหัวและการเรียงจุดขายให้สดใหม่ไม่ซ้ำโพสต์เดิม**

กลุ่มเป้าหมาย: ${body.groupName || "กลุ่มอสังหาฯ Facebook"}
สไตล์ที่ต้องการ: ${angleGuide[angle] || angleGuide.general}

ข้อมูลทรัพย์:
- หัวข้อ: ${p.title}
- ประเภท: ${p.propertyType || "CONDO"} (${p.listingType || "RENT"})
- ราคาขาย: ${p.salePrice ? `${p.salePrice.toLocaleString()} บาท` : "-"}
- ค่าเช่า: ${p.rentPrice ? `${p.rentPrice.toLocaleString()} บาท/เดือน` : "-"}
- ขนาด: ${p.sizeSqm ? `${p.sizeSqm} ตร.ม.` : "-"} | ${p.bedrooms ?? "-"} ห้องนอน ${p.bathrooms ?? "-"} ห้องน้ำ${p.unitLayout && p.unitLayout !== "SIMPLEX" ? ` | รูปแบบห้อง: ${p.unitLayout.replace(/_/g, " ")}` : ""}
- ทำเล: ${p.popularArea || p.district || "-"}
- รายละเอียดเดิม: ${(p.description || "").slice(0, 900)}

กติกาเหล็ก (สำคัญมาก):
1. **ขอเนื้อๆ ไม่มีน้ำ!** ห้ามเขียนย่อหน้าเกริ่นนำยาวๆ แบบ "หากคุณกำลังมองหา...", "สัมผัสประสบการณ์...", "ตอบโจทย์ไลฟ์สไตล์..." เด็ดขาด
2. **ห้ามใส่ลิงก์ URL (http/https/www) ในเนื้อหาโพสต์เด็ดขาด!** (เพื่อกัน Facebook ปิดการมองเห็น) ให้เขียน CTA สั้นๆ แบบสุภาพเป็นกลาง (ไม่ใช้คำลงท้าย ครับ/ค่ะ) เช่น "📩 สนใจนัดชมหรือขอรูปเพิ่ม ทักแชทได้เลย"
3. **ระบุชื่อโครงการ + ย่าน/ทำเลให้ชัดเจนตั้งแต่บรรทัดแรก!** ขึ้นต้นด้วย [Agent Post] และ **ต้องเว้นบรรทัดว่าง 1 บรรทัดระหว่างแต่ละหมวด** เพื่อให้อ่านง่ายสบายตาบนมือถือ ตามโครงสร้างนี้เป๊ะๆ:

🔥 [Agent Post] ให้เช่า/ขาย [ประเภททรัพย์] ชื่อโครงการเต็ม — ย่าน/ทำเล (ใกล้ BTS/MRT อะไร)
💰 ราคาขาย/เช่า + เงื่อนไขสัญญา
📏 พื้นที่ใช้สอย / ที่ดิน | 🛏️ ห้องนอน/ห้องน้ำ | 🏢 ชั้น / 🚗 ที่จอดรถ

✅ จุดเด่นสั้นๆ กระชับ 3-4 บรรทัด (ใช้ ✅ หรือ ✨ นำหน้า ห้ามใช้ขีด -)
✅ ...
✅ ...

📍 ทำเล: ย่าน/ถนน + สถานที่สำคัญ / รถไฟฟ้าใกล้เคียง
📩 สนใจนัดชมหรือขอรูปเพิ่ม ทักแชทได้เลย (ยินดีรับ Co-Agent)

#แฮชแท็ก1 #แฮชแท็ก2 #แฮชแท็ก3 #แฮชแท็ก4

4. ใช้ Plain Text เท่านั้น ห้ามใช้ Markdown (** หรือ # หัวข้อ) หรือ HTML
5. ห้ามแต่งตัวเลขราคา/ขนาดใหม่ ใช้ตามข้อมูลจริงเท่านั้น
6. ไม่ต้องใส่เบอร์โทร/Line/WeChat (ระบบจะแนบท้ายให้เอง)
7. ปิดท้ายด้วยแฮชแท็ก 4-6 คำที่เกี่ยวข้อง ส่งกลับมาเฉพาะข้อความแคปชันพร้อมโพสต์เท่านั้น`;

    const aiRes = await generateText(prompt);
    const caption = aiRes.text
      .trim()
      .replace(/^```(?:\w+)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\r\n/g, "\n")
      // Keep lines tight inside each section while preserving 1 clean blank line between sections
      .replace(/\n{2,}(?=(?:💰|📏|📩))/g, "\n")
      .replace(/(^[✅✨][^\n]*)\n{2,}(?=[✅✨])/gm, "$1\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const FIRST_COMMENT_TEMPLATES = [
      (url: string) => `🔗 ดูรูปภาพ HD และรายละเอียดเพิ่มเติมครบทุกมุมได้ที่นี่ 👇\n${url}`,
      (url: string) => `📸 ชมภาพห้องจริง + ข้อมูลครบถ้วนเพิ่มเติมที่ลิงก์นี้ได้เลย ✨\n${url}`,
      (url: string) => `🏡 รายละเอียดทรัพย์ รูปภาพทั้งหมด และพิกัดโครงการ:\n${url}`,
      (url: string) => `✨ กดดูรูปเพิ่มเติมและสเปกห้องเต็มๆ ได้ที่หน้าเว็บ:\n${url}`,
      (url: string) => `📌 รวมภาพ HD + รายละเอียดสัญญาและสิ่งอำนวยความสะดวกครบที่นี่:\n${url}`,
      (url: string) => `🔍 ดูรายละเอียดเพิ่มเติมและภาพจริงทุกมุมได้ที่นี่เลย 👇\n${url}`,
    ];
    const pickedTpl =
      FIRST_COMMENT_TEMPLATES[Math.floor(Math.random() * FIRST_COMMENT_TEMPLATES.length)]!;
    const firstComment = trackingUrl ? pickedTpl(trackingUrl) : "";

    return NextResponse.json({ ok: true, caption, firstComment }, { headers: CORS_HEADERS });
  } catch (err) {
    console.error("[SpinCaption] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Spin caption failed" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
