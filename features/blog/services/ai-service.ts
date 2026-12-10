"use server";

import { GoogleGenerativeAI } from "@google/generative-ai";
import { getAiModelConfig } from "@/features/ai-settings/actions";
import { generateText, getModel, generateImagenImage } from "@/lib/ai/gemini";
import { logAiUsage } from "@/features/ai-monitor/actions";
import { uploadBlogImage } from "./storage-service";
import { z } from "zod";

/**
 * 🛠️ UTILITY: Slugify text for SEO-friendly URLs
 */
function slugify(text: string) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-") 
    .replace(/[^\wก-๙-]+/g, "") 
    .replace(/--+/g, "-"); 
}

import { BlogAiResult, RelatedLink } from "../types";
import {
  resolveRelevantInternalLinks,
  resolveRelevantInternalLinksAndInsights,
} from "./internal-link-resolver";

/**
 * 🛡️ SCHEMA: Validate AI Response Structure
 */
const aiBlogResponseSchema = z.object({
  title: z.string(),
  title_en: z.string().optional(),
  title_cn: z.string().optional(),
  title_ru: z.string().optional(),
  slug: z.string(),
  excerpt: z.string(),
  excerpt_en: z.string().optional(),
  excerpt_cn: z.string().optional(),
  excerpt_ru: z.string().optional(),
  content: z.string(),
  content_en: z.string().optional(),
  content_cn: z.string().optional(),
  content_ru: z.string().optional(),
  cover_image_prompt: z.string().optional(),
  category: z.string().optional(),
  tags: z.string().optional(),
  seo_score: z.number().optional(),
  seo_feedback: z.string().optional(),
  social_snippets: z.object({
    facebook: z.string(),
    instagram: z.string(),
    line: z.string(),
  }).optional(),
  faqs: z.array(z.object({
    question: z.string(),
    answer: z.string(),
  })).optional(),
  structured_data: z.union([
    z.string(),
    z.record(z.any()),
    z.array(z.record(z.any()))
  ]).optional(), // 👈 Schema.org JSON-LD (Strict String/Object/Array structure)
});

/**
 * 🛠️ UTILITY: Robust JSON Extraction
 */
function extractJson(text: string) {
  const clean = text.trim();

  // Attempt 1: Direct parse
  try {
    if (clean.startsWith('{') && clean.endsWith('}')) {
      return JSON.parse(clean);
    }
  } catch (e) {}

  // Attempt 2: Markdown block removal (case-insensitive and support missing language tag)
  const markdownMatch = clean.match(/```(?:json)?\s?([\s\S]*?)\s?```/i);
  if (markdownMatch && markdownMatch[1]) {
    try {
      return JSON.parse(markdownMatch[1].trim());
    } catch (e) {}
  }

  // Attempt 3: Parse by matching brace counts (highly robust against trailing garbage/extra brackets)
  const matchingJson = extractMatchingJsonObject(clean);
  if (matchingJson) {
    try {
      return JSON.parse(matchingJson);
    } catch (e) {}
  }

  // Attempt 4: Deep search
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    let candidate = clean.substring(start, end + 1);
    try {
      return JSON.parse(candidate);
    } catch (e) {
      // Try to fix common truncation by adding closing braces if they seem missing
      try {
        return JSON.parse(candidate + '}');
      } catch (e2) {}
      try {
        return JSON.parse(candidate + ']}');
      } catch (e3) {}
      try {
        return JSON.parse(candidate + ']}');
      } catch (e4) {}
    }
  }

  console.error("Failed to parse JSON. Raw AI Response content:", text);
  throw new Error(`Could not extract valid JSON from AI response (Response starts with: ${clean.substring(0, 100)}...)`);
}

/**
 * Extracts the first substring that forms a balanced JSON object by counting braces
 */
function extractMatchingJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let braceCount = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const char = text[i];

    if (escape) {
      escape = false;
      continue;
    }

    if (char === '\\') {
      escape = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (!inString) {
      if (char === '{') {
        braceCount++;
      } else if (char === '}') {
        braceCount--;
        if (braceCount === 0) {
          return text.substring(start, i + 1);
        }
      }
    }
  }

  return null;
}

/**
 * Generates a full blog post using AI.
 */
