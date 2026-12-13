"use server";

import { createClient, createPublicClient } from "@/lib/supabase/server";
import { type Database, type Json } from "@/lib/database.types.generated";
import { requireAuthContext, assertStaff } from "@/lib/authz";
import { mapDbError } from "@/lib/db-error";

import { unstable_cache, revalidateTag, revalidatePath } from "next/cache";
import { DEFAULT_TRANSIT_TYPES } from "@/features/properties/labels";

export interface MasterDataTransitType {
  code: string;
  label: {
    th: string;
    en: string;
    cn: string;
    ru: string;
  };
  metadata?: {
    color?: string;
    bg_color?: string;
    [key: string]: string | number | boolean | undefined;
  };
}

/**
 * Fetch all active transit types from ref_master_data (Cached 1 year)
 */
export async function getTransitTypesAction(): Promise<MasterDataTransitType[]> {
  return unstable_cache(
    async () => {
      try {
        const supabase = createPublicClient();
        
        const { data, error } = await supabase
          .from("ref_master_data")
          .select("code, label, metadata")
          .eq("type", "TRANSIT_TYPE")
          .eq("is_active", true)
          .order("sort_order", { ascending: true });

        if (error || !data || data.length === 0) {
          if (error) console.error("Error fetching transit types:", error);
          return DEFAULT_TRANSIT_TYPES;
        }

        type MasterDataRow = Database["public"]["Tables"]["ref_master_data"]["Row"];

        return (data as MasterDataRow[]).map((item: MasterDataRow) => ({
          code: item.code,
          label: (item.label as MasterDataTransitType["label"]) || { 
            th: item.code, 
            en: item.code, 
            cn: item.code, 
            ru: item.code 
          },
          metadata: item.metadata as MasterDataTransitType["metadata"]
        }));
      } catch (err) {
        console.error("Exception in getTransitTypesAction:", err);
        return DEFAULT_TRANSIT_TYPES;
      }
    },
    ["transit-types-master-data-v2"],
    { revalidate: 31536000, tags: ["master-data", "transit-types"] }
  )();
}

export async function upsertMasterDataAction(input: {
  type: string;
  code: string;
  label: MasterDataTransitType["label"];
  metadata?: Record<string, any>;
  sort_order?: number;
  is_active?: boolean;
}) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const { error } = await ctx.supabase
      .from("ref_master_data")
      .upsert({
        type: input.type,
        code: input.code,
        label: input.label as unknown as Json,
        metadata: (input.metadata || {}) as Json,
        sort_order: input.sort_order || 0,
        is_active: input.is_active ?? true,
      });

    if (error) throw error;

    // V3 Audit Logging
    await ctx.supabase.from("activity_timeline_v3").insert({
      activity_type: "MASTER_DATA_UPDATE",
      target_entity: "ref_master_data",
      target_id: `${input.type}:${input.code}`,
      tenant_id: ctx.tenantId || "SYSTEM",
      actor_id: ctx.user.id,
      metadata: { type: input.type, code: input.code } as Json,
      description: `อัปเดต Master Data: ${input.type} [${input.code}]`
    });

    revalidateTag("master-data", "seconds");
    revalidateTag("transit-types", "seconds");
    revalidateTag("transit-stations", "seconds");
    revalidateTag("nearby-places", "seconds");

    revalidatePath("/protected/admin/master-data");
    revalidatePath("/protected/admin/transit-stations");
    revalidatePath("/(public)/areas/[slug]", "layout");
    revalidatePath("/(public)/properties", "layout");

    const { purgeCloudflareCache } = await import("@/lib/cloudflare");
    purgeCloudflareCache(["/", "/properties", "/projects"]).catch((e) =>
      console.error("[Cloudflare] Master data purge failed:", e)
    );

    return { success: true, message: "บันทึกข้อมูล Master Data สำเร็จ ✨" };
  } catch (err: any) {
    console.error("upsertMasterData error:", err);
    return { success: false, message: mapDbError(err) };
  }
}

