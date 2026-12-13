"use server";
import { createClient, createPublicClient } from "@/lib/supabase/server";
import { unstable_cache } from "next/cache";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { getDistrictName, getSubdistrictName } from "@/lib/utils/provinces";
import { AREA_PARENT_MAP } from "@/lib/utils/area-hierarchy";

export type PopularAreaItem = {
  key: string;
  name: string; // Compatibility with legacy code
  popular_area: string;
  popular_area_en: string | null;
  popular_area_cn: string | null;
  popular_area_ru: string | null;
  province: string;
  count: number;
  cover: string | null;
  name_en?: string | null; // Compatibility
  name_cn?: string | null; // Compatibility
  name_ru?: string | null; // Compatibility
  slug: string;
};

/**
 * [S-Tier] Cached Data Fetcher for Public Provinces
 * Reduces database load for the landing page.
 */
export const getPublicProvincesAction = unstable_cache(
  async () => {
    try {
      const client = createPublicClient();
      const rpcRes =
        typeof (client as any).rpc === "function"
          ? await (client as any).rpc("get_public_province_counts")
          : { data: null, error: { message: "rpc unavailable" } };

      let uniqueThai: string[] = [];
      if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
        uniqueThai = rpcRes.data
          .map((p: any) => p?.province)
          .filter((v: unknown): v is string => typeof v === "string" && v.length > 0);
      } else {
        const { data: provData } = await client
          .from("properties_details")
          .select("province:address_info->>province")
          .not("address_info->>province", "is", null);

        uniqueThai = Array.from(
          new Set((provData || []).map((p: any) => p.province).filter(Boolean)),
        ) as string[];
      }

      const displayMap: Record<string, string> = {
        กรุงเทพมหานคร: "Bangkok",
        ภูเก็ต: "Phuket",
        เชียงใหม่: "Chiang Mai",
        ชลบุรี: "Chonburi",
      };

      return uniqueThai.map((name) => ({
        id: name as string,
        display: displayMap[name as string] || (name as string),
      }));
    } catch (e) {
      console.error("getPublicProvincesAction error:", e);
      return [];
    }
  },
  ["public-provinces-list-v6"],
  { revalidate: 31536000, tags: ["provinces", "popular-areas", "public-data"] }
);

/**
 * [S-Tier] Highly Optimized Popular Areas Fetcher
 * - Supports both Public (Optimized) and Admin (Full List) modes
 * - Dual-layer filtering and sorting
 * [OPTIMIZED: ปรับมาดึงผ่าน Materialized View สรุปย่านยอดนิยม เพื่อเซฟ Egress เหลือใกล้ 0%]
 */