export async function generateBlogPost(
  keyword: string,
  targetAudience: string,
  tone: string,
  length: string = "Medium",
  relatedLinks: RelatedLink[] = [],
  imageStyle: string = "Realistic",
  userId?: string,
) {
  const aiConfig = await getAiModelConfig();
  const modelName = aiConfig.blog_generator_model;

  // 📂 Fetch real categories from the database so AI maps to them directly
  let categoriesList: string[] = [];
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabaseAdmin = createAdminClient();
    const { data: dbCategories } = await supabaseAdmin
      .from("cms_content_v3")
      .select("title")
      .eq("content_type", "CATEGORY");
    
    if (dbCategories) {
      categoriesList = dbCategories
        .map((c: any) => ((c.title || {}) as Record<string, any>).th)
        .filter(Boolean);
    }
  } catch (err) {
    console.error("Failed to fetch real categories for AI generator:", err);
  }

  const categoriesInstruction = categoriesList.length > 0
    ? `${categoriesList.map(c => `"${c}"`).join(", ")}`
    : `"คู่มือซื้อขายบ้าน", "คู่มือเช่าอสังหาฯ", "การลงทุนอสังหาฯ", "เทรนด์และสถิติตลาด", "รีวิวทำเลและโครงการ", "สินเชื่อและการเงิน", "กฎหมายและภาษี", "ออฟฟิศและเชิงพาณิชย์", "ไลฟ์สไตล์และการแต่งบ้าน"`;

  let lengthInstruction = "";
  let minWords = "";
  let sectionCount = "";
  let tableCount = "";
  let faqCount = "";

  switch (length) {
    case "Short":
      lengthInstruction = "เขียนแบบกระชับแต่ครบประเด็น (Focused SEO Guide) อ่านจบได้ข้อมูลครบพร้อมตัดสินใจ";
      minWords = "ประมาณ 1,000 - 1,300";
      sectionCount = "4-5 หัวข้อหลัก (H2)";
      tableCount = "อย่างน้อย 1 ตารางเปรียบเทียบข้อมูล";
      faqCount = "4 ข้อ";
      break;
    case "Long":
      lengthInstruction = "เขียนแบบเจาะลึกพิเศษระดับ SEO Rank S Pillar Guide (Comprehensive Authority Guide 2,200+ คำ) ครบทุกมิติเหมือนคู่มือมืออาชีพ พร้อมตัวเลข ตารางเปรียบเทียบ ข้อดี-ข้อเสีย เช็กลิสต์ และขั้นตอนปฏิบัติจริง";
      minWords = "อย่างน้อย 2,200 - 2,800";
      sectionCount = "7-9 หัวข้อหลัก (H2) โดยแต่ละหัวข้อต้องมีเนื้อหาเข้มข้นอย่างน้อย 2-3 ย่อหน้า (ห้ามเขียนสั้นแค่ 2-3 บรรทัด)";
      tableCount = "อย่างน้อย 2-3 ตารางเปรียบเทียบ (เช่น ตารางเทียบช่วงราคา/ทำเล, ตารางเทียบการเดินทาง/สเปก, ตารางเทียบความคุ้มค่า)";
      faqCount = "6 ข้อ";
      break;
    case "Medium":
    default:
      lengthInstruction = "เขียนแบบเจาะลึกมาตรฐาน SEO Rank S (In-depth Editorial Guide) สมดุลระหว่างข้อมูลเชิงลึก ตารางเปรียบเทียบ และคำแนะนำปฏิบัติจริง";
      minWords = "ประมาณ 1,600 - 2,000";
      sectionCount = "6-7 หัวข้อหลัก (H2) โดยแต่ละหัวข้อมีอย่างน้อย 2 ย่อหน้าพร้อมรายละเอียดจับต้องได้";
      tableCount = "อย่างน้อย 2 ตารางเพื่อเปรียบเทียบข้อมูล/ราคา/ทำเล";
      faqCount = "5 ข้อ";
      break;
  }

  // 🔗 Smart Internal Link & Real-time Inventory Insights Resolver
  let resolvedLinks = relatedLinks && relatedLinks.length > 0 ? relatedLinks : [];
  let liveMarketInsightsPrompt = "";
  if (resolvedLinks.length === 0) {
    try {
      const resolution = await resolveRelevantInternalLinksAndInsights(keyword);
      resolvedLinks = resolution.links;
      if (resolution.marketInsightsText) {
        liveMarketInsightsPrompt = `
    -------------------------------------------------------------
    📊 ข้อมูลจริงจากฐานข้อมูลระบบ (LIVE DATABASE SNAPSHOT):
    ${resolution.marketInsightsText}
    คำสั่งเด็ดขาด: ให้นำตัวเลขและสถิติจริงข้างต้นไปใช้อ้างอิงในเนื้อหาและตารางเปรียบเทียบราคา ห้ามแต่งตัวเลขลอยๆ!
    -------------------------------------------------------------`;
      }
    } catch (err) {
      console.warn("Failed to automatically resolve internal links & insights:", err);
    }
  }

  const internalLinksPrompt = resolvedLinks.length > 0
    ? `คุณต้องแทรก Internal Link ลงในเนื้อหาบทความเป็นธรรมชาติ (Contextual Hyperlinks แทรกในประโยคที่เกี่ยวข้อง) อย่างน้อย 2-3 จุด โดยใช้ Anchor Text ที่เป็นภาษาพูดธรรมชาติที่เข้ากับบริบท (ห้ามใช้คำว่า "คลิกที่นี่" หรือ "อ่านต่อ")\n       กฎเหล็ก: ใช้เฉพาะ URL จริงในระบบด้านล่างนี้เท่านั้น (ห้ามสร้างหรือมโน URL ปลอมขึ้นมาเองเด็ดขาด):\n` +
      resolvedLinks.map(l => `       * <a href="${l.url}">${l.title}</a> (Path: ${l.url})`).join("\n")
    : "ไม่มีลิงก์ภายในเฉพาะเจาะจง ให้เน้นเนื้อหาที่มีคุณภาพสูง";

  const prompt = `
    คุณเป็น "Global SEO Content Master" และ "Real Estate Analyst" 
    เขียนบทความคุณภาพสูง (Diamond Grade Content) เรื่อง: "${keyword}"
    ภาษา: ไทย (และเนื้อหาสรุปใน EN, CN, RU)
    กลุ่มเป้าหมาย: ${targetAudience}
    โทน: ${tone}
    ความยาวขั้นต่ำ: ${minWords} คำ
    [ignoring loop detection]
    ${liveMarketInsightsPrompt}

    โครงสร้างเนื้อหา (Mandatory Editorial Structure):
    1. Key Takeaways (สรุปก่อนอ่าน): ขึ้นต้นบทความด้วย <blockquote class="blog-tldr"><ul><li><strong>ประเด็นสำคัญ 1:</strong> ...</li><li><strong>ประเด็นสำคัญ 2:</strong> ...</li><li><strong>ประเด็นสำคัญ 3:</strong> ...</li><li><strong>ประเด็นสำคัญ 4:</strong> ...</li></ul></blockquote> เพื่อสรุป 3-4 ข้อสำคัญให้ผู้อ่านสแกนเข้าใจได้ใน 15 วินาที
    2. Introduction: เปิดเรื่องให้น่าสนใจ ชี้ Pain Point ของผู้ซื้อ/ผู้เช่าให้ตรงจุด พร้อม Focus Keyword ใน 100 คำแรก
    3. Detailed Content: แบ่งเป็น ${sectionCount} (ใช้ <h2>, <h3>, <h4> เท่านั้น — ห้ามใช้ <h1> ในเนื้อหา)
       - เนื้อหาต้องมี First-hand Real Estate Insights: อิงพฤติกรรมจริงของผู้ซื้อ/ผู้เช่าในไทย ไม่ใช่น้ำเยอะหรือแปลจากวิกิพีเดีย
       - ใส่สถิติ ตัวเลขประมาณการราคาเช่า/ซื้อต่อ ตร.ม. หรือผลตอบแทน Rental Yield ประกอบให้น่าเชื่อถือและจับต้องได้จริง
       - RICH EDITORIAL CALLOUTS (ต้องแทรกอย่างน้อย 2 กล่องในบทความ):
         * กล่องเคล็ดลับ/ข้อมูลวงใน: <blockquote class="blog-callout-tip"><strong>💡 เคล็ดลับจากผู้เชี่ยวชาญ:</strong> ...</blockquote>
         * กล่องข้อควรระวังก่อนตัดสินใจ/ก่อนโอนจอง: <blockquote class="blog-callout-warning"><strong>⚠️ ข้อควรระวัง:</strong> ...</blockquote>
         * กล่องสูตรคำนวณ/ตัวอย่างงบประมาณ (ถ้าเกี่ยวข้อง): <blockquote class="blog-callout-formula"><strong>🧮 ตัวอย่างการคำนวณ:</strong> ...</blockquote>
       - MANDATORY INSIDER SECTION (ต้องมีหัวข้อย่อยนี้เสมอ):
         "ข้อมูลวงในจากนายหน้าภาคสนาม (Field Agent Insider Tips)"
         เจาะลึกข้อเท็จจริงที่คนอยู่จริงต้องรู้และกูเกิลไม่มีบอก:
         * สภาพการจราจรจริงชั่วโมงเร่งด่วน (เช้า 07:30-09:00 / เย็น 17:30-19:30) และทางลัดเลี่ยงรถติด
         * ปัญหาน้ำรอระบาย/น้ำท่วมในซอยช่วงฤดูฝน
         * อัตราส่วนที่จอดรถ และค่าที่จอดรถคันที่สอง
         * ความเข้มงวดของนิติบุคคล และบรรยากาศกลางวัน vs กลางคืน
         * Checklist 3-4 ข้อที่ต้องตรวจให้ดีก่อนทำสัญญา
    4. Interactive Elements & Context-Accurate Thai Visuals (สำคัญมาก — ภาพต้องตรงระดับทำเลจริง!):
       - ตาราง HTML (<table> พร้อม <thead> และ <tbody> ชัดเจน) ${tableCount}
       - ใส่ [Infographic Ideas: ...] แทรกในหัวข้อที่สำคัญที่สุด **ไม่เกิน 2 จุดเท่านั้น** โดยบรรยายเป็น **ฉากภาพถ่ายสารคดีอสังหาฯ ไทยสมจริงภาษาอังกฤษล้วน** ที่ **ตรงกับระดับทำเลและประเภททรัพย์ของบทความเป๊ะๆ**:
         * ถ้าเป็นทำเล CBD / New CBD / ไฮเอนด์ (เช่น พระราม 9, ทองหล่อ, เอกมัย, พร้อมพงษ์, อโศก, สาทร, สีลม, เพลินจิต, สุขุมวิท, ราชเทวี, รัชดา, คอนโดหรู, ออฟฟิศเกรด A): ต้องบรรยายเป็น **ตึกระฟ้ากระจกสมัยใหม่, ถนนใหญ่ย่าน CBD สะอาดหรู, คอนโด High-Rise ดีไซน์โมเดิร์น, คาเฟ่/ไลฟ์สไตล์ระดับไฮเอนด์, Skywalk/BTS/MRT ยุคใหม่, ห้องคอนโดหรูวิวเมืองกระจกบานใหญ่** — **ห้ามบรรยายเป็นซอยตึกแถวเก่า ร้านรถเข็น หรือสายไฟรกรุงรังเด็ดขาด!**
         * ถ้าเป็นบ้านเดี่ยว/ทาวน์โฮม/พูลวิลล่า (เช่น กรุงเทพกรีฑา, บางนา, พัฒนาการ, ราชพฤกษ์): บรรยายเป็นหมู่บ้านจัดสรรสมัยใหม่ สวนร่มรื่น ถนนในโครงการกว้างสะอาด บ้านสไตล์โมเดิร์น ครอบครัวไทย
         * ถ้าเป็นหอพัก/ห้องเช่าประหยัด: บรรยายเป็นตึกอพาร์ตเมนต์สมัยใหม่สะอาดตาใกล้สถานีรถไฟฟ้า
         * ตัวอย่างสำหรับย่าน CBD/Luxury: [Infographic Ideas: Bright daylight architectural editorial photograph of Bangkok Rama 9 and Thonglor upscale district with sleek modern glass skyscrapers, luxury high-rise condominiums, clean tree-lined boulevard, upscale contemporary cafes, and clear blue sky]
         * **ห้ามมีคำว่า chart, diagram, text, table, checklist, infographic, sign หรือตัวหนังสือ/ตัวเลขในคำอธิบายภาพเด็ดขาด**
    5. Link Strategy (Mandatory SEO Rule):
       - EXTERNAL: หากมีการอ้างอิงข้อมูลสถิติหรือหน่วยงาน ให้ระบุชื่อหน่วยงานชัดเจน (เช่น ธนาคารแห่งประเทศไทย https://www.bot.or.th, ศูนย์ข้อมูลอสังหาริมทรัพย์ https://www.reic.or.th, สภาพัฒน์ https://www.nesdc.go.th) โดยใช้ Root URL ที่มีอยู่จริงเท่านั้น (ห้ามสร้างหรือกุ Deep URL หรือ Path ย่อยปลอมขึ้นมาเด็ดขาด เพื่อป้องกัน 404 Outbound Link เสียคะแนน SEO)
       - INTERNAL: ${internalLinksPrompt}
    6. FAQ Data (สำคัญมาก): สร้างคำถามพบบ่อย ${faqCount} ข้อลงในฟิลด์ JSON "faqs" (ระบบหน้าเว็บจะนำ "faqs" ไปเรนเดอร์เป็น FAQ Accordion + JSON-LD อัตโนมัติ จึงไม่ต้องเขียนหัวข้อ FAQ ซ้ำใน HTML content)
    7. Conclusion: สรุปจบพร้อมสรุปใจความสำคัญในรูปแบบ Checklist หรือ Bullet points ที่ผู้อ่านนำไปใช้ตัดสินใจได้ทันที
    8. High-Conversion CTA: ออกแบบปุ่ม 2 สไตล์ (เช่น "ปรึกษาผู้เชี่ยวชาญ", "นัดชมโครงการ")
       - ครอบด้วย <div class="flex flex-wrap gap-3 mt-8 mb-4">
       - ปุ่มหลัก: 'contact-agent-trigger inline-flex items-center justify-center px-6 py-3 text-sm font-bold text-white transition-all duration-200 bg-blue-600 rounded-full hover:bg-blue-700 shadow-md'
       - ปุ่มรอง: 'contact-agent-trigger cta-secondary inline-flex items-center justify-center px-6 py-3 text-sm font-bold text-blue-700 transition-all duration-200 bg-blue-50 border border-blue-200 rounded-full hover:bg-blue-100'

    9. SEO & STRUCTURED DATA:
       - สร้าง JSON-LD Structured Data (Schema.org) สำหรับบทความ (Article) และ FAQPage

    RESPONSE FORMAT (JSON ONLY):
    {
      "title": "...",
      "title_en": "...",
      "title_cn": "...",
      "title_ru": "...",
      "slug": "url-friendly-english-slug",
      "excerpt": "150-160 chars summary for SEO",
      "excerpt_en": "...",
      "excerpt_cn": "...",
      "excerpt_ru": "...",
      "content": "Full HTML Content (TH) including Table, FAQ, Infographic Ideas, and CTAs",
      "cover_image_prompt": "English-only bright daylight editorial architectural photograph that ACCURATELY matches the neighborhood tier and property type of the topic (for Prime CBD/New CBD like Rama 9, Thonglor, Asoke, Sathorn, Sukhumvit: sleek modern glass skyscrapers, luxury high-rise condominiums, clean upscale tree-lined avenue, NO old shophouses or messy street stalls; for houses/villas: modern Thai gated residential community with manicured gardens), clear blue sky, crisp natural daylight, shot on 35mm architectural/editorial lens, strictly no text, no signs, no billboards, no numbers",
      "category": "เลือกจากรายการนี้เท่านั้น: ${categoriesInstruction}",
      "tags": "tag1, tag2, tag3",
      "seo_score": 95,
      "faqs": [
        { "question": "...", "answer": "..." }
      ],
      "structured_data": [
        { 
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          "headline": "...",
          "description": "...",
          "mainEntityOfPage": { "@type": "WebPage", "@id": "..." }
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          "mainEntity": [
            { "@type": "Question", "name": "...", "acceptedAnswer": { "@type": "Answer", "text": "..." } }
          ]
        }
      ]
    }
  `;

  const systemInstruction = `You are a world-class SEO content strategist. 
    You write in professional Thai and English. 
    Return ONLY a single valid JSON object. 
    CRITICAL: Ensure the JSON is complete and not truncated. 
    If the content is long, prioritize completing the JSON structure.
    Ensure all HTML generated is clean and follows Tailwind CSS guidelines.
    CRITICAL: Structured data MUST include "image", "author", and "publisher" for BlogPosting.
    If generating "Organization" or "LocalBusiness", MUST include "address" (streetAddress, postalCode) and "priceRange" (e.g., "$$") to pass Google Rich Results with zero warnings.
    [ignoring loop detection]`;

  try {
    console.log(`[AI-BLOG] Starting generation for: ${keyword} using model: ${modelName}`);

    const response = await generateText(prompt, modelName, 0, {
      systemInstruction,
      //@ts-ignore
      responseMimeType: "application/json",
      // 🛡️ SECURITY: Increased limit to prevent truncation on SEO Rank S "Long" articles (2,200+ words)
      maxOutputTokens: 12288,
      temperature: 0.7,
    });
    
    if (!response) throw new Error("AI returned an empty response");
    
    const rawText = response.text;
    const cleanJson = extractJson(rawText);
    const validatedData = aiBlogResponseSchema.parse(cleanJson);
    const finalSlug = slugify(validatedData.slug || validatedData.title_en || validatedData.title);

    const finalBlogData: BlogAiResult = {
      ...validatedData,
      slug: finalSlug,
    };

    if (imageStyle) {
      const coverBasePrompt =
        finalBlogData.cover_image_prompt ||
        finalBlogData.title_en ||
        `Modern Bangkok real estate architecture and upscale urban lifestyle related to ${keyword}`;
      const imagePrompt = await sanitizeVisualImagePrompt(coverBasePrompt, imageStyle, keyword);
      const imageUrl = await generateAndUploadAiImage(imagePrompt);
      if (imageUrl) {
        finalBlogData.cover_image = imageUrl;
      }

      // 🎨 Embed AI-Generated images inside the rich text content where [Infographic Ideas: ...] is suggested
      if (finalBlogData.content) {
        finalBlogData.content = await replaceInfographicPlaceholders(finalBlogData.content, imageStyle, keyword);
      }
      if (finalBlogData.content_en) {
        finalBlogData.content_en = await replaceInfographicPlaceholders(finalBlogData.content_en, imageStyle, keyword);
      }
      if (finalBlogData.content_cn) {
        finalBlogData.content_cn = await replaceInfographicPlaceholders(finalBlogData.content_cn, imageStyle, keyword);
      }
      if (finalBlogData.content_ru) {
        finalBlogData.content_ru = await replaceInfographicPlaceholders(finalBlogData.content_ru, imageStyle, keyword);
      }
    }

    // Skip server-side HTML sanitization (fully handled client-side on render via DOMPurify to avoid jsdom/ESM dependency errors)

    await logAiUsage({
      model: modelName,
      feature: "blog_generator",
      status: "success",
      promptTokens: response.usage?.promptTokens,
      completionTokens: response.usage?.completionTokens,
      userId, // 👈 ส่งต่อ ID ของผู้ใช้
    });

    return finalBlogData;
  } catch (error: any) {
    console.error("AI Blog Generation Error:", error);
    let status: "error" | "validation_error" = "error";
    let errorMessage = error.message;

    if (error instanceof z.ZodError) {
      status = "validation_error";
      errorMessage = `AI Response failed schema validation: ${error.errors.map(e => e.path.join('.') + ': ' + e.message).join(', ')}`;
    }

    await logAiUsage({
      model: modelName || "unknown",
      feature: "blog_generator",
      status,
      errorMessage,
    });
    throw error;
  }
}

