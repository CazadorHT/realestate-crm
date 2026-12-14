"use server";
import { unstable_cache } from "next/cache";
import { createClient, createPublicClient } from "@/lib/supabase/server";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { queryPublicPropertiesView } from "@/lib/supabase/public-list-view";
import { getPopularAreasLookupMap } from "./popular-areas";
import type { PublicPropertyNearStation } from "./stations";

// ============================================================
// Types
// ============================================================

export interface PublicProject {
  id: string;
  name: { th: string; en: string };
  slug: string;
  developer: string | null;
  propertyType: number;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  latitude: number | null;
  longitude: number | null;
  yearCompleted: number | null;
  totalUnits: number | null;
  description: { th?: string; en?: string; cn?: string; ru?: string } | null;
  imageUrl: string | null;
  galleryUrls: string[];
  facilities: string[];
  nearestStationCode: string | null;
  nearestStationDistance: number | null;
  seoTitle: { th?: string; en?: string; cn?: string; ru?: string } | null;
  seoDescription: { th?: string; en?: string; cn?: string; ru?: string } | null;
  propertyCount: number;
  priceMin: number | null;
  priceMax: number | null;
  rentalMin: number | null;
  rentalMax: number | null;
  googleMapsUrl?: string | null;
  popularArea?: string | null;
  popularAreaEn?: string | null;
  popularAreaCn?: string | null;
  popularAreaRu?: string | null;
  sortOrder: number;
  updatedAt?: string | null;
  latestActivityTime?: number;
}

// ============================================================
// Actions
// ============================================================

/**
 * Get all active projects with property counts and price stats
 * [OPTIMIZED: ดึงข้อมูลสรุปรวบยอดผ่าน Materialized View เพื่อเซฟท่อ Egress 99.9%]
 */
