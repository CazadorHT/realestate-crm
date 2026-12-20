"use server";
import { unstable_cache } from "next/cache";
import { createClient, createPublicClient } from "@/lib/supabase/server";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { getPopularAreasLookupMap } from "./popular-areas";
import {
  queryPublicPropertiesView,
  fetchPropertyImagesBatched,
  fetchPropertyImageCounts,
} from "@/lib/supabase/public-list-view";
import { getNearbyNeighborhoods } from "@/lib/utils/nearby-areas";
import { LOCALE_DICTIONARY_FALLBACKS } from "@/lib/utils/locale-utils";
import { getMasterTransitStationsList, type PublicPropertyNearStation } from "./stations";

// ============================================================
// Types
// ============================================================

export interface PublicAreaDetail {
  id: string;
  name: { th: string; en: string; cn?: string; ru?: string };
  slug: string;
  imageUrl: string | null;
  province: string | null;
  description: { th?: string; en?: string; cn?: string; ru?: string } | null;
  seoTitle: { th?: string; en?: string; cn?: string; ru?: string } | null;
  seoDescription: { th?: string; en?: string; cn?: string; ru?: string } | null;
  isAiGenerated: boolean;
}

export interface PropertyTypeStat {
  type: string;
  saleMedian: number | null;
  rentMedian: number | null;
  priceSqmMedian: number | null;
  count: number;
}

export interface AreaMarketInsights {
  condo: PropertyTypeStat;
  house: PropertyTypeStat;
  byType: PropertyTypeStat[];
  hasEnoughData: boolean;
}

export interface RelatedProjectInArea {
  id: string;
  name: { th: string; en: string; cn?: string; ru?: string };
  slug: string;
  developer: string | null;
  imageUrl: string | null;
  propertyCount: number;
}

export interface RelatedStationInArea {
  code: string;
  label: { th: string; en: string; cn?: string; ru?: string };
  transitType: string;
  color: string;
  slug: string;
}

// ============================================================
// Helper Functions
// ============================================================

function getMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 !== 0) {
    return sorted[mid];
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const LINE_COLORS: Record<string, string> = {
  BTS: "#7BC542",
  MRT: "#1E3A8A",
  MRT_PURPLE: "#7C3AED",
  MRT_YELLOW: "#F59E0B",
  MRT_PINK: "#EC4899",
  ARL: "#DC2626",
  SRT_RED: "#EF4444",
  GOLD: "#D97706",
  BRT: "#059669",
};

// ============================================================
// Server Actions
// ============================================================

export async function getAreaBySlug(slug: string): Promise<PublicAreaDetail | null> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      let { data, error } = await supabase
        .from("popular_areas_v3")
        .select("id, name, province, slug, image_url, description, seo_title, seo_description, is_ai_generated")
        .eq("slug", slug)
        .eq("is_active", true)
        .maybeSingle();

      if (error) {
        console.error("Error fetching popular area by slug", { slug, error, data });
        return null;
      }

      if (!data) {
        const decodedSlug = decodeURIComponent(slug).trim();

        // 1. Fallback lookup by Thai/English name (e.g. /areas/พระโขนงเหนือ)
        try {
          const { data: dataByName } = await supabase
            .from("popular_areas_v3")
            .select("id, name, province, slug, image_url, description, seo_title, seo_description, is_ai_generated")
            .or(`name->>th.eq."${decodedSlug}",name->>en.ilike."${decodedSlug}",name_th.eq."${decodedSlug}",name_en.ilike."${decodedSlug}"`)
            .eq("is_active", true)
            .maybeSingle();

          if (dataByName) {
            data = dataByName as any;
          }
        } catch (nameErr) {
          console.warn("Fallback lookup by name error for popular area:", nameErr);
        }

        // 2. If the provided slug looks like a UUID, try a lookup by id as a fallback
        if (!data) {
          const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
          if (uuidRegex.test(slug)) {
            const { data: dataById, error: errorById } = await supabase
              .from("popular_areas_v3")
              .select("id, name, province, slug, image_url, description, seo_title, seo_description, is_ai_generated")
              .eq("id", slug)
              .eq("is_active", true)
              .maybeSingle();

            if (errorById || !dataById) {
              console.error("Fallback lookup by id failed for popular area", { slug, error: errorById, data: dataById });
              return null;
            }

            console.info("Fallback: found popular area by id for incoming slug", { incoming: slug, resolvedSlug: dataById.slug });
            data = dataById as any;
          } else {
            console.info("No popular area found for slug", { slug });
            return null;
          }
        }
      }

      if (!data) return null;

      const nameObj = (data as any).name as Record<string, string> | null || {};

      return {
        id: data.id,
        name: {
          th: nameObj.th || "",
          en: nameObj.en || "",
          cn: nameObj.cn || "",
          ru: nameObj.ru || "",
        },
        slug: data.slug || "",
        province: data.province,
        imageUrl: getPublicImageUrl(data.image_url) || null,
        description: data.description as PublicAreaDetail["description"],
        seoTitle: data.seo_title as PublicAreaDetail["seoTitle"],
        seoDescription: data.seo_description as PublicAreaDetail["seoDescription"],
        isAiGenerated: !!data.is_ai_generated,
      };
    },
    ["public-area-by-slug", slug],
    { revalidate: 604800, tags: ["popular-areas", "public-data"] }
  )();
}