/**
 * Generic CRUD: Delete master data entry
 */
export async function deleteMasterDataAction(type: string, code: string) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const { error } = await ctx.supabase
      .from("ref_master_data")
      .delete()
      .eq("type", type)
      .eq("code", code);

    if (error) throw error;

    // V3 Audit Logging
    await ctx.supabase.from("activity_timeline_v3").insert({
      activity_type: "MASTER_DATA_DELETE",
      target_entity: "ref_master_data",
      target_id: `${type}:${code}`,
      tenant_id: ctx.tenantId || "SYSTEM",
      actor_id: ctx.user.id,
      description: `ลบ Master Data: ${type} [${code}]`
    });

    revalidateTag("master-data", "seconds");
    revalidateTag("transit-types", "seconds");
    revalidateTag("transit-stations", "seconds");
    revalidateTag("nearby-places", "seconds");

    revalidatePath("/protected/admin/master-data");
    revalidatePath("/protected/admin/transit-stations");
    revalidatePath("/(public)/areas/[slug]", "layout");
    revalidatePath("/(public)/properties", "layout");

    const { purgeCloudflareCache } = await import("@/lib/cloudflare");
    purgeCloudflareCache(["/", "/properties", "/projects"]).catch((e) =>
      console.error("[Cloudflare] Master data purge failed:", e)
    );

    return { success: true, message: "ลบข้อมูล Master Data สำเร็จ 🗑️" };
  } catch (err: any) {
    console.error("deleteMasterData error:", err);
    return { success: false, message: mapDbError(err) };
  }
}

/**
 * Fetch all active nearby place categories from ref_master_data (Cached 1 year)
 */
export async function getNearbyPlaceCategoriesAction(): Promise<MasterDataTransitType[]> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();
      
      const { data, error } = await supabase
        .from("ref_master_data")
        .select("code, label, metadata")
        .eq("type", "NEARBY_PLACE_CATEGORY")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (error) {
        console.error("Error fetching nearby place categories:", error);
        return [];
      }

      type MasterDataRow = Database["public"]["Tables"]["ref_master_data"]["Row"];

      return (data as MasterDataRow[] || []).map((item: MasterDataRow) => ({
        code: item.code,
        label: (item.label as MasterDataTransitType["label"]) || { 
          th: item.code, 
          en: item.code, 
          cn: item.code, 
          ru: item.code 
        },
        metadata: item.metadata as MasterDataTransitType["metadata"]
      }));
    },
    ["nearby-place-categories-master-data"],
    { revalidate: 31536000, tags: ["master-data", "nearby-places"] }
  )();
}

/**
 * Fetch all master data rows (Admin Management)
 */
export async function getAllMasterDataAction(typeFilter?: string) {
  const supabase = await createClient();
  let query = supabase
    .from("ref_master_data")
    .select("type, code, label, is_active, sort_order, metadata")
    .order("sort_order", { ascending: true });
  if (typeFilter) {
    query = query.eq("type", typeFilter);
  }
  const { data, error } = await query;
  if (error) {
    console.error("Error fetching all master data:", error);
    return [];
  }
  return data || [];
}

export interface MasterDataTransitStation {
  code: string;
  label: {
    th: string;
    en: string;
    cn: string;
    ru: string;
  };
  metadata?: {
    transit_type?: string;
    latitude?: number;
    longitude?: number;
    [key: string]: string | number | boolean | undefined;
  };
}


/**
 * Fetch all active transit stations from ref_master_data (Cached cross-request 1 year)
 */