async function fetchPublicProjectsRaw(): Promise<PublicProject[]> {
      const supabase = createPublicClient();

      // 1. ดึงข้อมูลตารางโครงการหลัก (ล็อกเฉพาะฟิลด์ที่หน้า Hub/Card ใช้งานจริง — ตัด description/seo/facilities ลด Egress ~80%)
      const { data: projects, error } = await supabase
        .from("projects")
        .select(`
          id, name, slug, developer, property_type, province, district, subdistrict, 
          latitude, longitude, year_completed, total_units, image_url, 
          nearest_station_code, nearest_station_distance, 
          sort_order, updated_at, created_at
        `)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });

      if (error || !projects) {
        console.error("Error fetching projects:", error?.message);
        return [];
      }

      // 2. ดึงข้อมูลสถิติมิติต่างๆ ที่รวบรวมไว้แล้วจาก Materialized View (ขนาดเหลือหลัก KB)
      const { data: statsData, error: statsError } = await supabase
        .from("mv_project_property_stats")
        .select("project_id, property_count, price_min, price_max, rental_min, rental_max, primary_popular_area");

      if (statsError) {
        console.error("Error fetching project view stats:", statsError.message);
        return [];
      }

      // ใช้ Shared Cache ชื่อย่านแปลภาษา (0 extra PostgREST query)
      const areaLookupMap = await getPopularAreasLookupMap();

      // ดึงข้อมูลยูนิตที่มี project_id ก่อน แล้วค่อยดึงรูปปกเฉพาะ property_id ตัวแทนของแต่ละโครงการ (สูงสุด 2 ยูนิต/โครงการ)
      // เพื่อหลีกเลี่ยง full-table scan บน property_media_v3?is_cover=eq.true ที่ทำให้เกิด 57014 timeout
      const corePropsRes = await supabase
        .from("properties_core")
        .select("id, project_id, sale_price, rent_price, updated_at, created_at")
        .eq("status", 1)
        .is("deleted_at", null)
        .not("project_id", "is", null)
        .order("created_at", { ascending: false });

      const sampleIdsByProj = new Map<string, string[]>();
      for (const p of corePropsRes.data || []) {
        if (!p.project_id) continue;
        const list = sampleIdsByProj.get(p.project_id) || [];
        if (list.length < 2) {
          list.push(p.id);
          sampleIdsByProj.set(p.project_id, list);
        }
      }
      const candidatePropIds = Array.from(new Set(Array.from(sampleIdsByProj.values()).flat()));

      const coverByPropId = new Map<string, string>();
      if (candidatePropIds.length > 0) {
        const CHUNK_SIZE = 100;
        const chunks: string[][] = [];
        for (let i = 0; i < candidatePropIds.length; i += CHUNK_SIZE) {
          chunks.push(candidatePropIds.slice(i, i + CHUNK_SIZE));
        }
        const mediaResults = await Promise.all(
          chunks.map((chunk) =>
            supabase
              .from("property_media_v3")
              .select("property_id, url, storage_path, is_cover, sort_order")
              .in("property_id", chunk)
              .eq("is_cover", true)
          )
        );
        for (const res of mediaResults) {
          for (const m of res.data || []) {
            const img = m.url || m.storage_path;
            if (m.property_id && img && !coverByPropId.has(m.property_id)) {
              coverByPropId.set(m.property_id, img);
            }
          }
        }
      }

      const propDataMap = new Map<string, { main_image?: string | null; popular_area_en?: string | null; popular_area_cn?: string | null; popular_area_ru?: string | null }>();
      const fallbackCountMap = new Map<string, number>();
      const fallbackPriceMinMap = new Map<string, number>();
      const fallbackRentalMinMap = new Map<string, number>();
      const latestPropertyUpdateMap = new Map<string, number>();

      if (corePropsRes.data) {
        for (const p of corePropsRes.data) {
          if (p.project_id) {
            fallbackCountMap.set(p.project_id, (fallbackCountMap.get(p.project_id) || 0) + 1);

            const propTime = Math.max(
              p.updated_at ? new Date(p.updated_at).getTime() : 0,
              p.created_at ? new Date(p.created_at).getTime() : 0
            );
            if (propTime > (latestPropertyUpdateMap.get(p.project_id) || 0)) {
              latestPropertyUpdateMap.set(p.project_id, propTime);
            }

            const mainImage = coverByPropId.get(p.id) || null;
            if (!propDataMap.has(p.project_id) && mainImage) {
              propDataMap.set(p.project_id, {
                main_image: mainImage,
              });
            }
            if (p.sale_price != null && p.sale_price > 0) {
              const cur = fallbackPriceMinMap.get(p.project_id);
              if (cur === undefined || p.sale_price < cur) {
                fallbackPriceMinMap.set(p.project_id, p.sale_price);
              }
            }
            if (p.rent_price != null && p.rent_price > 0) {
              const cur = fallbackRentalMinMap.get(p.project_id);
              if (cur === undefined || p.rent_price < cur) {
                fallbackRentalMinMap.set(p.project_id, p.rent_price);
              }
            }
          }
        }
      }

      // แปลงข้อมูลสถิติให้อยู่ในรูป Map เพื่อความเร็ว O(1) ในการค้นหาจับคู่
      const statsMap = new Map<string, any>();
      (statsData || []).forEach((row: any) => {
        statsMap.set(row.project_id, row);
      });

      // 3. แมปโครงสร้างโปรเจกต์ส่งกลับให้หน้าบ้านใช้งาน
      const mapped = projects.map((p: any) => {
        const stat = statsMap.get(p.id);
        const propData = propDataMap.get(p.id);
        const mvCount = stat ? Number(stat.property_count || 0) : 0;
        const fallbackCount = fallbackCountMap.get(p.id) || 0;
        // กันพลาด 100%: ถ้า Materialized View ยังไม่รีเฟรช ให้ใช้ค่าจริงจาก Properties
        const propertyCount = Math.max(mvCount, fallbackCount);

        // ดึงภาพหน้าปกโครงการ (ใช้ภาพโครงการเป็นหลัก ถ้าไม่มี ดึงภาพอสังหาฯ ล่าสุดในโครงการนั้นมาเป็น Cover Image)
        const coverImage = p.image_url || propData?.main_image || null;

        const popAreaTh = stat?.primary_popular_area || null;
        const popAreaI18n = popAreaTh ? areaLookupMap[popAreaTh.trim().toLowerCase()] : null;

        return {
          id: p.id,
          name: p.name || { th: "", en: "" },
          slug: p.slug,
          developer: p.developer,
          propertyType: p.property_type,
          province: p.province,
          district: p.district,
          subdistrict: p.subdistrict,
          latitude: p.latitude,
          longitude: p.longitude,
          yearCompleted: p.year_completed,
          totalUnits: p.total_units,
          description: null,
          imageUrl: getPublicImageUrl(coverImage) || null,
          galleryUrls: [],
          facilities: [],
          nearestStationCode: p.nearest_station_code,
          nearestStationDistance: p.nearest_station_distance,
          seoTitle: null,
          seoDescription: null,
          propertyCount,
          priceMin: stat?.price_min ?? fallbackPriceMinMap.get(p.id) ?? null,
          priceMax: stat ? stat.price_max : null,
          rentalMin: stat?.rental_min ?? fallbackRentalMinMap.get(p.id) ?? null,
          rentalMax: stat ? stat.rental_max : null,
          popularArea: popAreaTh,
          popularAreaEn: propData?.popular_area_en || popAreaI18n?.en || null,
          popularAreaCn: propData?.popular_area_cn || popAreaI18n?.cn || null,
          popularAreaRu: propData?.popular_area_ru || popAreaI18n?.ru || null,
          sortOrder: p.sort_order ?? 0,
          updatedAt: p.updated_at || null,
          latestActivityTime: Math.max(
            p.updated_at ? new Date(p.updated_at).getTime() : 0,
            p.created_at ? new Date(p.created_at).getTime() : 0,
            latestPropertyUpdateMap.get(p.id) || 0
          ),
        };
      });

      // จัดเรียงโครงการที่เพิ่งอัปเดตทรัพย์ล่าสุด หรือเพิ่งสร้างล่าสุดขึ้นก่อนเสมอ
      mapped.sort((a, b) => {
        const timeDiff = (b.latestActivityTime || 0) - (a.latestActivityTime || 0);
        if (timeDiff !== 0) return timeDiff;
        return b.propertyCount - a.propertyCount;
      });

      return mapped;
}

