"use server";

import { requireAuthContext, assertStaff } from "@/lib/authz";
import { broadcastLineMessage } from "@/lib/line";
import { buildSocialPostFlex, LOCATION_MAP, BotLang } from "@/lib/line-flex-builders";
import { revalidatePath } from "next/cache";
import { SocialProperty, getPropertySocialContent, renderPropertySocialTemplate } from "./social";
import { translateTextAction } from "@/lib/ai/translation-actions";
import { getProvinceName } from "@/lib/utils/provinces";

/**
 * แชร์ข้อมูลทรัพย์ไปยัง Line (Broadcast ไปยังทุกคน)
 */
export async function postPropertyToLineAction(
  propertyId: string,
  customMessage?: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
  customCoverUrl?: string,
  targetListingType?: "ALL" | "SALE" | "RENT",
) {
  try {
    const { supabase, role } = await requireAuthContext();
    assertStaff(role);

    // 1. ดึงข้อมูลทรัพย์ พร้อมรูปภาพ
    const { data: property, error: propError } = await supabase
      .from("properties")
      .select(`
        *,
        property_images (
          image_url,
          is_cover,
          sort_order
        )
      `)
      .eq("id", propertyId)
      .single();

    if (propError || !property) {
      return { success: false, message: "ไม่พบข้อมูลทรัพย์" };
    }

    // 2. Preparing localized location if needed (AI Fallback)
    const p = property as unknown as SocialProperty;
    if (lang !== "th") {
      const provinceTr = p.province ? getProvinceName(p.province, lang) : "";
      
      const hasDistrictTr = p.district && (p[`district_${lang}`] || (LOCATION_MAP as any)[p.district]);
      const hasProvinceTr = p.province && (p[`province_${lang}`] || (provinceTr && provinceTr !== p.province));

      if (!hasDistrictTr || !hasProvinceTr) {
        try {
          const districtToTranslate = !hasDistrictTr ? p.district : "";
          const provinceToTranslate = !hasProvinceTr && !provinceTr ? p.province : "";
          
          const toTranslate = [districtToTranslate, provinceToTranslate].filter(Boolean).join(", ");
          if (toTranslate) {
            const tr = await translateTextAction(toTranslate);
            if (lang === "en") {
              if (districtToTranslate) p.district_en = tr.en;
            } else if (lang === "cn") {
              if (districtToTranslate) p.district_cn = tr.cn;
            } else if (lang === "ru") {
              if (districtToTranslate) p.district_ru = tr.ru;
            }
          }
        } catch (e) {
          console.error("AI Location Translation failed:", e);
        }
      }
    }

    // 3. เตรียมรูปภาพและเนื้อหา (ใช้ Line Template เฉพาะ)
    const contentData = await getPropertySocialContent(propertyId, lang, "LINE", targetListingType);
    let images = (contentData.images || []).filter(
      (u: string) => typeof u === "string" && !u.includes("social-covers/")
    );

    if (customCoverUrl && customCoverUrl.trim()) {
      const cleanUrl = customCoverUrl.trim();
      images = [cleanUrl, ...images.filter((u) => u !== cleanUrl)];
    }

    // หากมีการแก้ไขข้อความ (customMessage) ให้ลอง Render Tags ใหม่
    const finalContent = customMessage 
      ? await renderPropertySocialTemplate(customMessage, p, lang, targetListingType)
      : contentData.content;

    // 3. สร้าง Flex Message (แนบชื่อโครงการ EN/TH จากตาราง projects เพื่อแสดง EN เด่น + TH รอง)
    let projectNames: {
      project_name?: string | null;
      project_name_en?: string | null;
      project_name_cn?: string | null;
      project_name_ru?: string | null;
    } = {};
    if ((property as any).project_id) {
      const { data: proj } = await supabase
        .from("projects")
        .select("name")
        .eq("id", (property as any).project_id)
        .maybeSingle();
      const nameObj = (proj?.name as Record<string, string> | null) || null;
      if (nameObj) {
        projectNames = {
          project_name: nameObj.th || null,
          project_name_en: nameObj.en || null,
          project_name_cn: nameObj.cn || null,
          project_name_ru: nameObj.ru || null,
        };
      }
    }

    const flexMessage = buildSocialPostFlex(
      { ...(property as any), ...projectNames },
      images,
      finalContent,
      lang as BotLang
    );

    // 4. ส่ง Broadcast ไปยังทุกคน
    const broadcastRes = await broadcastLineMessage(flexMessage as any);

    if (!broadcastRes.success) {
      return { 
        success: false, 
        message: `Line Error: ${broadcastRes.message || "ไม่สามารถบรอดแคสต์ได้"}` 
      };
    }

    // 5. บันทึก Timestamp
    await supabase
      .from("properties_core")
      .update({ posted_to_line_at: new Date().toISOString() })
      .eq("id", propertyId);

    revalidatePath("/protected/properties");

    return { success: true, message: "บรอดแคสต์ลง Line เรียบร้อย" };
  } catch (err) {
    console.error("postPropertyToLineAction → error:", err);
    return { success: false, message: "เกิดข้อผิดพลาดในการแชร์ลง Line" };
  }
}