export async function getAreaMarketInsights(areaNameTh: string): Promise<AreaMarketInsights> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      const { data, error } = await queryPublicPropertiesView<any[]>((viewName) =>
        (supabase.from(viewName) as any)
          .select("price, rental_price, size_sqm, property_type, listing_type")
          .eq("status_int", 1)
          .is("deleted_at", null)
          .eq("popular_area", areaNameTh)
      );

      if (error || !data) {
        console.error("Error fetching properties for market insights:", error?.message);
        const emptyStat = { type: "CONDO", saleMedian: null, rentMedian: null, priceSqmMedian: null, count: 0 };
        return {
          condo: emptyStat,
          house: { ...emptyStat, type: "HOUSE" },
          byType: [],
          hasEnoughData: false,
        };
      }

      const typeBuckets: Record<string, { sales: number[]; rents: number[]; sqms: number[] }> = {};

      for (const item of data) {
        const pType = (item.property_type || "OTHER").toUpperCase();
        const size = Number(item.size_sqm) || 0;
        const saleVal = Number(item.price) || 0;
        const rentVal = Number(item.rental_price) || 0;

        if (!typeBuckets[pType]) {
          typeBuckets[pType] = { sales: [], rents: [], sqms: [] };
        }

        if (saleVal > 0) {
          typeBuckets[pType].sales.push(saleVal);
          if (size > 0) typeBuckets[pType].sqms.push(saleVal / size);
        }

        if (rentVal > 0) {
          typeBuckets[pType].rents.push(rentVal);
        }
      }

      const byType: PropertyTypeStat[] = Object.entries(typeBuckets)
        .map(([pType, bucket]) => {
          const totalCount = Math.max(bucket.sales.length, bucket.rents.length, bucket.sqms.length);
          return {
            type: pType,
            saleMedian: getMedian(bucket.sales),
            rentMedian: getMedian(bucket.rents),
            priceSqmMedian: getMedian(bucket.sqms),
            count: totalCount,
          };
        })
        .filter((stat) => stat.count > 0)
        .sort((a, b) => b.count - a.count);

      const condoStat = byType.find((s) => s.type === "CONDO") || {
        type: "CONDO",
        saleMedian: null,
        rentMedian: null,
        priceSqmMedian: null,
        count: 0,
      };

      const houseStat = byType.find((s) => ["HOUSE", "TOWNHOME", "VILLA", "POOL_VILLA"].includes(s.type)) || {
        type: "HOUSE",
        saleMedian: null,
        rentMedian: null,
        priceSqmMedian: null,
        count: 0,
      };

      return {
        condo: condoStat,
        house: houseStat,
        byType,
        hasEnoughData: data.length >= 2,
      };
    },
    ["public-area-market-insights", areaNameTh],
    { revalidate: 604800, tags: ["popular-areas", "public-data"] }
  )();
}

/**
 * Fetch top projects and transit stations associated with active properties in this area
 */