export async function getPublicProjects(): Promise<PublicProject[]> {
  return unstable_cache(
    fetchPublicProjectsRaw,
    ["public-projects-list-v5"],
    { revalidate: 31536000, tags: ["projects", "properties", "public-data"] }
  )();
}

const DISCOVERY_PROJECTS_MEM_TTL_MS = 10 * 60 * 1000;
let discoveryProjectsMemCache: { expiresAt: number; data: PublicProject[] } | null = null;

/**
 * Discovery-only cached project directory for detail pages ("โครงการอื่นใกล้เคียง").
 * Intentionally omits the global `"properties"` tag so editing 1 property never
 * invalidates all 2,800+ property & project detail ISR pages on Vercel.
 * Still invalidated immediately on project CRUD (`"projects"`) and full purge (`"public-data"`).
 */
async function getPublicProjectsForDiscovery(): Promise<PublicProject[]> {
  if (discoveryProjectsMemCache && discoveryProjectsMemCache.expiresAt > Date.now()) {
    return discoveryProjectsMemCache.data;
  }
  const data = await unstable_cache(
    fetchPublicProjectsRaw,
    ["public-projects-discovery-v1"],
    { revalidate: 86400, tags: ["projects", "public-data"] }
  )();
  if (data.length > 0) {
    discoveryProjectsMemCache = {
      expiresAt: Date.now() + DISCOVERY_PROJECTS_MEM_TTL_MS,
      data,
    };
  }
  return data;
}