export const getPopularAreasAction = unstable_cache(
  async (params?: string | { onlyActive?: boolean; province?: string }): Promise<any> => {
    try {
      const client = createPublicClient();
      
      // Parse params
      const onlyActive = typeof params === "object" ? params.onlyActive !== false : true;
      const province = typeof params === "string" ? params : params?.province;

      // 🛡️ Admin Mode: Just return strings of all area names (Unoptimized but complete)
      if (!onlyActive) {
        let query = client.from("popular_areas_v3").select("name, province").order("name->>'th'");
        if (province) {
          const bangkokMetro = [
            "กรุงเทพมหานคร",
            "สมุทรปราการ",
            "นนทบุรี",
            "ปทุมธานี",
            "สมุทรสาคร",
            "นครปฐม",
          ];
          if (bangkokMetro.includes(province)) {
            query = query.in("province", bangkokMetro);
          } else {
            query = query.eq("province", province);
          }
        }
        const { data } = await query;
        const seen = new Set<string>();
        const uniqueAreas: string[] = [];
        for (const item of (data || []) as { name: unknown }[]) {
          let rawName = "";
          if (typeof item.name === "string") {
            rawName = item.name;
          } else if (item.name && typeof item.name === "object" && !Array.isArray(item.name)) {
            const nameObj = item.name as Record<string, unknown>;
            const candidate = nameObj.th ?? nameObj.en ?? nameObj.default;
            if (typeof candidate === "string") {
              rawName = candidate;
            }
          }
          const trimmed = rawName.trim();
          if (!trimmed) continue;
          const key = trimmed.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          uniqueAreas.push(trimmed);
        }
        return uniqueAreas;
      }

      // 🚀 Public Mode: Full optimization for landing page via Views & Region Mapping
      const bkkVicinity = [
        "กรุงเทพมหานคร",
        "สมุทรปราการ",
        "นนทบุรี",
        "ปทุมธานี",
        "สมุทรสาคร",
        "นครปฐม",
      ];
      const provinceMap: Record<string, string[]> = {
        Bangkok: bkkVicinity,
        กรุงเทพมหานคร: bkkVicinity,
        นนทบุรี: bkkVicinity,
        สมุทรปราการ: bkkVicinity,
        ปทุมธานี: bkkVicinity,
        สมุทรสาคร: bkkVicinity,
        นครปฐม: bkkVicinity,
        Phuket: ["ภูเก็ต", "Phuket"],
        ภูเก็ต: ["ภูเก็ต", "Phuket"],
      };

      // 1. Lightweight SQL RPC aggregating area counts & cover images inside Postgres (~30-50 rows instead of full-table scans)
      const targetProvinces = (province && provinceMap[province])
        ? provinceMap[province]
        : (province ? [province] : bkkVicinity);
      const targetProvinceSet = new Set(targetProvinces);

      const areaCounts = new Map<string, number>();
      const areaCoverMap = new Map<string, string>();
      const coverByPropId = new Map<string, string>();
      let propRows: any[] | null = null;

      const areaStatsRes =
        typeof (client as any).rpc === "function"
          ? await (client as any).rpc("get_public_area_stats", {
              p_provinces: targetProvinces.length > 0 ? targetProvinces : null,
            })
          : { data: null, error: { message: "rpc unavailable" } };

      if (!areaStatsRes?.error && Array.isArray(areaStatsRes?.data)) {
        for (const row of areaStatsRes.data) {
          const area = (row?.popular_area as string)?.trim().toLowerCase();
          if (!area) continue;
          areaCounts.set(area, (areaCounts.get(area) || 0) + (Number(row.property_count) || 0));
          if (row.cover_image && !areaCoverMap.has(area)) {
            areaCoverMap.set(area, row.cover_image);
          }
        }
      } else {
        // Fallback before SQL migration is pushed
        const [{ data: fallbackPropRows, error: propErr }, { data: coverMediaRows }] = await Promise.all([
          client
            .from("properties_core")
            .select("id, created_at, details:properties_details!inner(address_info)")
            .eq("status", 1)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          client
            .from("property_media_v3")
            .select("property_id, url, storage_path")
            .eq("is_cover", true),
        ]);

        propRows = fallbackPropRows;
        if (propErr) {
          console.error("Error fetching active property counts by area:", propErr.message);
        }

        for (const m of (coverMediaRows || []) as any[]) {
          const img = m.url || m.storage_path;
          if (m.property_id && img && !coverByPropId.has(m.property_id)) {
            coverByPropId.set(m.property_id, img);
          }
        }

        for (const r of (propRows || []) as any[]) {
          const details = Array.isArray(r.details) ? r.details[0] : r.details;
          const addr = details?.address_info;
          const prov = (addr?.province as string)?.trim();
          if (targetProvinceSet.size > 0 && (!prov || !targetProvinceSet.has(prov))) continue;
          const area = (addr?.popular_area as string)?.trim().toLowerCase();
          if (area) {
            areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
            const propCover = coverByPropId.get(r.id);
            if (propCover && !areaCoverMap.has(area)) {
              areaCoverMap.set(area, propCover);
            }
          }
        }
      }

      // 2. ดึงข้อมูล Master Data ของย่านยอดนิยม โดยกรองตามเงื่อนไขจังหวัดที่ส่งมาจากหน้าบ้าน
      let areasQuery = client
        .from("popular_areas_v3")
        .select("id, name, slug, image_url, province, is_active")
        .eq("is_active", true);

      if (province && provinceMap[province]) {
        areasQuery = areasQuery.or(`province.in.(${provinceMap[province].join(",")}),province.is.null`);
      } else if (province) {
        areasQuery = areasQuery.or(`province.eq.${province},province.is.null`);
      }

      const { data: areaMaster } = await areasQuery;

      // 3. กรองเอาเฉพาะย่านที่มีจำนวนทรัพย์จริงก่อนเพื่อจัดอันดับหา Top 16 ย่านแรก
      const preMappedAreas = (areaMaster || []).map((area: any) => {
        const areaNameTh = typeof area.name === "string" ? area.name : area.name?.th || "";
        const areaNameEn = typeof area.name === "string" ? null : area.name?.en || null;
        const areaNameCn = typeof area.name === "string" ? null : area.name?.cn || null;
        const areaNameRu = typeof area.name === "string" ? null : area.name?.ru || null;

        const totalCount = areaCounts.get(areaNameTh.trim().toLowerCase()) || 0;

        return {
          id: area.id,
          nameTh: areaNameTh,
          nameEn: areaNameEn,
          nameCn: areaNameCn,
          nameRu: areaNameRu,
          province: area.province || "",
          count: totalCount,
          cover: getPublicImageUrl(area.image_url) || null,
          slug: area.slug || encodeURIComponent(areaNameTh),
        };
      });

      // Deduplicate by normalized Thai name (e.g. "บางนา" in กรุงเทพมหานคร vs สมุทรปราการ)
      // Prefer exact requested province & cleaner canonical slug (without numeric suffix like -1614)
      const dedupedAreaMap = new Map<string, (typeof preMappedAreas)[number]>();
      for (const area of preMappedAreas) {
        if (area.count <= 0) continue;
        const key = area.nameTh.trim().toLowerCase();
        if (!key) continue;
        const existing = dedupedAreaMap.get(key);
        if (!existing) {
          dedupedAreaMap.set(key, area);
          continue;
        }
        const existingHasNumericSlug = /-\d+$/.test(existing.slug || "");
        const currentHasNumericSlug = /-\d+$/.test(area.slug || "");
        const currentMatchesProv = province && area.province === province;
        const existingMatchesProv = province && existing.province === province;
        if (
          (currentMatchesProv && !existingMatchesProv) ||
          (existingHasNumericSlug && !currentHasNumericSlug) ||
          (!existing.cover && area.cover && existingMatchesProv === currentMatchesProv)
        ) {
          dedupedAreaMap.set(key, area);
        }
      }

      // คัดเลือกเฉพาะ Top 16 ย่านที่มีจำนวนทรัพย์จริงสูงสุด (ไม่ซ้ำชื่อ)
      let top16Areas = Array.from(dedupedAreaMap.values())
        .sort((a: any, b: any) => b.count - a.count)
        .slice(0, 16);

      // 🛡️ Fallback: หากจังหวัดนั้นไม่มี popular_area ที่ตั้งค่าไว้ ให้ดึง เขต/แขวง (district/subdistrict) จาก propRows ที่ดึงมาแล้ว (0 extra DB query)
      if (top16Areas.length === 0 && province && propRows && propRows.length > 0) {
        const areaCountMap = new Map<string, { count: number; cover?: string; district?: string }>();

        for (const r of propRows as any[]) {
          const details = Array.isArray(r.details) ? r.details[0] : r.details;
          const addr = details?.address_info;
          const prov = (addr?.province as string)?.trim();
          if (!prov || !targetProvinceSet.has(prov)) continue;

          const areaName = ((addr?.subdistrict as string) || (addr?.district as string) || "").trim();
          if (!areaName) continue;

          const propCover = coverByPropId.get(r.id);
          const existing = areaCountMap.get(areaName);
          if (existing) {
            existing.count += 1;
            if (!existing.cover && propCover) existing.cover = propCover;
          } else {
            areaCountMap.set(areaName, {
              count: 1,
              cover: propCover || undefined,
              district: (addr?.district as string) || undefined,
            });
          }
        }

        const fallbackList = Array.from(areaCountMap.entries()).map(([name, data]) => {
          const cleanName = name.replace(/^(เขต|อำเภอ|อ\.|แขวง|ตำบล|ต\.)/, "").trim();
          const translatedEn = getDistrictName(cleanName, "en") || getSubdistrictName(cleanName, "en");
          const translatedCn = getDistrictName(cleanName, "cn") || getSubdistrictName(cleanName, "cn");
          const translatedRu = getDistrictName(cleanName, "ru") || getSubdistrictName(cleanName, "ru");

          return {
            id: name,
            nameTh: name,
            nameEn: translatedEn !== cleanName ? translatedEn : null,
            nameCn: translatedCn !== cleanName ? translatedCn : null,
            nameRu: translatedRu !== cleanName ? translatedRu : null,
            province: province,
            count: data.count,
            cover: data.cover || null,
            slug: encodeURIComponent(name),
          };
        });

        top16Areas = fallbackList
          .sort((a, b) => b.count - a.count)
          .slice(0, 16);
      }

      if (top16Areas.length === 0) return [];

      // 4. แมปข้อมูลย่านกลับคืนให้ผู้ใช้งานหน้าบ้านครบทุกชุด (ใช้รูปทรัพย์จริงล่าสุดในย่านนั้นก่อน ถ้าไม่มีค่อย fallback ไปรูป Master)
      return top16Areas.map((area: any) => {
        const propertyCover = areaCoverMap.get(area.nameTh.trim().toLowerCase()) || null;
        const coverImage = propertyCover || area.cover || null;

        return {
          key: `${area.nameTh}__${area.province}`,
          name: area.nameTh, // Legacy Support
          popular_area: area.nameTh,
          popular_area_en: area.nameEn,
          popular_area_cn: area.nameCn,
          popular_area_ru: area.nameRu,
          name_en: area.nameEn, // Legacy Support
          name_cn: area.nameCn, // Legacy Support
          name_ru: area.nameRu, // Legacy Support
          province: area.province,
          count: area.count,
          cover: getPublicImageUrl(coverImage) || null,
          slug: area.slug,
        };
      });

    } catch (e) {
      console.error("getPopularAreasAction error via View:", e);
      return [];
    }
  },
  ["popular-areas-cache-v16"],
  { revalidate: 31536000, tags: ["popular-areas", "public-data"] }
);