export async function getTransitAndProjectsInArea(
  areaNameTh: string
): Promise<{ projects: RelatedProjectInArea[]; stations: RelatedStationInArea[] }> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      // Fetch properties matching this popular area name
      const { data: props, error } = await queryPublicPropertiesView<any[]>((viewName) =>
        (supabase.from(viewName) as any)
          .select("project_id, transit_station_name, transit_type")
          .eq("status_int", 1)
          .is("deleted_at", null)
          .eq("popular_area", areaNameTh)
      );

      if (error || !props) {
        console.error("Error querying relations in area:", error?.message);
        return { projects: [], stations: [] };
      }

      // 1. Projects aggregation
      const projectCounts = new Map<string, number>();
      for (const p of props) {
        if (p.project_id) {
          projectCounts.set(p.project_id, (projectCounts.get(p.project_id) || 0) + 1);
        }
      }

      const sortedProjIds = Array.from(projectCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(entry => entry[0]);

      let relatedProjects: RelatedProjectInArea[] = [];
      if (sortedProjIds.length > 0) {
        const { data: dbProjects } = await supabase
          .from("projects")
          .select("id, name, slug, developer, image_url")
          .in("id", sortedProjIds)
          .eq("is_active", true);

        if (dbProjects) {
          // Fetch fallback cover images from active properties inside these projects if image_url is missing
          const missingImageProjIds = dbProjects
            .filter((p: any) => !p.image_url)
            .map((p: any) => p.id);

          const propertyImageMap = new Map<string, string>();
          if (missingImageProjIds.length > 0) {
            const { data: projCoreRows, error: projCoreErr } = await supabase
              .from("properties_core")
              .select("id, project_id")
              .in("project_id", missingImageProjIds)
              .eq("status", 1)
              .is("deleted_at", null)
              .order("created_at", { ascending: false });

            if (projCoreErr) {
              throw new Error(`getTransitAndProjectsInArea project covers failed: ${projCoreErr.message}`);
            }

            // Pick up to 3 newest properties per project so projects still get a fallback image
            // even if their single newest listing has no cover photo, without scanning all media.
            const propsByProj = new Map<string, string[]>();
            for (const row of (projCoreRows || []) as Array<{ id: string; project_id: string | null }>) {
              if (!row.project_id) continue;
              const list = propsByProj.get(row.project_id) || [];
              if (list.length < 3) {
                list.push(row.id);
                propsByProj.set(row.project_id, list);
              }
            }
            const targetPropIds = Array.from(new Set(Array.from(propsByProj.values()).flat()));

            const coverByPropId = new Map<string, string>();
            if (targetPropIds.length > 0) {
              const { data: coverRows } = await supabase
                .from("property_media_v3")
                .select("property_id, url, storage_path, is_cover, sort_order")
                .in("property_id", targetPropIds)
                .or("is_cover.eq.true,sort_order.lte.1");

              const sortedMedia = ([...(coverRows || [])] as Array<{
                property_id: string | null;
                url: string | null;
                storage_path: string | null;
                is_cover: boolean | null;
                sort_order: number | null;
              }>).sort((a, b) => {
                if (a.is_cover && !b.is_cover) return -1;
                if (!a.is_cover && b.is_cover) return 1;
                return (a.sort_order ?? 999) - (b.sort_order ?? 999);
              });

              for (const m of sortedMedia) {
                const rawUrl = m.url || m.storage_path;
                if (m.property_id && rawUrl && !coverByPropId.has(m.property_id)) {
                  coverByPropId.set(m.property_id, rawUrl);
                }
              }
            }

            for (const [projId, propIds] of propsByProj.entries()) {
              for (const propId of propIds) {
                const imgUrl = coverByPropId.get(propId);
                if (imgUrl) {
                  propertyImageMap.set(projId, imgUrl);
                  break;
                }
              }
            }
          }

          relatedProjects = dbProjects.map((proj: any) => {
            const nameObj = proj.name as Record<string, string> | null || {};
            return {
              id: proj.id,
              name: {
                th: nameObj.th || "",
                en: nameObj.en || "",
                cn: nameObj.cn || undefined,
                ru: nameObj.ru || undefined,
              },
              slug: proj.slug || "",
              developer: proj.developer,
              imageUrl: proj.image_url || propertyImageMap.get(proj.id) || null,
              propertyCount: projectCounts.get(proj.id) || 0,
            };
          });
          // Keep descending order of listing volume
          relatedProjects.sort((a, b) => b.propertyCount - a.propertyCount);
        }
      }

      // 2. Transit stations aggregation (reads from shared lean 62 KB cached master list — 0 extra DB egress!)
      const stationCodeSet = new Set(
        props.map((p: any) => String(p.transit_station_name || "").trim()).filter(Boolean)
      );

      let relatedStations: RelatedStationInArea[] = [];
      if (stationCodeSet.size > 0) {
        const masterStations = await getMasterTransitStationsList();
        relatedStations = (masterStations || [])
          .filter((item: any) => stationCodeSet.has(item.code))
          .map((item: any) => {
            const labelObj = (item.label as Record<string, string> | null) || {};
            const meta = (item.metadata as Record<string, any> | null) || {};
            const transitType = meta.transit_type || "OTHER";
            return {
              code: item.code,
              label: {
                th: labelObj.th || item.code,
                en: labelObj.en || item.code,
                cn: labelObj.cn || undefined,
                ru: labelObj.ru || undefined,
              },
              transitType,
              color: meta.line_color || LINE_COLORS[transitType] || "#6B7280",
              slug: meta.slug || item.code.toLowerCase().replace(/_/g, "-"),
            };
          });
      }

      return {
        projects: relatedProjects,
        stations: relatedStations,
      };
    },
    ["public-transit-and-projects-in-area-v2", areaNameTh],
    { revalidate: 31536000, tags: ["popular-areas", "public-data"] }
  )();
}