/**
 * Refines blog content (grammar, professional tone, etc.)
 */
export async function refineBlogContent(
  content: string,
  instruction: string,
  type: string,
) {
  const aiConfig = await getAiModelConfig();
  const modelName = aiConfig.blog_generator_model;
  const model = getModel(modelName);

  if (!model) throw new Error("AI Model not configured");

  let systemPrompt = "You are a professional content editor. ";
  switch (type) {
    case "grammar":
      systemPrompt += "Fix grammar, spelling errors, and improve sentence structure. Return ONLY the corrected HTML.";
      break;
    case "professional":
      systemPrompt += "Rewrite to sound more professional and authoritative. Return ONLY the refined HTML.";
      break;
    case "expand":
      systemPrompt += "Expand on the ideas with more details and examples. Return ONLY the expanded HTML.";
      break;
    case "summarize":
      systemPrompt += "Summarize concisely while retaining key points. Return ONLY the summary as HTML.";
      break;
    case "custom":
      systemPrompt += `Follow this instruction: "${instruction}". Return ONLY the result as HTML.`;
      break;
    default:
      systemPrompt += "Improve the content quality. Return ONLY the refined HTML.";
  }

  try {
    const result = await model.generateContent({
      contents: [{ role: "user", parts: [{ text: `Original Content (HTML):\n${content}\n\nTask: ${systemPrompt}\n\nIMPORTANT: Return ONLY the HTML content.` }] }],
    });

    let refinedContent = result.response.text();
    refinedContent = refinedContent.replace(/```html|```/g, "").trim();

    await logAiUsage({
      model: modelName,
      feature: "content_refiner",
      status: "success",
      promptTokens: result.response.usageMetadata?.promptTokenCount,
      completionTokens: result.response.usageMetadata?.candidatesTokenCount,
    });
    return refinedContent;
  } catch (error: any) {
    console.error("Refine Content Error:", error);
    await logAiUsage({
      model: modelName || "unknown",
      feature: "content_refiner",
      status: "error",
      errorMessage: error.message,
    });
    throw error;
  }
}