export type DynamicSuggestionItem = {
  text: string;
  type: "landmark" | "transit" | "area" | "feature";
  label: string;
  slug?: string;
  transitType?: string;
  count?: number;
  saleCount?: number;
  rentCount?: number;
  translations?: {
    th?: string;
    en?: string;
    cn?: string;
    ru?: string;
  };
};

/**
 * [S-Tier] Fetch all active search suggestions dynamically from master data,
 * nearby places saved in Step 3 (projects/properties), stations, and popular areas with full i18n support.
 */
export const getDynamicSearchSuggestionsAction = unstable_cache(
  async (): Promise<DynamicSuggestionItem[]> => {
    const client = createPublicClient();

    // 1. Direct projection on properties_core + properties_details (~6x faster than public.properties view)
    const { data: activeCoreRows, error: propErr } = await client
      .from("properties_core")
      .select("project_id, property_type, sale_price, rent_price, details:properties_details(address_info, transit_info)")
      .eq("status", 1)
      .is("deleted_at", null);

    if (propErr || !activeCoreRows) {
      // Throw inside unstable_cache so Next.js never caches an empty suggestion list for 1 year on transient DB errors
      throw new Error(`getDynamicSearchSuggestionsAction failed: ${propErr?.message || "no data"}`);
    }

    type CountBucket = { total: number; sale: number; rent: number };
    const bumpBucket = (
      map: Map<string, CountBucket>,
      key: string,
      hasSale: boolean,
      hasRent: boolean,
    ) => {
      const k = key.trim().toLowerCase();
      if (!k) return;
      const cur = map.get(k) || { total: 0, sale: 0, rent: 0 };
      cur.total += 1;
      if (hasSale) cur.sale += 1;
      if (hasRent) cur.rent += 1;
      map.set(k, cur);
    };

    const projectCounts = new Map<string, CountBucket>();
    const areaCounts = new Map<string, CountBucket>();
    const transitCounts = new Map<string, CountBucket>();
    const landmarkCounts = new Map<string, CountBucket>();
    const landmarkMeta = new Map<string, { th: string; en: string }>();

    const activeProps = (activeCoreRows as any[]).map((row) => {
      const details = Array.isArray(row.details) ? row.details[0] : row.details;
      const addr = details?.address_info;
      const transit = details?.transit_info;
      const rawPlaces = transit?.places || transit?.nearby_places;
      const rawTransits: any[] = Array.isArray(transit?.transits)
        ? transit.transits
        : Array.isArray(transit?.nearby_transits)
          ? transit.nearby_transits
          : [];
      const nearbyTransits =
        rawTransits.length > 0
          ? rawTransits
          : transit?.transit_station_name
            ? [transit.transit_station_name]
            : [];

      const projectId = (row.project_id as string | null) || null;
      const popularArea = (addr?.popular_area as string | null) || null;
      const hasSale = Number(row.sale_price) > 0;
      const hasRent = Number(row.rent_price) > 0;

      if (projectId) bumpBucket(projectCounts, projectId, hasSale, hasRent);
      if (popularArea) bumpBucket(areaCounts, popularArea, hasSale, hasRent);

      // Count nearby landmarks (สถานที่ใกล้เคียง) from property details
      if (Array.isArray(rawPlaces)) {
        const seenPlacesForProp = new Set<string>();
        for (const place of rawPlaces) {
          const rawTh =
            typeof place === "string"
              ? place
              : place?.name_th || (typeof place?.name === "string" ? place.name : place?.name?.th) || place?.title || "";
          const rawEn =
            typeof place === "object"
              ? place?.name_en || (typeof place?.name === "object" ? place.name?.en : "") || rawTh
              : rawTh;
          const cleanTh = String(rawTh || "").replace(/^(ใกล้|near)\s*/i, "").trim();
          const cleanEn = String(rawEn || cleanTh).replace(/^(ใกล้|near)\s*/i, "").trim();
          if (!cleanTh || cleanTh.length < 3 || cleanTh.length > 60) continue;
          // Skip transit stations already handled by nearby_transits
          if (/^(BTS|MRT|ARL|SRT|BRT)\b/i.test(cleanTh)) continue;
          const pKey = cleanTh.toLowerCase().replace(/\s+/g, "");
          if (!seenPlacesForProp.has(pKey)) {
            seenPlacesForProp.add(pKey);
            bumpBucket(landmarkCounts, pKey, hasSale, hasRent);
            if (!landmarkMeta.has(pKey)) {
              landmarkMeta.set(pKey, { th: cleanTh, en: cleanEn || cleanTh });
            }
          }
        }
      }

      return {
        project_id: projectId,
        popular_area: popularArea,
        nearby_transits: nearbyTransits,
        property_type: row.property_type,
        hasSale,
        hasRent,
      };
    });

      const activeProjectIds = Array.from(
        new Set(activeProps.map((p) => p.project_id).filter((id): id is string => typeof id === "string" && id.length > 0))
      );
      const activeAreaNames = new Set(
        activeProps.map((p) => p.popular_area).filter((a): a is string => typeof a === "string" && a.length > 0)
      );

      // 2. Fetch Projects for ONLY projects that have active properties
      let projectsData: any[] = [];
      if (activeProjectIds.length > 0) {
        const { data: pData } = await client
          .from("projects")
          .select("id, name, slug, developer, district, province")
          .in("id", activeProjectIds);
        if (pData) projectsData = pData;
      }

      // 3. Fetch Master Stations (lean JSON path projection — ~45 KB instead of 940 KB full SEO metadata)
      const { data: masterStations } = await client
        .from("ref_master_data")
        .select("code, label, slug:metadata->>slug, transit_type:metadata->>transit_type")
        .eq("type", "TRANSIT_STATION")
        .eq("is_active", true);

      type MasterStationInfo = {
        label: { th?: string; en?: string; cn?: string; ru?: string };
        transitType: string;
        slug: string;
      };
      const stationMap = new Map<string, MasterStationInfo>();
      (masterStations as any[] | null)?.forEach((s) => {
        const l = (s.label as any) || {};
        const transitType = String(s.transit_type || "").toUpperCase();
        const rawSlug =
          (typeof s.slug === "string" && s.slug.trim()) ||
          String(s.code || "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
        const info: MasterStationInfo = { label: l, transitType, slug: rawSlug };

        const registerKey = (k: string) => {
          const clean = k.trim().toLowerCase();
          if (clean && !stationMap.has(clean)) stationMap.set(clean, info);
        };

        if (l?.th && typeof l.th === "string") {
          const fullTh = l.th.trim();
          registerKey(fullTh);
          const baseTh = fullTh.replace(/\s*\([^)]*\)/g, "").trim();
          if (baseTh) {
            registerKey(baseTh);
            if (transitType) registerKey(`${transitType} ${baseTh}`);
          }
        }
        if (l?.en && typeof l.en === "string") {
          const fullEn = l.en.trim();
          registerKey(fullEn);
          const baseEn = fullEn.replace(/\s*\([^)]*\)/g, "").trim();
          if (baseEn) {
            registerKey(baseEn);
            if (transitType) registerKey(`${transitType} ${baseEn}`);
          }
        }
      });

      // 4. Fetch Popular Areas metadata with full multilingual names
      const { data: areasData } = await client
        .from("popular_areas_v3")
        .select("name, name_th, name_en, name_cn, name_ru")
        .eq("is_active", true);

      const itemsSet = new Map<string, DynamicSuggestionItem>();

      // Add Projects that actually have active properties (1 suggestion item per unique project)
      if (projectsData) {
        for (const proj of projectsData) {
          if (proj.name) {
            const names = proj.name as any;
            const th = (typeof names === "string" ? names : names?.th || names?.en || "").trim();
            const en = (typeof names === "object" ? names?.en || names?.th : names || "").trim();
            const cn = (typeof names === "object" ? names?.cn || names?.en || names?.th : names || "").trim();
            const ru = (typeof names === "object" ? names?.ru || names?.en || names?.th : names || "").trim();

            const primaryText = th || en;
            if (primaryText) {
              const projectKey = (proj.id || primaryText).toLowerCase();
              const counts = proj.id ? projectCounts.get(String(proj.id).toLowerCase()) : undefined;
              itemsSet.set(`project-${projectKey}`, {
                text: primaryText,
                type: "area",
                label: "โครงการ",
                ...(proj.slug ? { slug: String(proj.slug) } : {}),
                ...(counts ? { count: counts.total, saleCount: counts.sale, rentCount: counts.rent } : {}),
                translations: { th: th || primaryText, en: en || primaryText, cn, ru },
              });
            }
          }
        }
      }

      // Add Transit Stations that exist in active properties (with official transitType, slug & unit counts)
      const TRANSIT_PREFIX_MAP: Record<string, string> = {
        BTS: "BTS",
        GOLD: "BTS",
        MRT: "MRT",
        MRT_PURPLE: "MRT",
        MRT_YELLOW: "MRT",
        MRT_PINK: "MRT",
        MRT_ORANGE: "MRT",
        ARL: "ARL",
        SRT_RED: "SRT",
        BRT: "BRT",
      };
      const TRANSIT_LINE_LABEL_MAP: Record<string, string> = {
        BTS: "รถไฟฟ้า BTS",
        GOLD: "รถไฟฟ้าสายสีทอง",
        MRT: "รถไฟฟ้า MRT",
        MRT_PURPLE: "MRT สายสีม่วง",
        MRT_YELLOW: "MRT สายสีเหลือง",
        MRT_PINK: "MRT สายสีชมพู",
        MRT_ORANGE: "MRT สายสีส้ม",
        ARL: "แอร์พอร์ต เรลลิงก์",
        SRT_RED: "รถไฟฟ้าสายสีแดง",
        BRT: "BRT",
      };
      const withPrefix = (name: string, prefix: string) => {
        const cleaned = name
          .replace(/\s*\((BTS|MRT|ARL|SRT|BRT|สายสีแดง|Red Line)\)\s*$/i, "")
          .trim();
        if (!prefix || !cleaned) return cleaned;
        if (/^(BTS|MRT|ARL|SRT|BRT)\b/i.test(cleaned)) return cleaned;
        return `${prefix} ${cleaned}`;
      };

      activeProps.forEach((p) => {
        if (Array.isArray(p.nearby_transits)) {
          const seenStationsForProp = new Set<string>();
          p.nearby_transits.forEach((t: any) => {
            const rawStation =
              typeof t === "string"
                ? t
                : t?.station_name || t?.name || t?.label?.th || t?.label;
            const rawTransitType =
              typeof t === "object" && t?.type ? String(t.type).toUpperCase().trim() : "";

            if (rawStation && typeof rawStation === "string") {
              const cleanStation = rawStation.replace(/^(ใกล้|near)\s*/i, "").trim();
              if (cleanStation && cleanStation.length < 50) {
                const baseStation = cleanStation
                  .replace(/\s*\([^)]*\)/g, "")
                  .replace(/^(BTS|MRT|ARL|SRT|BRT)\s+/i, "")
                  .trim();

                const master =
                  (rawTransitType
                    ? stationMap.get(`${rawTransitType} ${baseStation}`.toLowerCase())
                    : undefined) ||
                  stationMap.get(cleanStation.toLowerCase()) ||
                  stationMap.get(baseStation.toLowerCase());

                const isExpressway = /ทางด่วน|ทางพิเศษ|มอเตอร์เวย์|วงแหวน|EXPRESSWAY/i.test(
                  `${cleanStation} ${rawTransitType}`,
                );

                const resolvedTransitType =
                  master?.transitType ||
                  rawTransitType ||
                  (/\bARL\b|แอร์พอร์ต/i.test(cleanStation)
                    ? "ARL"
                    : /\bMRT\b/i.test(cleanStation)
                      ? "MRT"
                      : /\bBTS\b/i.test(cleanStation)
                        ? "BTS"
                        : /\bSRT\b|สายสีแดง/i.test(cleanStation)
                          ? "SRT_RED"
                          : /\bBRT\b/i.test(cleanStation)
                            ? "BRT"
                            : "");

                const canonicalKey = (
                  master?.slug ||
                  `${resolvedTransitType || "transit"}:${baseStation || cleanStation}`
                ).toLowerCase();

                if (!seenStationsForProp.has(canonicalKey)) {
                  seenStationsForProp.add(canonicalKey);
                  bumpBucket(transitCounts, canonicalKey, p.hasSale, p.hasRent);
                }

                const prefix = isExpressway ? "" : TRANSIT_PREFIX_MAP[resolvedTransitType] || "";
                const rawTh = master?.label?.th || cleanStation;
                const rawEn =
                  master?.label?.en ||
                  (typeof t === "object" && t?.station_name_en) ||
                  cleanStation;
                const rawCn = master?.label?.cn || rawEn;
                const rawRu = master?.label?.ru || rawEn;

                const th = isExpressway ? rawTh : withPrefix(rawTh, prefix);
                const en = isExpressway ? rawEn : withPrefix(rawEn, prefix);
                const cn = isExpressway ? rawCn : withPrefix(rawCn, prefix);
                const ru = isExpressway ? rawRu : withPrefix(rawRu, prefix);

                const itemType: DynamicSuggestionItem["type"] = isExpressway
                  ? "landmark"
                  : "transit";
                const itemLabel = isExpressway
                  ? "สถานที่ใกล้เคียง"
                  : TRANSIT_LINE_LABEL_MAP[resolvedTransitType] || "สถานีรถไฟฟ้า";

                const counts = transitCounts.get(canonicalKey);
                const stationSlug = !isExpressway
                  ? master?.slug ||
                    (typeof t === "object" && typeof t?.slug === "string" && t.slug.trim()) ||
                    undefined
                  : undefined;

                itemsSet.set(`transit-${canonicalKey}`, {
                  text: th,
                  type: itemType,
                  label: itemLabel,
                  ...(stationSlug ? { slug: stationSlug } : {}),
                  ...(resolvedTransitType && !isExpressway
                    ? { transitType: resolvedTransitType }
                    : {}),
                  ...(counts
                    ? { count: counts.total, saleCount: counts.sale, rentCount: counts.rent }
                    : {}),
                  translations: { th, en, cn, ru },
                });
              }
            }
          });
        }
      });

      // Add Popular Areas that actually have active properties
      if (areasData) {
        for (const area of areasData) {
          const th = (area.name_th || (typeof area.name === "string" ? area.name : (area.name as any)?.th) || "").trim();
          const en = (area.name_en || (typeof area.name === "string" ? area.name : (area.name as any)?.en) || th).trim();
          const cn = (area.name_cn || en).trim();
          const ru = (area.name_ru || en).trim();
          const rawName = typeof area.name === "string" ? area.name : null;

          const hasProperties =
            (th && activeAreaNames.has(th)) ||
            (rawName && activeAreaNames.has(rawName)) ||
            (en && activeAreaNames.has(en));

          if (hasProperties && th) {
            const isChild = Boolean(AREA_PARENT_MAP[th] || (rawName && AREA_PARENT_MAP[rawName]));
            const areaKeys = Array.from(
              new Set([th, rawName, en].filter((v): v is string => Boolean(v && v.trim())).map((v) => v.trim().toLowerCase()))
            );
            const areaBucket = areaKeys.reduce(
              (acc, k) => {
                const b = areaCounts.get(k);
                if (b) {
                  acc.total += b.total;
                  acc.sale += b.sale;
                  acc.rent += b.rent;
                }
                return acc;
              },
              { total: 0, sale: 0, rent: 0 }
            );
            const countFields =
              areaBucket.total > 0
                ? { count: areaBucket.total, saleCount: areaBucket.sale, rentCount: areaBucket.rent }
                : {};

            itemsSet.set(th.toLowerCase(), {
              text: th,
              type: "area",
              label: isChild ? "ทำเลย่อย" : "ย่านยอดนิยม",
              ...countFields,
              translations: { th, en, cn, ru },
            });
          }
        }
      }

      // Add Nearby Landmarks (สถานที่ใกล้เคียงจากรายละเอียดทรัพย์) that have active properties
      for (const [pKey, counts] of landmarkCounts.entries()) {
        const meta = landmarkMeta.get(pKey);
        if (!meta || counts.total <= 0) continue;
        itemsSet.set(`landmark-${pKey}`, {
          text: meta.th,
          type: "landmark",
          label: "สถานที่ใกล้เคียง",
          count: counts.total,
          saleCount: counts.sale,
          rentCount: counts.rent,
          translations: {
            th: meta.th,
            en: meta.en,
            cn: meta.en,
            ru: meta.en,
          },
        });
      }

      // Add Special Features with full multilingual labels
      itemsSet.set("คอนโด เลี้ยงสัตว์ได้", {
        text: "คอนโด เลี้ยงสัตว์ได้",
        type: "feature",
        label: "เงื่อนไขพิเศษ",
        translations: {
          th: "คอนโด เลี้ยงสัตว์ได้",
          en: "Pet Friendly Condo",
          cn: "可养宠物公寓",
          ru: "Дог/Кэт френдли кондо",
        },
      });
      itemsSet.set("คอนโดติดรถไฟฟ้า", {
        text: "คอนโดติดรถไฟฟ้า",
        type: "feature",
        label: "เงื่อนไขพิเศษ",
        translations: {
          th: "คอนโดติดรถไฟฟ้า",
          en: "Condo Near BTS/MRT",
          cn: "轻轨/地铁旁公寓",
          ru: "Кондо рядом с метро",
        },
      });

      return Array.from(itemsSet.values());
  },
  ["dynamic-search-suggestions-v16"],
  { revalidate: 31536000, tags: ["suggestions", "master-data", "projects", "public-data"] }
);