export async function getPopularAreas(limit = 6): Promise<any[]> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      // 1. Lightweight SQL RPC aggregating active areas & cover URLs (~30-50 rows instead of full-table scans)
      const activeAreaNames = new Set<string>();
      const areaImageMap = new Map<string, string>();
      const areaCountMap = new Map<string, number>();

      const [rpcStatsRes, areasMasterRes] = await Promise.all([
        typeof (supabase as any).rpc === "function"
          ? (supabase as any).rpc("get_public_area_stats", { p_provinces: null })
          : Promise.resolve({ data: null, error: { message: "rpc unavailable" } }),
        supabase
          .from("popular_areas_v3")
          .select("id, name, name_th, name_en, name_cn, name_ru, slug, image_url, province")
          .eq("is_active", true)
          .order("sort_order")
          .limit(200),
      ]);

      const { data, error } = areasMasterRes;
      if (error || !data) {
        if (process.env.NEXT_PHASE === "phase-production-build") return [];
        throw new Error(`Failed to fetch popular_areas_v3: ${error?.message || "empty"}`);
      }

      let propError: { message: string } | null = null;
      if (!rpcStatsRes.error && Array.isArray(rpcStatsRes.data)) {
        for (const row of rpcStatsRes.data) {
          const areaName = (row?.popular_area as string)?.trim();
          if (!areaName) continue;
          activeAreaNames.add(areaName);
          areaCountMap.set(areaName, (areaCountMap.get(areaName) || 0) + (Number(row.property_count) || 0));
          if (row.cover_image && !areaImageMap.has(areaName)) {
            areaImageMap.set(areaName, row.cover_image);
          }
        }
      } else {
        // Fallback before SQL migration is pushed
        const lightRes = await supabase
          .from("properties_core")
          .select("id, details:properties_details!inner(address_info)")
          .eq("status", 1)
          .is("deleted_at", null);
        propError = lightRes.error;
        (lightRes.data || []).forEach((p: any) => {
          const details = Array.isArray(p.details) ? p.details[0] : p.details;
          const areaName = (details?.address_info?.popular_area as string)?.trim();
          if (areaName) {
            activeAreaNames.add(areaName);
            areaCountMap.set(areaName, (areaCountMap.get(areaName) || 0) + 1);
          }
        });
      }

      // Anti-Cache-Poisoning Guard: if propData failed completely at runtime, throw so Next.js/Cloudflare
      // serves stale valid cache instead of caching "0 areas" for 1 year.
      if (activeAreaNames.size === 0 && propError) {
        if (process.env.NEXT_PHASE === "phase-production-build") return [];
        throw new Error(`Failed to fetch active property areas: ${propError.message}`);
      }

      const dedupedByName = new Map<string, any>();
      for (const item of data) {
        const nameObj = (item.name as Record<string, string> | null) || {};
        const nameTh = (item.name_th || nameObj.th || (typeof item.name === "string" ? item.name : "")).trim();
        if (!nameTh) continue;
        if (activeAreaNames.size > 0 && !activeAreaNames.has(nameTh)) continue;

        const key = nameTh.toLowerCase();
        const existing = dedupedByName.get(key);
        if (existing) {
          const existingNumericSlug = /-\d+$/.test(existing.slug || "");
          const currentNumericSlug = /-\d+$/.test(item.slug || "");
          if (!existingNumericSlug || currentNumericSlug) continue;
        }

        // Prioritize real active property cover image first; fallback to master image_url
        const imageUrl = areaImageMap.get(nameTh) || item.image_url || null;
        const dict = LOCALE_DICTIONARY_FALLBACKS[nameTh] || {};

        const nameEn = (item.name_en || nameObj.en || dict.en || nameTh).trim();
        const nameCn = (item.name_cn || nameObj.cn || dict.cn || nameEn).trim();
        const nameRu = (item.name_ru || nameObj.ru || dict.ru || nameEn).trim();

        dedupedByName.set(key, {
          id: item.id,
          name: {
            th: nameTh,
            en: nameEn,
            cn: nameCn,
            ru: nameRu,
          },
          slug: item.slug || "",
          imageUrl: getPublicImageUrl(imageUrl) || null,
          province: item.province,
          count: areaCountMap.get(nameTh) || 0,
        });
      }
      return Array.from(dedupedByName.values()).slice(0, limit);
    },
    ["public-popular-areas-v4", String(limit)],
    { revalidate: 31536000, tags: ["popular-areas", "public-data"] }
  )();
}