/**
 * Helper to parse content and automatically replace [Infographic Ideas: ...] with actual AI-generated images
 */
async function replaceInfographicPlaceholders(
  content: string,
  imageStyle: string,
  contextKeyword?: string,
): Promise<string> {
  if (!content || !imageStyle) return content;

  // Match [Infographic Ideas: ...] or [Infographic Idea: ...]
  const placeholderRegex = /\[Infographic\s+Ideas?:\s*([^\]]+)\]/gi;
  let match;
  const placeholders: { raw: string; prompt: string }[] = [];

  while ((match = placeholderRegex.exec(content)) !== null) {
    placeholders.push({
      raw: match[0],
      prompt: match[1].trim(),
    });
  }

  if (placeholders.length === 0) return content;

  const MAX_INLINE_AI_IMAGES = 2;
  const toGenerate = placeholders.slice(0, MAX_INLINE_AI_IMAGES);
  const toStrip = placeholders.slice(MAX_INLINE_AI_IMAGES);

  console.log(`[AI-BLOG-IMAGE] Found ${placeholders.length} infographic suggestions; generating up to ${MAX_INLINE_AI_IMAGES} to optimize image API cost.`);
  let updatedContent = content;

  for (const extra of toStrip) {
    updatedContent = updatedContent.replace(extra.raw, "");
  }

  for (const item of toGenerate) {
    try {
      const detailedPrompt = await sanitizeVisualImagePrompt(item.prompt, imageStyle, contextKeyword);
      console.log(`[AI-BLOG-IMAGE] Generating inline image for: "${detailedPrompt}"`);
      const imageUrl = await generateAndUploadAiImage(detailedPrompt);
      
      if (imageUrl) {
        const safeAlt = item.prompt.replace(/"/g, "&quot;");
        const imgHtml = `<figure class="my-6 overflow-hidden rounded-2xl border border-slate-100 bg-slate-50 shadow-xs">
  <img src="${imageUrl}" alt="${safeAlt}" loading="lazy" decoding="async" class="w-full aspect-[16/10] object-cover" />
</figure>`;
        updatedContent = updatedContent.replace(item.raw, imgHtml);
      } else {
        // Remove placeholder if failed
        updatedContent = updatedContent.replace(item.raw, "");
      }
    } catch (error) {
      console.error(`Failed to generate inline image for prompt "${item.prompt}":`, error);
      updatedContent = updatedContent.replace(item.raw, "");
    }
  }

  return updatedContent;
}