export async function getProjectBySlug(slug: string): Promise<PublicProject | null> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      const { data: p, error } = await supabase
        .from("projects")
        .select(`
          id, name, slug, developer, property_type, province, district, subdistrict, 
          latitude, longitude, year_completed, total_units, description, image_url, 
          gallery_urls, facilities, nearest_station_code, nearest_station_distance, 
          seo_title, seo_description, sort_order, google_maps_url
        `)
        .eq("slug", slug)
        .eq("is_active", true)
        .maybeSingle();

      if (error || !p) {
        if (error) console.error("Error fetching project by slug:", error.message);
        return null;
      }

      // เพิ่มความคล่องตัวในการดูข้อมูลหน้ารายละเอียดโครงการเดี่ยวๆ ผ่าน View สถิติ
      const { data: stat, error: statErr } = await supabase
        .from("mv_project_property_stats")
        .select("property_count, price_min, price_max, rental_min, rental_max, primary_popular_area")
        .eq("project_id", p.id)
        .maybeSingle();

      if (statErr) {
        console.error("Error fetching project view stats by slug:", statErr.message);
      }

      // Fallback image from property if project image is not set (fast properties_core + cover media lookup)
      let coverImage = p.image_url;
      if (!coverImage) {
        const { data: recentProjProps } = await supabase
          .from("properties_core")
          .select("id")
          .eq("project_id", p.id)
          .eq("status", 1)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(5);

        const candidateIds = (recentProjProps || []).map((row) => row.id);
        if (candidateIds.length > 0) {
          const { data: coverMedia } = await supabase
            .from("property_media_v3")
            .select("property_id, url, storage_path")
            .in("property_id", candidateIds)
            .eq("is_cover", true);

          const mediaByPropId = new Map<string, string>();
          for (const m of (coverMedia || []) as Array<{ property_id: string | null; url: string | null; storage_path: string | null }>) {
            const rawUrl = m.url || m.storage_path;
            if (m.property_id && rawUrl && !mediaByPropId.has(m.property_id)) {
              mediaByPropId.set(m.property_id, rawUrl);
            }
          }
          for (const cid of candidateIds) {
            const found = mediaByPropId.get(cid);
            if (found) {
              coverImage = found;
              break;
            }
          }
        }
      }

      // Resolve area translations from cached popular areas lookup (0 extra DB query)
      let areaI18n: { en?: string | null; cn?: string | null; ru?: string | null } | null = null;
      if (stat?.primary_popular_area) {
        const lookupMap = await getPopularAreasLookupMap();
        const found = lookupMap[stat.primary_popular_area.trim().toLowerCase()];
        if (found) {
          areaI18n = { en: found.en, cn: found.cn, ru: found.ru };
        }
      }

      let propertyCount = stat ? Number(stat.property_count || 0) : 0;
      let priceMin = stat ? stat.price_min : null;
      let priceMax = stat ? stat.price_max : null;
      let rentalMin = stat ? stat.rental_min : null;
      let rentalMax = stat ? stat.rental_max : null;

      // Fallback: ถ้า Materialized View สถิติยังไม่รีเฟรช ให้ดึงจาก properties_core ทันที
      if (propertyCount === 0) {
        const { count, data: liveProps } = await supabase
          .from("properties_core")
          .select("sale_price, rent_price", { count: "exact" })
          .eq("project_id", p.id)
          .eq("status", 1)
          .is("deleted_at", null);

        if (count && count > 0) {
          propertyCount = count;
          const prices = (liveProps || []).map((lp) => lp.sale_price).filter((v): v is number => v != null && v > 0);
          const rentals = (liveProps || []).map((lp) => lp.rent_price).filter((v): v is number => v != null && v > 0);
          if (prices.length > 0) {
            priceMin = Math.min(...prices);
            priceMax = Math.max(...prices);
          }
          if (rentals.length > 0) {
            rentalMin = Math.min(...rentals);
            rentalMax = Math.max(...rentals);
          }
        }
      }

      return {
        id: p.id,
        name: typeof p.name === "object" && p.name !== null ? (p.name as { th: string; en: string }) : { th: String(p.name || ""), en: String(p.name || "") },
        slug: p.slug,
        developer: p.developer,
        propertyType: p.property_type,
        province: p.province,
        district: p.district,
        subdistrict: p.subdistrict,
        latitude: p.latitude,
        longitude: p.longitude,
        googleMapsUrl: p.google_maps_url || null,
        yearCompleted: p.year_completed,
        totalUnits: p.total_units,
        description: p.description as PublicProject["description"],
        imageUrl: getPublicImageUrl(coverImage) || null,
        galleryUrls: (Array.isArray(p.gallery_urls) ? p.gallery_urls : []).map((url: any) => getPublicImageUrl(String(url))).filter(Boolean),
        facilities: (Array.isArray(p.facilities) ? p.facilities : []) as any[],
        nearestStationCode: p.nearest_station_code,
        nearestStationDistance: p.nearest_station_distance,
        seoTitle: p.seo_title as PublicProject["seoTitle"],
        seoDescription: p.seo_description as PublicProject["seoDescription"],
        propertyCount,
        priceMin,
        priceMax,
        rentalMin,
        rentalMax,
        popularArea: stat ? stat.primary_popular_area : null,
        popularAreaEn: areaI18n?.en || null,
        popularAreaCn: areaI18n?.cn || null,
        popularAreaRu: areaI18n?.ru || null,
        sortOrder: p.sort_order ?? 0,
      };
    },
    ["public-project-by-slug-v4", slug],
    { revalidate: 31536000, tags: ["project-detail", `project-${slug}`, "public-data"] }
  )();
}