/**
 * Fetch visual popular area cards surrounding a specific property (Strictly same province)
 */
export async function getNearbyAreasForProperty(
  popularArea?: string | null,
  province?: string | null,
  limit: number = 8
): Promise<any[]> {
  const allAreas = await getPopularAreas(100);
  const nearbyList = getNearbyNeighborhoods(popularArea, province, 10);
  const targetAreaNames = new Set(
    nearbyList.map((n) => n.name.trim().toLowerCase())
  );
  const normProvince = province?.trim().toLowerCase();
  const currentAreaName = (popularArea || "").trim().toLowerCase();

  const exactNearby: any[] = [];
  const sameProvinceExtra: any[] = [];

  for (const item of allAreas) {
    const thName = (item.name?.th || "").trim().toLowerCase();
    const enName = (item.name?.en || "").trim().toLowerCase();

    // Skip the current property's exact area
    if (thName === currentAreaName || enName === currentAreaName) continue;

    if (targetAreaNames.has(thName) || targetAreaNames.has(enName)) {
      exactNearby.push(item);
    } else if (normProvince && item.province?.trim().toLowerCase() === normProvince) {
      sameProvinceExtra.push(item);
    }
  }

  const combined = [...exactNearby, ...sameProvinceExtra];
  return combined.slice(0, limit);
}