export async function getTransitStationsAction(): Promise<MasterDataTransitStation[]> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();
      
      // Lean JSON path extraction (~62 KB instead of ~940 KB full SEO metadata blob)
      const { data, error } = await supabase
        .from("ref_master_data")
        .select(
          "code, label, slug:metadata->>slug, transit_type:metadata->>transit_type, line_name:metadata->>line_name, line_color:metadata->>line_color, latitude:metadata->>latitude, longitude:metadata->>longitude"
        )
        .eq("type", "TRANSIT_STATION")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (error) {
        console.error("Error fetching transit stations:", error);
        return [];
      }

      return ((data as any[]) || []).map((item) => ({
        code: item.code as string,
        label: (item.label as MasterDataTransitStation["label"]) || { 
          th: item.code, 
          en: item.code, 
        },
        metadata: {
          slug: item.slug ?? undefined,
          transit_type: item.transit_type || "OTHER",
          line_name: item.line_name || "",
          line_color: item.line_color || "#6B7280",
          latitude: item.latitude != null && item.latitude !== "" ? Number(item.latitude) : undefined,
          longitude: item.longitude != null && item.longitude !== "" ? Number(item.longitude) : undefined,
        } as MasterDataTransitStation["metadata"],
      }));
    },
    ["transit-stations-master-data-v2"],
    { revalidate: 31536000, tags: ["master-data", "transit-stations"] }
  )();
}

/**
 * Generate station SEO and description details using Gemini AI
 */
export async function generateAIStationDataAction(stationNameTh: string, stationNameEn: string, transitType: string) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const { generateText } = await import("@/lib/ai/gemini");

    const prompt = `
You are an expert real estate data analyst and copywriter specializing in Thailand transit-oriented development.
Your task is to generate high-quality SEO meta tags and descriptive local content for a transit station named: "${stationNameTh}" (English: "${stationNameEn}") of transit line type: "${transitType}" (e.g. BTS, MRT, ARL, SRT).

Provide all details in a strictly valid JSON format. Follow this JSON schema exactly:
{
  "seoTitle": "SEO title for this station page (in Thai, under 60 chars, e.g., คอนโดใกล้ BTS อโศก ทำเลทองใจกลางเมือง)",
  "seoDescription": "SEO meta description (in Thai, under 160 chars, e.g., ค้นหาคอนโด บ้านเดี่ยว ขายและให้เช่า ใกล้สถานี BTS อโศก แหล่งธุรกิจศูนย์กลางความเจริญใจกลางสุขุมวิท...",
  "descriptionTh": "คำอธิบายรายละเอียดทำเลรอบสถานีภาษาไทย (HTML support, e.g., <p>, <ul>, <li>, <strong>). Describe the vibe, amenities, shopping mall, nearby offices, lifestyle of this station area.",
  "descriptionEn": "Description of the station area in English (HTML support).",
  "descriptionCn": "Description of the station area in Chinese (HTML support).",
  "descriptionRu": "Description of the station area in Russian (HTML support)."
}

Return ONLY the raw JSON string. Do not include markdown code block syntax (like \`\`\`json).
`;

    const { getAiModelConfig } = await import("@/features/ai-settings/actions");
    const aiConfig = await getAiModelConfig();
    const modelName = aiConfig?.description_model || "gemini-1.5-flash";

    const response = await generateText(prompt, modelName);
    
    // Log AI Usage
    try {
      const { logAiUsage } = await import("@/features/ai-monitor/actions");
      await logAiUsage({
        model: modelName,
        feature: "station_seo_generator",
        status: "success",
        promptTokens: response.usage?.promptTokens,
        completionTokens: response.usage?.completionTokens,
      });
    } catch (e) {
      console.error("Failed to log AI usage:", e);
    }

    const cleanJson = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(cleanJson);

    return { success: true, data: parsed };
  } catch (err: any) {
    console.error("generateAIStationDataAction error:", err);
    return { success: false, message: err.message || "ล้มเหลวในการสร้างข้อมูลสถานีด้วย AI" };
  }
}