/**
 * Get properties inside a specific project
 */
export async function getPropertiesInProject(
  projectId: string,
  filters?: {
    listing_type?: string;
    property_type?: string;
    limit?: number;
    offset?: number;
    projectSlug?: string;
  }
): Promise<{ properties: PublicPropertyNearStation[]; total: number }> {
  const { projectSlug, ...queryFilters } = filters || {};
  const cacheTags = Array.from(
    new Set([
      "project-detail",
      `project-id-${projectId}`,
      ...(projectSlug ? [`project-${projectSlug}`] : []),
      "public-data",
    ])
  );
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();
      const limit = queryFilters.limit || 12;
      const offset = queryFilters.offset || 0;

      const { data, error, count } = await queryPublicPropertiesView<any[]>((viewName) => {
        let query = (supabase.from(viewName) as any)
          .select(
            "id, slug, title, title_en, title_cn, title_ru, price, rental_price, original_price, original_rental_price, price_per_sqm, rent_price_per_sqm, land_size_sqwah, bedrooms, bathrooms, size_sqm, property_type, listing_type, status, district, province, popular_area, popular_area_en, popular_area_cn, popular_area_ru, near_transit, transit_station_name, transit_station_name_en, transit_station_name_cn, transit_station_name_ru, transit_type, transit_distance_meters, nearby_transits, is_hot_deal, is_featured, currency, is_fully_furnished, is_pet_friendly, verified, created_at, updated_at, min_contract_months",
            { count: "exact" }
          )
          .eq("project_id", projectId)
          .eq("status_int", 1)
          .is("deleted_at", null);

        if (queryFilters.listing_type && queryFilters.listing_type !== "ALL") {
          query = query.eq("listing_type", queryFilters.listing_type);
        }
        if (queryFilters.property_type && queryFilters.property_type !== "ALL") {
          query = query.eq("property_type", queryFilters.property_type);
        }

        return query
          .order("is_featured", { ascending: false })
          .order("is_hot_deal", { ascending: false })
          .order("created_at", { ascending: false })
          .range(offset, offset + limit - 1);
      });

      if (error) {
        console.error("Error fetching properties in project:", error.message);
        return { properties: [], total: 0 };
      }

      const rows = data || [];
      const coverMap = new Map<string, string>();
      if (rows.length > 0) {
        const ids = rows.map((p: any) => p.id);
        const { data: mediaRows } = await supabase
          .from("property_media_v3")
          .select("property_id, url, storage_path, is_cover, sort_order")
          .in("property_id", ids)
          .or("is_cover.eq.true,sort_order.lte.1")
          .order("is_cover", { ascending: false })
          .order("sort_order", { ascending: true });
        for (const m of mediaRows || []) {
          if (m.property_id && !coverMap.has(m.property_id)) {
            const url = getPublicImageUrl(m.url || m.storage_path);
            if (url) coverMap.set(m.property_id, url);
          }
        }
      }

      return {
        properties: rows.map((p: any) => ({
          ...p,
          image_url: coverMap.get(p.id) || null,
        })) as unknown as PublicPropertyNearStation[],
        total: count || 0,
      };
    },
    ["public-properties-in-project-v2", projectId, JSON.stringify(queryFilters)],
    { revalidate: 86400, tags: cacheTags }
  )();
}