export async function getRelatedAreas(excludeId: string, limit = 50): Promise<any[]> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      // 1. Lightweight SQL RPC aggregating active areas & cover URLs (~30-50 rows instead of full-table scans)
      const activeAreaNames = new Set<string>();
      const areaImageMap = new Map<string, string>();
      const areaCountMap = new Map<string, number>();

      const rpcRes =
        typeof (supabase as any).rpc === "function"
          ? await (supabase as any).rpc("get_public_area_stats", { p_provinces: null })
          : { data: null, error: { message: "rpc unavailable" } };
      const rpcStats = rpcRes?.data;
      const rpcErr = rpcRes?.error;

      if (!rpcErr && Array.isArray(rpcStats)) {
        for (const row of rpcStats) {
          const areaName = (row?.popular_area as string)?.trim();
          if (!areaName) continue;
          activeAreaNames.add(areaName);
          areaCountMap.set(areaName, (areaCountMap.get(areaName) || 0) + (Number(row.property_count) || 0));
          if (row.cover_image && !areaImageMap.has(areaName)) {
            areaImageMap.set(areaName, row.cover_image);
          }
        }
      } else {
        // Fallback before SQL migration is pushed
        const { data: propRows, error: propError } = await supabase
          .from("properties_core")
          .select("id, created_at, details:properties_details!inner(address_info)")
          .eq("status", 1)
          .is("deleted_at", null)
          .order("created_at", { ascending: false });

        if (propError) {
          throw new Error(`getRelatedAreas properties_core failed: ${propError.message}`);
        }

        for (const r of (propRows || []) as any[]) {
          const details = Array.isArray(r.details) ? r.details[0] : r.details;
          const areaName = (details?.address_info?.popular_area as string)?.trim();
          if (areaName) {
            activeAreaNames.add(areaName);
            areaCountMap.set(areaName, (areaCountMap.get(areaName) || 0) + 1);
          }
        }
      }

      // 2. Fetch candidate areas (excluding current)
      const { data, error } = await supabase
        .from("popular_areas_v3")
        .select("id, name, name_th, name_en, name_cn, name_ru, slug, image_url, province")
        .eq("is_active", true)
        .neq("id", excludeId)
        .order("sort_order")
        .limit(200);

      if (error) {
        throw new Error(`getRelatedAreas popular_areas_v3 failed: ${error.message}`);
      }
      if (!data) return [];

      const dedupedByName = new Map<string, any>();
      for (const item of data) {
        const nameObj = (item.name as Record<string, string> | null) || {};
        const nameTh = (item.name_th || nameObj.th || (typeof item.name === "string" ? item.name : "")).trim();
        if (!nameTh || !activeAreaNames.has(nameTh)) continue;

        const key = nameTh.toLowerCase();
        const existing = dedupedByName.get(key);
        if (existing) {
          const existingNumericSlug = /-\d+$/.test(existing.slug || "");
          const currentNumericSlug = /-\d+$/.test(item.slug || "");
          if (!existingNumericSlug || currentNumericSlug) continue;
        }

        const imageUrl = areaImageMap.get(nameTh) || item.image_url || null;
        const dict = LOCALE_DICTIONARY_FALLBACKS[nameTh] || {};

        const nameEn = (item.name_en || nameObj.en || dict.en || nameTh).trim();
        const nameCn = (item.name_cn || nameObj.cn || dict.cn || nameEn).trim();
        const nameRu = (item.name_ru || nameObj.ru || dict.ru || nameEn).trim();

        dedupedByName.set(key, {
          id: item.id,
          name: {
            th: nameTh,
            en: nameEn,
            cn: nameCn,
            ru: nameRu,
          },
          slug: item.slug || "",
          imageUrl: getPublicImageUrl(imageUrl) || null,
          province: item.province,
          count: areaCountMap.get(nameTh) || 0,
        });
      }
      return Array.from(dedupedByName.values()).slice(0, limit);
    },
    ["public-related-areas-v4", excludeId, String(limit)],
    { revalidate: 31536000, tags: ["popular-areas", "public-data"] }
  )();
}

/**
 * Get all popular area slugs for static generation
 */
export const getAllAreaSlugs = unstable_cache(
  async (): Promise<string[]> => {
    const supabase = createPublicClient();

    const { data, error } = await supabase
      .from("popular_areas_v3")
      .select("slug")
      .eq("is_active", true);

    if (error || !data) return [];
    return data.map((item: any) => item.slug).filter(Boolean);
  },
  ["all-area-slugs-v1"],
  { revalidate: 31536000, tags: ["popular-areas", "area-slugs", "public-data"] }
);

/**
 * Fetch active properties in this area with pagination & count
 */