const THAI_TEXT_INDUCING_KEYWORDS = [
  "ตาราง",
  "กราฟ",
  "แผนภูมิ",
  "ข้อความ",
  "ตัวหนังสือ",
  "ตัวอักษร",
  "เช็กลิสต์",
  "ป้าย",
];

const PRIME_CBD_LUXURY_REGEX =
  /พระราม\s*9|rama\s*9|ทองหล่อ|thonglor|เอกมัย|ekkamai|พร้อมพงษ์|phrom\s*phong|อโศก|asoke?|สาทร|sathorn|สีลม|silom|เพลินจิต|ploenchit|หลังสวน|langsuan|วิทยุ|wireless|สุขุมวิท|sukhumvit|ราชเทวี|ratchathewi|พญาไท|phaya\s*thai|รัชดา|ratchada|new\s*cbd|cbd|luxury|ลักชัวรี|หรู|penthouse|เพนท์เฮาส์|ไฮเอนด์|high-end|grade\s*a/i;

/**
 * Sanitizes an image prompt so it describes a pure architectural/lifestyle photograph
 * matched to the exact neighborhood tier (Prime CBD/Luxury vs Suburban vs Everyday)
 * without text-inducing keywords.
 */
export async function sanitizeVisualImagePrompt(
  rawPrompt: string,
  imageStyle: string = "Realistic",
  contextKeyword: string = "",
): Promise<string> {
  const thaiKeywordRegex = new RegExp(`(${THAI_TEXT_INDUCING_KEYWORDS.join("|")})`, "g");
  const isPrimeCbd = PRIME_CBD_LUXURY_REGEX.test(`${rawPrompt} ${contextKeyword}`);

  let cleaned = rawPrompt
    .replace(/\b(infographic|chart|charts|diagram|diagrams|graph|graphs|table|tables|checklist|text|words|letters|typography|label|labels|caption|captions|watermark|logo|logos|signage|banner)\b/gi, "")
    .replace(thaiKeywordRegex, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Guard: Prevent old rustic shophouses/street stalls from leaking into Prime CBD / Luxury districts
  if (isPrimeCbd) {
    cleaned = cleaned
      .replace(/\b(shophouses?|street\s*stalls?|narrow\s*soi|old\s*alley|overhead\s*wires?|cables?)\b/gi, "modern glass high-rise towers and upscale boulevard")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  const subject = cleaned.length >= 8
    ? cleaned
    : isPrimeCbd
    ? "Modern upscale Bangkok CBD skyline with sleek glass skyscrapers, luxury high-rise condominiums, and clean tree-lined avenue"
    : "Authentic Bangkok residential neighborhood with modern Thai homes, condominiums, and green trees under clear daylight";

  const tierAtmosphere = isPrimeCbd
    ? "upscale modern Bangkok metropolitan skyline, sleek contemporary glass towers, clean luxury urban avenue, modern architecture, no old shophouses, no cluttered street stalls, no messy overhead wires"
    : "realistic Thailand residential architecture and clean everyday neighborhood atmosphere";

  const stylePreset =
    imageStyle.toLowerCase() === "realistic"
      ? `authentic Thai editorial architectural photography, bright natural morning daylight, clear blue sky, true-to-life colors, candid 35mm lens, ${tierAtmosphere}`
      : `${imageStyle} style, ${tierAtmosphere}, bright natural daylight, crisp focus, true-to-life colors`;

  return `${subject}, ${stylePreset}, ultra sharp, natural depth of field, no CGI look, strictly no text, no words, no numbers, no shop signs, no street signs, no watermarks`;
}

/**
 * Helper to generate image via Google Gemini Image (or Pollinations fallback) and upload to Supabase.
 */
export async function generateAndUploadAiImage(
  prompt: string,
  width: number = 1280,
  height: number = 720,
): Promise<string | null> {
  const cleanPrompt = `${prompt}, clean photograph without any text, no writing, no typography, no lettering, no words, no numbers, no captions, no labels, no watermarks`;
  const maxRetries = 3;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      console.log(`[AI-BLOG-IMAGE] Generating image with Google Imagen, attempt ${attempt + 1}... Prompt: "${cleanPrompt}"`);
      const buffer = await generateImagenImage(cleanPrompt);
      
      let imageBuffer: Buffer;
      let mimeType = "image/jpeg";
      
      if (buffer) {
        imageBuffer = buffer;
      } else {
        console.warn(`[AI-BLOG-IMAGE] Google Imagen failed, falling back to Pollinations AI...`);
        const encodedPrompt = encodeURIComponent(cleanPrompt);
        const seed = Math.floor(Math.random() * 1000000);
        const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&nologo=true&seed=${seed}`;

        const response = await fetch(url);
        if (!response.ok) throw new Error(`Pollinations API failed: ${response.status}`);

        imageBuffer = Buffer.from(await response.arrayBuffer());
        mimeType = "image/png";
      }

      const randomId = Math.random().toString(36).substring(2, 10);
      const extension = mimeType === "image/jpeg" ? "jpg" : "png";
      const fileName = `ai-generated-${randomId}.${extension}`;

      const uploadResult = await uploadBlogImage(imageBuffer, fileName, mimeType, true);
      return uploadResult.success ? uploadResult.data!.publicUrl : null;
    } catch (error) {
      console.error(`Image generation attempt ${attempt + 1} failed:`, error);
      if (attempt < maxRetries - 1) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return null;
}