/**
 * Get all active project slugs for generateStaticParams()
 */
export async function getAllProjectSlugs(): Promise<string[]> {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();

      const { data, error } = await supabase
        .from("projects")
        .select("slug")
        .eq("is_active", true);

      if (error || !data) {
        console.error("Error fetching project slugs:", error?.message);
        return [];
      }

      return data.map((p: { slug: string }) => p.slug);
    },
    ["all-project-slugs-v1"],
    { revalidate: 31536000, tags: ["projects", "project-slugs", "public-data"] }
  )();
}

/**
 * Fetch projects near/related to this project (e.g. in the same district/province)
 */
export async function getRelatedProjects(
  projectId: string,
  district: string | null,
  province: string | null,
  limit = 4,
  popularArea?: string | null
): Promise<PublicProject[]> {
  const allProjects = await getPublicProjectsForDiscovery();
  
  // 1. Filter out the current project
  let pool = allProjects.filter(p => p.id !== projectId);

  const normProvince = province?.trim().toLowerCase();
  if (normProvince) {
    // Keep strictly within same province (Bangkok stays in Bangkok/vicinity, Phuket stays in Phuket)
    const bangkokMetro = ["กรุงเทพมหานคร", "สมุทรปราการ", "นนทบุรี", "ปทุมธานี", "bangkok"];
    if (bangkokMetro.includes(normProvince)) {
      pool = pool.filter(p => p.province && bangkokMetro.includes(p.province.trim().toLowerCase()));
    } else {
      pool = pool.filter(p => p.province && p.province.trim().toLowerCase() === normProvince);
    }
  }

  const collected: PublicProject[] = [];
  const seenIds = new Set<string>();

  // 2. Try to find projects in the same popular area
  if (popularArea) {
    const areaLower = popularArea.trim().toLowerCase();
    pool.forEach(p => {
      const matchName = (p.name?.th || "").toLowerCase().includes(areaLower) ||
        (p.name?.en || "").toLowerCase().includes(areaLower);
      const matchDistrict = (p.district || "").toLowerCase().includes(areaLower) ||
        (p.subdistrict || "").toLowerCase().includes(areaLower);
      if (matchName || matchDistrict) {
        if (!seenIds.has(p.id) && collected.length < limit) {
          seenIds.add(p.id);
          collected.push(p);
        }
      }
    });
  }
  
  // 3. Try to find projects in the same district
  if (collected.length < limit && district) {
    pool.forEach(p => {
      if (p.district === district && !seenIds.has(p.id) && collected.length < limit) {
        seenIds.add(p.id);
        collected.push(p);
      }
    });
  }
  
  // 4. Fill with remaining projects in the same pool (strictly same province)
  if (collected.length < limit) {
    pool.forEach(p => {
      if (!seenIds.has(p.id) && collected.length < limit) {
        seenIds.add(p.id);
        collected.push(p);
      }
    });
  }
  
  return collected.slice(0, limit);
}