export async function getPropertiesInArea(
  areaNameTh: string,
  filters?: {
    listing_type?: string;
    property_type?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ properties: PublicPropertyNearStation[]; total: number }> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();
      const limit = filters?.limit || 12;
      const offset = filters?.offset || 0;

      const { data, error, count } = await queryPublicPropertiesView<any[]>((viewName) => {
        let query = (supabase.from(viewName) as any)
          .select(
            `id, slug, title, title_en, title_cn, title_ru, project_id, price, rental_price, original_price, original_rental_price, price_per_sqm, rent_price_per_sqm, land_size_sqwah, bedrooms, bathrooms, size_sqm, property_type, listing_type, status, district, province, popular_area, popular_area_en, popular_area_cn, popular_area_ru, near_transit, transit_station_name, transit_station_name_en, transit_station_name_cn, transit_station_name_ru, transit_type, transit_distance_meters, nearby_transits, is_hot_deal, is_featured, currency, is_fully_furnished, is_pet_friendly, verified, created_at, updated_at, min_contract_months`,
            { count: "exact" }
          )
          .eq("status_int", 1)
          .is("deleted_at", null)
          .eq("popular_area", areaNameTh);

        if (filters?.listing_type && filters.listing_type !== "ALL") {
          query = query.eq("listing_type", filters.listing_type);
        }
        if (filters?.property_type && filters.property_type !== "ALL") {
          query = query.eq("property_type", filters.property_type);
        }

        return query
          .order("is_featured", { ascending: false })
          .order("is_hot_deal", { ascending: false })
          .order("created_at", { ascending: false })
          .range(offset, offset + limit - 1);
      });

      if (error || !data) {
        console.error("Error fetching properties in area:", error?.message);
        return { properties: [], total: 0 };
      }

      const projectIds = Array.from(
        new Set(
          (data || [])
            .map((row: any) => row.project_id)
            .filter((id: string | null): id is string => !!id),
        ),
      );
      const propertyIds = (data || []).map((row: any) => row.id).filter(Boolean);
      const projectMap = new Map<string, { name_th: string | null; name_en: string | null; slug: string | null }>();

      const [projectsRes, imagesByPropertyId, imageCountsMap] = await Promise.all([
        projectIds.length > 0
          ? supabase.from("projects").select("id, name, slug").in("id", projectIds)
          : Promise.resolve({ data: null }),
        fetchPropertyImagesBatched(supabase, propertyIds, { maxSortOrder: 4 }),
        fetchPropertyImageCounts(supabase, propertyIds),
      ]);

      ((projectsRes as any)?.data || []).forEach((p: any) => {
        if (p.id) {
          const nameObj = p.name;
          const nameTh = typeof nameObj === "object" && nameObj !== null ? (nameObj.th || nameObj.name_th || null) : (typeof nameObj === "string" ? nameObj : null);
          const nameEn = typeof nameObj === "object" && nameObj !== null ? (nameObj.en || nameObj.name_en || null) : null;
          projectMap.set(p.id, { name_th: nameTh, name_en: nameEn, slug: p.slug || null });
        }
      });

      let areaSlug: string | null = null;
      try {
        const lookupMap = await getPopularAreasLookupMap();
        const matched = lookupMap[areaNameTh.trim().toLowerCase()];
        if (matched?.slug) areaSlug = matched.slug;
      } catch (err) {
        console.warn("Error getting area lookup map in getPropertiesInArea:", err);
      }

      const properties = (data || []).map((row: any) => {
        const { property_features, ...rest } = row;
        const projectInfo = row.project_id ? projectMap.get(row.project_id) : null;
        const projectsObj = projectInfo
          ? { name_th: projectInfo.name_th, name_en: projectInfo.name_en, slug: projectInfo.slug }
          : null;
        const finalProjectName = projectsObj?.name_th || projectsObj?.name_en || null;
        const finalProjectSlug = projectInfo?.slug || null;
        const propImages = imagesByPropertyId.get(row.id) || [];
        const resolvedUrls = propImages
          .map((img) => getPublicImageUrl(img.image_url || img.storage_path || ""))
          .filter(Boolean);

        return {
          ...rest,
          images: resolvedUrls.length > 0 ? resolvedUrls : row.images || [],
          total_images: Math.max(imageCountsMap.get(row.id) ?? 0, resolvedUrls.length),
          main_image: resolvedUrls[0] || getPublicImageUrl(row.main_image) || null,
          project_name: finalProjectName,
          project_slug: finalProjectSlug,
          projects: projectsObj,
          popular_area_slug: areaSlug,
          features: (property_features || []).map((pf: any) => pf.features).filter((f: any) => !!f),
        };
      }) as PublicPropertyNearStation[];

      return {
        properties,
        total: count || 0,
      };
    },
    ["public-properties-in-area-v3", areaNameTh, JSON.stringify(filters || {})],
    { revalidate: 604800, tags: ["area-detail", "popular-areas", "public-data"] }
  )();
}