function buildStationSlug(
  code: string,
  labelEn?: string | null,
  transitType?: string | null,
): string {
  const fromCode = (code || "")
    .toLowerCase()
    .trim()
    .replace(/_/g, "-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (fromCode) return fromCode;

  const prefix = (transitType || "bts")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const namePart = (labelEn || "station")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${prefix}-${namePart}`.replace(/-+/g, "-");
}

export async function revalidateTransitStationsCacheAction() {
  const ctx = await requireAuthContext();
  assertStaff(ctx.role);

  revalidateTag("master-data", "seconds");
  revalidateTag("transit-types", "seconds");
  revalidateTag("transit-stations", "seconds");
  revalidateTag("public-data", "seconds");

  revalidatePath("/protected/admin/transit-stations");
  revalidatePath("/(public)/near-station", "layout");
  revalidatePath("/(public)/properties", "layout");

  const { purgeCloudflareCache } = await import("@/lib/cloudflare");
  purgeCloudflareCache(["/near-station", "/en/near-station", "/zh/near-station", "/ru/near-station"]).catch((e) =>
    console.error("[Cloudflare] Transit stations purge failed:", e)
  );

  return { success: true };
}

/**
 * Bulk-generate URL slugs (no AI, instant & free) for all transit stations missing a slug.
 */
export async function bulkGenerateStationSlugsAction() {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const { data: rows, error } = await ctx.supabase
      .from("ref_master_data")
      .select("code, label, metadata")
      .eq("type", "TRANSIT_STATION")
      .order("sort_order", { ascending: true });

    if (error) throw error;

    const usedSlugs = new Set<string>();
    for (const r of rows || []) {
      const existing = ((r.metadata as Record<string, any> | null)?.slug || "").trim().toLowerCase();
      if (existing) usedSlugs.add(existing);
    }

    const updates: Array<{ code: string; metadata: Record<string, any> }> = [];
    for (const r of rows || []) {
      const meta = ((r.metadata as Record<string, any> | null) || {});
      if (typeof meta.slug === "string" && meta.slug.trim()) continue;

      const labelObj = (r.label as Record<string, string> | null) || {};
      const baseSlug = buildStationSlug(r.code, labelObj.en || labelObj.th, meta.transit_type);
      let candidate = baseSlug;
      let suffix = 2;
      while (usedSlugs.has(candidate)) {
        candidate = `${baseSlug}-${suffix++}`;
      }
      usedSlugs.add(candidate);

      updates.push({
        code: r.code,
        metadata: { ...meta, slug: candidate },
      });
    }

    const CHUNK_SIZE = 20;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((item) =>
          ctx.supabase
            .from("ref_master_data")
            .update({ metadata: item.metadata })
            .eq("type", "TRANSIT_STATION")
            .eq("code", item.code)
        )
      );
    }

    if (updates.length > 0) {
      await revalidateTransitStationsCacheAction();
    }

    return {
      success: true,
      updatedCount: updates.length,
      totalCount: (rows || []).length,
    };
  } catch (err: any) {
    console.error("bulkGenerateStationSlugsAction error:", err);
    return {
      success: false,
      updatedCount: 0,
      totalCount: 0,
      message: err.message || "ล้มเหลวในการสร้าง Slug อัตโนมัติ",
    };
  }
}

/**
 * Generate & save Slug + AI SEO (Title, Meta Desc, 4-language Content) for a single station.
 * Used by the bulk progress runner so each call is fast, resumable, and never hits serverless timeouts.
 */
export async function generateAndSaveStationSeoAction(stationCode: string) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const { data: station, error } = await ctx.supabase
      .from("ref_master_data")
      .select("code, label, metadata")
      .eq("type", "TRANSIT_STATION")
      .eq("code", stationCode)
      .single();

    if (error || !station) {
      throw new Error(error?.message || `ไม่พบสถานี ${stationCode}`);
    }

    const labelObj = (station.label as Record<string, string> | null) || {};
    const meta = (station.metadata as Record<string, any> | null) || {};
    const labelTh = labelObj.th || labelObj.en || station.code;
    const labelEn = labelObj.en || labelTh;
    const transitType = meta.transit_type || "BTS";

    const slug = (typeof meta.slug === "string" && meta.slug.trim())
      ? meta.slug.trim().toLowerCase()
      : buildStationSlug(station.code, labelEn, transitType);

    const existingDesc = (meta.description as Record<string, string> | null) || {};
    const hasTitle = Boolean(meta.seo_title?.trim());
    const hasMetaDesc = Boolean(meta.seo_description?.trim());
    const hasContent = Boolean(existingDesc.th?.trim() || existingDesc.en?.trim());

    let nextMeta: Record<string, any> = { ...meta, slug };

    // Only call Gemini if any SEO field is missing
    if (!hasTitle || !hasMetaDesc || !hasContent) {
      const aiRes = await generateAIStationDataAction(labelTh, labelEn, transitType);
      if (!aiRes.success || !aiRes.data) {
        throw new Error(aiRes.message || "AI generation failed");
      }
      const d = aiRes.data;
      nextMeta = {
        ...nextMeta,
        seo_title: hasTitle ? meta.seo_title : (d.seoTitle || "").trim(),
        seo_description: hasMetaDesc ? meta.seo_description : (d.seoDescription || "").trim(),
        description: {
          th: existingDesc.th?.trim() || d.descriptionTh?.trim() || undefined,
          en: existingDesc.en?.trim() || d.descriptionEn?.trim() || undefined,
          cn: existingDesc.cn?.trim() || d.descriptionCn?.trim() || undefined,
          ru: existingDesc.ru?.trim() || d.descriptionRu?.trim() || undefined,
        },
      };
    }

    const { error: saveErr } = await ctx.supabase
      .from("ref_master_data")
      .update({ metadata: nextMeta })
      .eq("type", "TRANSIT_STATION")
      .eq("code", station.code);

    if (saveErr) throw saveErr;

    return { success: true, code: station.code, slug };
  } catch (err: any) {
    console.error(`generateAndSaveStationSeoAction(${stationCode}) error:`, err);
    return {
      success: false,
      code: stationCode,
      message: err.message || "ล้มเหลวในการเจนข้อมูล SEO สถานี",
    };
  }
}

/**
 * Trigger background Bulk AI Station SEO generation via Inngest (user can close the tab safely).
 */
export async function triggerBulkStationSeoInngestAction(stationCodes: string[]) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const uniqueCodes = Array.from(
      new Set((stationCodes || []).filter((c): c is string => typeof c === "string" && c.trim().length > 0))
    );
    if (uniqueCodes.length === 0) {
      return { success: false, message: "ไม่มีสถานีที่ต้องเจน SEO" };
    }

    const { inngest } = await import("@/lib/inngest/client");
    await inngest.send({
      name: "seo.stations.bulk_generate",
      data: {
        stationCodes: uniqueCodes,
        requestedBy: ctx.user.id,
      },
    });

    return {
      success: true,
      queuedCount: uniqueCodes.length,
    };
  } catch (err: any) {
    console.error("triggerBulkStationSeoInngestAction error:", err);
    return {
      success: false,
      message: err?.message || "ไม่สามารถส่งงานเข้า Inngest ได้",
    };
  }
}

/**
 * Fetch all transit stations with the count of active properties near them
 */
export async function getTransitStationsWithCountsAction() {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    return await unstable_cache(
      async () => {
        const publicClient = createPublicClient();

        // 1. Fetch all transit stations
        const { data: stations, error: stationsError } = await publicClient
          .from("ref_master_data")
          .select("type, code, label, is_active, sort_order, metadata")
          .eq("type", "TRANSIT_STATION")
          .order("sort_order", { ascending: true });

        if (stationsError) throw stationsError;

        // 2. Fetch transit metadata directly from indexed `properties_core` + `properties_details` (avoids heavy `properties` view)
        const { data: coreTransitRows, error: countsError } = await publicClient
          .from("properties_core")
          .select("details:properties_details!inner(transit_info)")
          .is("deleted_at", null)
          .eq("status", 1); // 1 = ACTIVE

        if (countsError) throw countsError;

        const counts = (coreTransitRows || []).map((row: any) => {
          const detailsObj = Array.isArray(row.details) ? row.details[0] : row.details;
          const ti = detailsObj?.transit_info;
          const primaryName =
            ti && typeof ti === "object" && !Array.isArray(ti)
              ? ti.transit_station_name ?? null
              : null;
          const nearby = Array.isArray(ti)
            ? ti
            : Array.isArray(ti?.transits)
              ? ti.transits
              : Array.isArray(ti?.nearby_transits)
                ? ti.nearby_transits
                : [];
          return {
            transit_station_name: primaryName as string | null,
            nearby_transits: nearby,
          };
        });

        // 3. Map counts by matching station credentials (code, label.th, label.en) against property attributes
        return (stations || []).map((station: any) => {
          const code = (station.code || "").toLowerCase();
          const thName = (station.label?.th || "").toLowerCase();
      const enName = (station.label?.en || "").toLowerCase();
      
      let count = 0;
      
      for (const p of (counts || [])) {
        let isMatched = false;
        
        // Check primary station code
        if (p.transit_station_name) {
          const primary = p.transit_station_name.toLowerCase();
          if (primary === code || primary === thName || primary === enName) {
            isMatched = true;
          }
        }
        
        // Check nearby transits if not already matched
        if (!isMatched && p.nearby_transits && Array.isArray(p.nearby_transits)) {
          for (const item of p.nearby_transits) {
            if (item && typeof item === "object") {
              const anyItem = item as any;
              const itemTh = (anyItem.station_name || "").toString().toLowerCase();
              const itemEn = (anyItem.station_name_en || "").toString().toLowerCase();
              const itemCode = (anyItem.code || "").toString().toLowerCase();
              
              if (
                (itemCode && itemCode === code) ||
                (itemTh && (itemTh === thName || itemTh === code)) ||
                (itemEn && (itemEn === enName || itemEn === code))
              ) {
                isMatched = true;
                break;
              }
            }
          }
        }
        
        if (isMatched) {
          count++;
        }
      }
      
      return {
        ...station,
        property_count: count,
      };
    });
      },
      ["transit-stations-with-counts-v1"],
      { revalidate: 31536000, tags: ["master-data", "transit-stations", "properties"] }
    )();
  } catch (err) {
    console.error("Error in getTransitStationsWithCountsAction:", err);
    return [];
  }
}

/**
 * Fetch count of properties per province across non-deleted properties.
 * Cached with short revalidation for fast UI rendering in property form step 1.
 */
export async function getProvincePropertyCountsAction(): Promise<Record<string, number>> {
  try {
    return await unstable_cache(
      async () => {
        const supabase = createPublicClient();
        const rpcRes =
          typeof (supabase as any).rpc === "function"
            ? await (supabase as any).rpc("get_public_province_counts")
            : { data: null, error: { message: "rpc unavailable" } };

        if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
          const counts: Record<string, number> = {};
          for (const row of rpcRes.data) {
            if (row?.province) {
              counts[row.province] = Number(row.property_count) || 0;
            }
          }
          return counts;
        }

        // Fallback before SQL migration is pushed
        const { data, error } = await supabase
          .from("properties_details")
          .select("province:address_info->>province")
          .not("address_info->>province", "is", null);

        if (error) {
          console.error("Error fetching province property counts:", error);
          return {};
        }

        const counts: Record<string, number> = {};
        data?.forEach((row: { province: string | null }) => {
          const p = row.province?.trim();
          if (p) {
            counts[p] = (counts[p] || 0) + 1;
          }
        });
        return counts;
      },
      ["province-property-counts-v1"],
      { revalidate: 60, tags: ["properties", "province-counts"] }
    )();
  } catch (err) {
    console.error("Error in getProvincePropertyCountsAction:", err);
    return {};
  }
}