export type PopularAreaLookupRecord = {
  th: string;
  en: string | null;
  cn: string | null;
  ru: string | null;
  slug: string | null;
};

const POPULAR_AREAS_LOOKUP_MEM_TTL_MS = 10 * 60 * 1000; // 10 min in-process shield for Fluid instances
let popularAreasLookupMemCache: {
  data: Record<string, PopularAreaLookupRecord>;
  expiresAt: number;
} | null = null;

/**
 * [S-Tier] Universal Cross-Request Cache for All Popular Areas Lookup
 * Eliminates single-row & repetitive queries by caching full multilingual mapping in memory + Data Cache.
 */
export const getPopularAreasLookupMap = unstable_cache(
  async (): Promise<Record<string, PopularAreaLookupRecord>> => {
    if (
      process.env.NODE_ENV !== "test" &&
      popularAreasLookupMemCache &&
      Date.now() < popularAreasLookupMemCache.expiresAt
    ) {
      return popularAreasLookupMemCache.data;
    }

    try {
      const client = createPublicClient();
      const { data, error } = await client
        .from("popular_areas_v3")
        .select("name, name_th, name_en, name_cn, name_ru, slug")
        .eq("is_active", true);

      if (error) {
        console.error("Error fetching popular_areas_v3 for lookup map:", error);
        return {};
      }

      const lookup: Record<string, PopularAreaLookupRecord> = {};

      (data || []).forEach((item: any) => {
        const th = item.name_th || (typeof item.name === "object" ? item.name?.th : item.name) || "";
        const en = item.name_en || (typeof item.name === "object" ? item.name?.en : null) || null;
        const cn = item.name_cn || (typeof item.name === "object" ? item.name?.cn : null) || null;
        const ru = item.name_ru || (typeof item.name === "object" ? item.name?.ru : null) || null;
        const slug = item.slug || null;

        const record: PopularAreaLookupRecord = { th, en, cn, ru, slug };
        if (th) lookup[th.trim().toLowerCase()] = record;
        if (en) lookup[en.trim().toLowerCase()] = record;
        if (slug) lookup[slug.trim().toLowerCase()] = record;
      });

      popularAreasLookupMemCache = {
        data: lookup,
        expiresAt: Date.now() + POPULAR_AREAS_LOOKUP_MEM_TTL_MS,
      };
      return lookup;
    } catch (e) {
      console.error("getPopularAreasLookupMap error:", e);
      return {};
    }
  },
  ["all-popular-areas-lookup-map-v1"],
  { revalidate: 31536000, tags: ["popular-areas", "area-translations"] }
);

