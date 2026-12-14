import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createClient, createPublicClient } from "@/lib/supabase/server";
import {
  getSafeImages,
  getCoverImage,
  getSafeNearbyPlaces,
  getSafeNearbyTransits,
} from "@/lib/property-hardened-utils";
import { 
  PropertySearchResponse, 
  PropertyFacets,
  FacetRPCParams
} from "@/features/properties/types/search";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { getPopularAreasLookupMap } from "@/features/public/popular-areas";
import {
  detectSearchIntent,
  stripProximityPrefix,
  compactSearchText,
  compactSearchTextNoTones,
  extractNearbyPlaceNames,
} from "../search-config";
import { AREA_PARENT_MAP } from "@/lib/utils/area-hierarchy";
import { isCbdProperty } from "@/lib/property-utils";
import { normalizeProvinceInput } from "@/lib/utils/provinces";
import { parseCoordinatesFromUrlSync } from "@/lib/utils/google-maps-coords";
import {
  queryPublicPropertiesView,
  fetchPropertyImagesBatched,
  fetchPropertyImageCounts,
} from "@/lib/supabase/public-list-view";

// 🚀 Fast Memory Cache for Public Search Facets (1-hour TTL) for zero database egress across search queries
const facetsMemoryCache = new Map<string, { data: any; timestamp: number }>();
const FACETS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// 🧭 1-Year Cached Nearby Places Search Index (Zero Supabase Egress per user search)
type NearbyPlaceIndexEntry = {
  id: string;
  compact: string;
  noTones: string;
};

const getNearbyPlacesSearchIndex = unstable_cache(
  async (): Promise<NearbyPlaceIndexEntry[]> => {
    try {
      const client = createPublicClient();
      const { data, error } = await client
        .from("properties_core")
        .select("id, details:properties_details(transit_info)")
        .eq("status", 1)
        .is("deleted_at", null);

      if (error || !data) return [];

      const entries: NearbyPlaceIndexEntry[] = [];
      for (const row of data as any[]) {
        const details = Array.isArray(row.details) ? row.details[0] : row.details;
        const transit = details?.transit_info;
        const names = extractNearbyPlaceNames(transit?.places || transit?.nearby_places);
        if (names.length === 0) continue;
        const joined = names.join(" ");
        entries.push({
          id: String(row.id),
          compact: compactSearchText(joined),
          noTones: compactSearchTextNoTones(joined),
        });
      }
      return entries;
    } catch (e) {
      console.warn("getNearbyPlacesSearchIndex error:", e);
      return [];
    }
  },
  ["nearby-places-search-index-v2"],
  { revalidate: 31536000, tags: ["properties", "public-data"] }
);

export function invalidateFacetsMemoryCache() {
  facetsMemoryCache.clear();
}

export type PropertyRow = {
  id: string;
  slug: string;
  title: string;
  title_en: string | null;
  title_cn: string | null;
  title_ru: string | null;
  project_id?: string | null;
  project_name?: string | null;
  projects?: {
    name_th?: string | null;
    name_en?: string | null;
  } | null;
  description: string | null;
  description_en: string | null;
  description_cn: string | null;
  description_ru: string | null;
  property_type: string | null;
  price: number | null;
  rental_price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  size_sqm: number | null;
  parking_slots: number | null;
  floor: number | null;
  created_at: string;
  updated_at: string;
  listing_type: "SALE" | "RENT" | "SALE_AND_RENT" | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  address_line1: string | null;
  address_line1_en: string | null;
  address_line1_cn: string | null;
  address_line1_ru: string | null;
  popular_area: string | null;
  popular_area_en?: string | null;
  popular_area_cn?: string | null;
  popular_area_ru?: string | null;
  original_price: number | null;
  original_rental_price: number | null;
  verified: boolean | null;
  min_contract_months: number | null;
  meta_keywords: string[] | null;
  structured_data?: unknown | null;
  near_transit: boolean | null;
  transit_type: string | null;
  transit_station_name: string | null;
  transit_station_name_en: string | null;
  transit_station_name_cn: string | null;
  transit_station_name_ru: string | null;
  transit_distance_meters: number | null;
  google_maps_link: string | null;
  is_fully_furnished: boolean | null;
  is_bare_shell: boolean | null;
  is_pet_friendly: boolean | null;
  is_foreigner_quota: boolean | null;
  is_tax_registered: boolean | null;
  is_hot_deal: boolean | null;
  allow_airbnb: boolean | null;
  meta_data?: Record<string, unknown> | null;
  bumped_at?: string | null;
  amenities: unknown | null;
  nearby_places: unknown | null;
  nearby_transits: unknown | null;
  ai_summary_content: string | null;

  images: Array<{
    url?: string;
    image_url?: string;
    storage_path: string | null;
    is_cover: boolean | null;
    sort_order: number | null;
  }> | null;
  property_images?: Array<{
    image_url: string;
    storage_path: string | null;
    is_cover: boolean | null;
    sort_order: number | null;
  }> | null;
  property_features?: Array<{
    features: {
      id: string;
      name: string;
      name_en: string | null;
      name_cn: string | null;
      name_ru: string | null;
      icon_key: string;
    } | null;
  }> | null;
};

const PUBLIC_LIST_COLUMNS = `
  id, slug, title, title_en, title_cn, title_ru, project_id,
  property_type, price, rental_price, original_price, original_rental_price,
  verified, min_contract_months, bedrooms, meta_keywords, bathrooms,
  size_sqm, land_size_sqwah, parking_slots, floor, created_at, updated_at, display_order_at,
  bumped_at:meta_data->>bumped_at,
  listing_type, popular_area, popular_area_en, popular_area_cn, popular_area_ru, province, district, subdistrict,
  address_line1, address_line1_en,
  is_hot_deal,
  near_transit, transit_type, transit_station_name,
  transit_station_name_en, transit_station_name_cn, transit_station_name_ru, transit_distance_meters,
  nearby_transits,
  google_maps_link, is_fully_furnished, is_bare_shell,
  is_pet_friendly, is_foreigner_quota, is_tax_registered
`;

const PUBLIC_DETAIL_COLUMNS = `
  id, slug, title, title_en, title_cn, title_ru, description, description_en, description_cn, description_ru, project_id,
  property_type, price, rental_price, original_price, original_rental_price,
  verified, min_contract_months, bedrooms, meta_keywords, bathrooms,
  size_sqm, land_size_sqwah, parking_slots, floor, created_at, updated_at,
  listing_type, popular_area, popular_area_en, popular_area_cn, popular_area_ru, province, district, subdistrict,
  address_line1, address_line1_en, address_line1_cn, address_line1_ru,
  nearby_transits, nearby_places, is_hot_deal, transit_info,
  near_transit, transit_type, transit_station_name,
  transit_station_name_en, transit_station_name_cn, transit_station_name_ru, transit_distance_meters,
  nearby_transits,
  google_maps_link, is_fully_furnished, is_bare_shell,
  is_pet_friendly, is_foreigner_quota, is_tax_registered,
  amenities,
  property_images (
    image_url, storage_path, is_cover, sort_order
  ),
  property_features (
    features (id, name, name_en, name_cn, name_ru, icon_key)
  )
`;

function buildLocation(row: PropertyRow) {
  const parts = [
    row.address_line1,
    row.subdistrict,
    row.district,
    row.province,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

export interface GetPropertiesOptions {
  q?: string;
  ids?: string[];
  projectId?: string;
  filter?: "hot_deals" | "all";
  limit?: number;
  province?: string;
  district?: string;
  area?: string;
  popular_area?: string;
  propertyType?: string;
  minPrice?: number;
  maxPrice?: number;
  priceType?: "SALE-RENT" | "SALE" | "RENT";
  listingType?: "SALE" | "RENT" | "SALE_AND_RENT" | "ALL";
  minSize?: number;
  maxSize?: number;
  bedrooms?: number;
  bathrooms?: number;
  nearTrain?: boolean;
  petFriendly?: boolean;
  fullyFurnished?: boolean;
  isForeigner?: boolean;
  companyRegistered?: boolean;
  unitLayout?: string;
  maxContract?: number;
  maxAge?: number;
  allowAirbnb?: boolean;
  luxuryVilla?: boolean;
  cbd?: boolean;
  transitStation?: string;
  includeFacets?: boolean;
  compact?: boolean;
  sort?: "NEWEST" | "BEST_VALUE" | "PRICE_ASC" | "PRICE_DESC" | "AREA_ASC" | "AREA_DESC";
}


function serializeCacheOptions(options: GetPropertiesOptions): string {
  const normalized: Record<string, unknown> = {};
  for (const key of Object.keys(options).sort()) {
    const val = (options as Record<string, unknown>)[key];
    if (val !== undefined) {
      normalized[key] = Array.isArray(val) ? [...val].sort() : val;
    }
  }
  return JSON.stringify(normalized);
}

export async function fetchPublicPropertiesUncached(options: GetPropertiesOptions = {}) {
        const supabase = createPublicClient();
        const normalizedProvince = normalizeProvinceInput(options.province);
        const effectiveProvince = (normalizedProvince && normalizedProvince !== "ALL") ? normalizedProvince : undefined;

        const selectColumns = (options.ids && options.ids.length > 0 && !options.compact) ? PUBLIC_DETAIL_COLUMNS : PUBLIC_LIST_COLUMNS;
        const targetArea = options.area || options.popular_area;
        const itemsPerPage = Math.min(options.limit || 12, 100);
        const effectiveSort = options.sort || "NEWEST";

        const buildFilteredViewQuery = async (viewName: string) => {
          // Filter by indexed `status_int = 1` (matches partial B-Tree indexes WHERE status = 1 AND deleted_at IS NULL)
          // instead of computed CASE column `status = 'ACTIVE'` which forces full table scans and 57014 timeouts.
          let query = (supabase.from(viewName) as any)
            .select(selectColumns)
            .eq("status_int", 1)
            .is("deleted_at", null);

          if (options.ids && options.ids.length > 0)
            query = query.in("id", options.ids);
          
          if (options.filter === "hot_deals" || (options.filter as string) === "hot_deal")
            query = query.eq("is_hot_deal", true);

          if (effectiveProvince) {
            query = query.eq("province", effectiveProvince);
          }

          if (options.projectId) {
            query = query.eq("project_id", options.projectId);
          }

          if (options.district) {
            query = query.ilike("district", `%${options.district}%`);
          }
          if (targetArea && targetArea !== "ALL") {
          const rawTokens = targetArea.split(",").map((s: string) => s.trim()).filter(Boolean);
          const expandedTokens = new Set<string>();
          rawTokens.forEach((tok: string) => {
            expandedTokens.add(tok);
            // If tok is a parent, find any known child areas
            Object.entries(AREA_PARENT_MAP).forEach(([childName, parentName]) => {
              if (parentName.toLowerCase() === tok.toLowerCase()) {
                expandedTokens.add(childName);
              }
            });
          });
          const areaTokens = Array.from(expandedTokens);
          if (areaTokens.length === 1) {
            const single = areaTokens[0];
            query = query.or(`subdistrict.ilike.%${single}%,popular_area.ilike.%${single}%,popular_area_en.ilike.%${single}%,popular_area_cn.ilike.%${single}%,popular_area_ru.ilike.%${single}%`);
          } else if (areaTokens.length > 1) {
            const orConditions = areaTokens.flatMap((t: string) => [
              `subdistrict.ilike.%${t}%`,
              `popular_area.ilike.%${t}%`,
              `popular_area_en.ilike.%${t}%`,
              `popular_area_cn.ilike.%${t}%`,
              `popular_area_ru.ilike.%${t}%`
            ]);
            query = query.or(orConditions.join(","));
          }
        }

        if (options.propertyType && options.propertyType !== "ALL") {
          if (options.propertyType.includes(",")) {
            query = query.in("property_type", options.propertyType.split(","));
          } else {
            query = query.eq("property_type", options.propertyType);
          }
        }

        if (options.luxuryVilla) {
          query = query.or('and(property_type.in.(VILLA,POOL_VILLA),or(price.gt.0,rental_price.gt.0)),and(property_type.eq.HOUSE,price.gte.8000000)');
        }

        if (options.cbd) {
          query = query.or('amenities->>is_cbd.eq.true,popular_area.in.("สุขุมวิท","สาทร","สีลม","ทองหล่อ","พร้อมพงษ์","พระราม 9","เพลินจิต","ชิดลม - เพลินจิต","ชิดลม","อโศก","เอกมัย","วิทยุ","หลังสวน - ลุมพินี","หลังสวน","ลุมพินี","ราชดำริ","นานา","ช่องนนทรี","ศาลาแดง","สุรศักดิ์","รัชดา","รัชดาภิเษก")');
        }

        if (options.listingType && options.listingType !== "ALL") {
          if (options.listingType === "SALE")
            query = query.in("listing_type", ["SALE", "SALE_AND_RENT"]);
          else if (options.listingType === "RENT")
            query = query.in("listing_type", ["RENT", "SALE_AND_RENT"]);
          else if (options.listingType === "SALE_AND_RENT")
            query = query.eq("listing_type", "SALE_AND_RENT");
        }

        const effectivePriceType = options.priceType || options.listingType;
        if (options.minPrice || options.maxPrice) {
          const min = Number(options.minPrice) || 0;
          const max = Number(options.maxPrice) || 2000000000;
          if (effectivePriceType === "RENT") {
            query = query
              .neq("listing_type", "SALE")
              .gt("rental_price", 0)
              .gte("rental_price", min)
              .lte("rental_price", max);
          } else if (effectivePriceType === "SALE") {
            query = query
              .neq("listing_type", "RENT")
              .gt("price", 0)
              .gte("price", min)
              .lte("price", max);
          } else {
            query = query.or(
              `and(listing_type.neq.RENT,price.gt.0,price.gte.${min},price.lte.${max}),and(listing_type.neq.SALE,rental_price.gt.0,rental_price.gte.${min},rental_price.lte.${max})`
            );
          }
        }

        if (options.minSize || options.maxSize) {
          const minS = Number(options.minSize) || 0;
          const maxS = Number(options.maxSize) || 100000;
          query = query.gte("size_sqm", minS).lte("size_sqm", maxS);
        }

        if (options.nearTrain) query = query.eq("near_transit", true);
        if (options.petFriendly) query = query.eq("is_pet_friendly", true);
        if (options.fullyFurnished) query = query.eq("is_fully_furnished", true);
        if (options.isForeigner) query = query.eq("is_foreigner_quota", true);
        if (options.companyRegistered) query = query.eq("is_tax_registered", true);
        if (options.allowAirbnb) query = query.eq("amenities->>allow_airbnb" as any, "true");
        if (options.unitLayout && options.unitLayout !== "ALL") {
          query = query.eq("amenities->>unit_layout" as any, options.unitLayout.toUpperCase());
        }
        if (options.maxContract && options.maxContract > 0) {
          query = query.in("listing_type", ["RENT", "SALE_AND_RENT"]);
          if (options.maxContract < 12) {
            query = query
              .gt("min_contract_months", 0)
              .lte("min_contract_months", options.maxContract);
          } else if (options.maxContract === 24) {
            query = query
              .gt("min_contract_months", 12)
              .lte("min_contract_months", 24);
          } else if (options.maxContract >= 36) {
            query = query.gt("min_contract_months", 24);
          } else {
            query = query.or(
              `min_contract_months.is.null,min_contract_months.lte.${options.maxContract}`
            );
          }
        }
        if (options.maxAge && options.maxAge > 0) {
          const cutoffIso = new Date(Date.now() - options.maxAge * 24 * 60 * 60 * 1000).toISOString();
          query = query.gte("updated_at", cutoffIso);
        }

        if (options.transitStation) {
          const stationTokens = options.transitStation
            .replace(/"/g, "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          const orClauses: string[] = [];
          for (const token of stationTokens) {
            const [stationName, stationType] = token.split("|");
            if (!stationName) continue;
            const fields = ["station_name", "station_name_en", "station_name_cn", "station_name_ru"];
            for (const f of fields) {
              const payload = stationType
                ? `[{"${f}":"${stationName}","type":"${stationType}"}]`
                : `[{"${f}":"${stationName}"}]`;
              orClauses.push(`nearby_transits.cs."${payload.replace(/"/g, '\\"')}"`);
            }
          }
          if (orClauses.length > 0) {
            query = query.or(orClauses.join(","));
          }
        }

        if (options.q) {
          const rawSearchTerm = stripProximityPrefix(options.q.trim());
          const rawTokens = rawSearchTerm.split(/\s+/).filter(t => t.length > 0);

          // [Diamond-Tier] Unified Intent Detection FIRST so category/deal/spec words (e.g. "คอนโด เช่า")
          // are separated from the actual location/landmark query (e.g. "ใกล้เซ็นทรัลลาดพร้าว").
          const {
            targetCategories, targetListing, targetBeds,
            targetBaths, targetMinSize, targetLandSize, isSearchingPool, remainingTokens
          } = detectSearchIntent(rawTokens);

          if (targetListing === "SALE") query = query.in("listing_type", ["SALE", "SALE_AND_RENT"]);
          else if (targetListing === "RENT") query = query.in("listing_type", ["RENT", "SALE_AND_RENT"]);
          else if (targetListing === "SALE_AND_RENT") query = query.eq("listing_type", "SALE_AND_RENT");

          if (targetCategories.length > 0) {
            if (targetCategories.includes("OFFICE_BUILDING") || targetCategories.includes("COMMERCIAL_BUILDING")) {
               query = query.in("property_type", ["OFFICE_BUILDING", "COMMERCIAL_BUILDING"]);
            } else if (targetCategories.includes("VILLA")) {
               if (isSearchingPool) query = query.eq("property_type", "POOL_VILLA");
               else query = query.in("property_type", ["VILLA", "POOL_VILLA"]);
            } else {
               query = query.in("property_type", targetCategories);
            }
          }

          if (targetBeds !== null) query = query.eq("bedrooms", targetBeds);
          if (targetBaths !== null) query = query.eq("bathrooms", targetBaths);
          if (targetMinSize !== null) query = query.gte("size_sqm", targetMinSize);
          if (targetLandSize !== null) query = query.gte("land_size_sqwah", targetLandSize);

          const hasStructuredIntent =
            targetCategories.length > 0 ||
            targetListing !== null ||
            targetBeds !== null ||
            targetBaths !== null ||
            targetMinSize !== null ||
            targetLandSize !== null;

          // Strip proximity prefix again from remaining location tokens (e.g. "คอนโด ใกล้เซ็นทรัลลาดพร้าว" -> "เซ็นทรัลลาดพร้าว")
          const searchTerm = stripProximityPrefix(
            (remainingTokens.length > 0 ? remainingTokens.join(" ") : hasStructuredIntent ? "" : rawSearchTerm).trim()
          );

          if (searchTerm) {
            const fuzzyQuery = searchTerm
              .replace(/(เซ็นทรัล|เมกา|เทอร์มินอล|เอ็มควอเทียร์|โรงพยาบาล|รพ\.|มหาวิทยาลัย|โรงเรียน|เดอะ|ดิ|ไอดีโอ|พลีโน่|โนเบิล|ศุภาลัย|ริทึ่ม|ไลฟ์)([^\s%])/gi, "$1%$2")
              .replace(/([ก-ฮ\u0E30-\u0E4Ea-zA-Z\u0400-\u04FF\u4e00-\u9fa5])(\d)/g, '$1%$2')
              .replace(/(\d)([ก-ฮ\u0E30-\u0E4Ea-zA-Z\u0400-\u04FF\u4e00-\u9fa5])/g, '$1%$2')
              .replace(/\s+/g, "%");

            const pctTerm = `%${fuzzyQuery}%`;

            const textConditions = [
              `title.ilike.${pctTerm}`,
              `title_en.ilike.${pctTerm}`,
              `title_cn.ilike.${pctTerm}`,
              `title_ru.ilike.${pctTerm}`,
              `description.ilike.${pctTerm}`,
              `description_en.ilike.${pctTerm}`,
              `description_cn.ilike.${pctTerm}`,
              `description_ru.ilike.${pctTerm}`,
              `ai_summary_content.ilike.${pctTerm}`,
              `popular_area.ilike.${pctTerm}`,
              `province.ilike.${pctTerm}`,
              `district.ilike.${pctTerm}`,
              `address_line1.ilike.${pctTerm}`,
              `address_line1_en.ilike.${pctTerm}`
            ];

            // Match properties whose `nearby_places` (สถานที่ใกล้เคียง) match the query (1-year cached index = 0 Egress)
            try {
              const qCompact = compactSearchText(searchTerm);
              const qNoTones = compactSearchTextNoTones(searchTerm);
              if (qCompact.length >= 2) {
                const nearbyIndex = await getNearbyPlacesSearchIndex();
                const matchedNearbyIds: string[] = [];
                for (const entry of nearbyIndex) {
                  if (
                    entry.compact.includes(qCompact) ||
                    (qNoTones.length >= 3 && entry.noTones.includes(qNoTones))
                  ) {
                    matchedNearbyIds.push(entry.id);
                    if (matchedNearbyIds.length >= 200) break;
                  }
                }
                if (matchedNearbyIds.length > 0) {
                  textConditions.push(`id.in.(${matchedNearbyIds.join(",")})`);
                }
              }
            } catch (e) {
              console.warn("Error matching nearby_places search index:", e);
            }

            // Search matching project IDs from `projects` table (both Thai and English)
            try {
              const { data: matchedProjects } = await supabase
                .from("projects")
                .select("id")
                .or(`name->>th.ilike.${pctTerm},name->>en.ilike.${pctTerm},slug.ilike.${pctTerm}`)
                .limit(100);
              if (matchedProjects && matchedProjects.length > 0) {
                const matchedProjectIds = matchedProjects.map((p: any) => p.id);
                textConditions.push(`project_id.in.(${matchedProjectIds.join(",")})`);
              }
            } catch (e) {
              console.warn("Error finding matching projects for search:", e);
            }

            query = query.or(textConditions.join(","));
          }
        }

          if (effectiveSort === "NEWEST") {
            // Dedicated indexed sort timestamp: new listings stay on top, edits keep their rank, only explicit Bump jumps to #1
            query = query.order("display_order_at", { ascending: false, nullsFirst: false });
          } else if (effectiveSort === "PRICE_ASC") {
            const effectivePriceType = options.priceType || options.listingType;
            if (effectivePriceType === "RENT") {
              query = query.order("rental_price", { ascending: true, nullsFirst: false });
            } else {
              query = query.order("price", { ascending: true, nullsFirst: false });
            }
          } else if (effectiveSort === "PRICE_DESC") {
            const effectivePriceType = options.priceType || options.listingType;
            if (effectivePriceType === "RENT") {
              query = query.order("rental_price", { ascending: false, nullsFirst: false });
            } else {
              query = query.order("price", { ascending: false, nullsFirst: false });
            }
          } else if (effectiveSort === "AREA_ASC") {
            query = query.order("size_sqm", { ascending: true, nullsFirst: false });
          } else if (effectiveSort === "AREA_DESC") {
            query = query.order("size_sqm", { ascending: false, nullsFirst: false });
          } else {
            query = query.order("display_order_at", { ascending: false, nullsFirst: false });
          }

          return (await query.limit(itemsPerPage)) as { data: any[] | null; error: any };
        };

        // ⚡ [FAST-PATH] When no properties_details/JSONB filters are active, query `properties_core`
        // directly using its partial B-Tree index (~100ms) instead of sorting the `properties` view (~1,360ms+),
        // then hydrate only the exact matched IDs from the view without ORDER BY (~130ms).
        const canUseCoreFastPath =
          !(options.ids && options.ids.length > 0) &&
          !effectiveProvince &&
          !options.district &&
          !(targetArea && targetArea !== "ALL") &&
          !(options.propertyType && options.propertyType !== "ALL") &&
          !options.luxuryVilla &&
          !options.cbd &&
          !options.minPrice &&
          !options.maxPrice &&
          !options.minSize &&
          !options.maxSize &&
          !options.nearTrain &&
          !options.petFriendly &&
          !options.fullyFurnished &&
          !options.isForeigner &&
          !options.companyRegistered &&
          !options.allowAirbnb &&
          !options.maxContract &&
          !options.maxAge &&
          !(options.unitLayout && options.unitLayout !== "ALL") &&
          !options.transitStation &&
          !options.q;

        let propertiesData: any[] | null = null;
        let error: any = null;

        if (canUseCoreFastPath) {
          let coreQuery = (supabase.from("properties_core") as any)
            .select("id")
            .eq("status", 1)
            .is("deleted_at", null);

          if (options.filter === "hot_deals" || (options.filter as string) === "hot_deal") {
            coreQuery = coreQuery.eq("is_hot_deal", true);
          }
          if (options.projectId) {
            coreQuery = coreQuery.eq("project_id", options.projectId);
          }
          if (options.listingType && options.listingType !== "ALL") {
            if (options.listingType === "SALE") coreQuery = coreQuery.in("listing_type", [0, 2]);
            else if (options.listingType === "RENT") coreQuery = coreQuery.in("listing_type", [1, 2]);
            else if (options.listingType === "SALE_AND_RENT") coreQuery = coreQuery.eq("listing_type", 2);
          }

          if (effectiveSort === "NEWEST") {
            coreQuery = coreQuery.order("display_order_at", { ascending: false, nullsFirst: false });
          } else if (effectiveSort === "PRICE_ASC") {
            const effectivePriceType = options.priceType || options.listingType;
            coreQuery = coreQuery.order(effectivePriceType === "RENT" ? "rent_price" : "sale_price", { ascending: true, nullsFirst: false });
          } else if (effectiveSort === "PRICE_DESC") {
            const effectivePriceType = options.priceType || options.listingType;
            coreQuery = coreQuery.order(effectivePriceType === "RENT" ? "rent_price" : "sale_price", { ascending: false, nullsFirst: false });
          } else if (effectiveSort === "AREA_ASC") {
            coreQuery = coreQuery.order("floor_area", { ascending: true, nullsFirst: false });
          } else if (effectiveSort === "AREA_DESC") {
            coreQuery = coreQuery.order("floor_area", { ascending: false, nullsFirst: false });
          } else {
            coreQuery = coreQuery.order("display_order_at", { ascending: false, nullsFirst: false });
          }

          const coreRes = (await coreQuery.limit(itemsPerPage)) as { data: { id: string }[] | null; error: any };
          if (!coreRes.error && coreRes.data) {
            if (coreRes.data.length === 0) {
              propertiesData = [];
            } else {
              const orderedIds = coreRes.data.map((r) => r.id);
              const hydrateRes = await queryPublicPropertiesView<any[]>((viewName) =>
                (supabase.from(viewName) as any)
                  .select(selectColumns)
                  .in("id", orderedIds)
              );
              if (!hydrateRes.error && hydrateRes.data) {
                const byId = new Map(hydrateRes.data.map((row: any) => [row.id, row]));
                propertiesData = orderedIds.map((id) => byId.get(id)).filter(Boolean);
              } else {
                error = hydrateRes.error;
              }
            }
          } else {
            error = coreRes.error;
          }
        }

        if (!canUseCoreFastPath || error) {
          error = null;
          const viewRes =
            selectColumns === PUBLIC_LIST_COLUMNS
              ? await queryPublicPropertiesView<any[]>(buildFilteredViewQuery)
              : await buildFilteredViewQuery("properties");
          propertiesData = viewRes.data;
          error = viewRes.error;
        }
        
        // 🛡️ [RESILIENCE] Fallback to indexed `properties_core` updated_at sort if statement times out (57014)
        // or before display_order_at migration is applied in Supabase (42703)
        if (
          error &&
          (error.code === "57014" ||
            error.code === "42703" ||
            error.message?.includes("statement timeout") ||
            error.message?.includes("display_order_at"))
        ) {
          console.warn(
            error.code === "42703"
              ? "[DB COMPAT] display_order_at not migrated yet; falling back to updated_at sort."
              : "[DB TIMEOUT] Query timed out. Retrying via indexed properties_core updated_at sort...",
          );
          let fallbackCore = (supabase.from("properties_core") as any)
            .select("id")
            .eq("status", 1)
            .is("deleted_at", null)
            .order("updated_at", { ascending: false, nullsFirst: false });

          if (options.filter === "hot_deals" || (options.filter as string) === "hot_deal") {
            fallbackCore = fallbackCore.eq("is_hot_deal", true);
          }
          if (options.projectId) {
            fallbackCore = fallbackCore.eq("project_id", options.projectId);
          }
          if (options.listingType && options.listingType !== "ALL") {
            if (options.listingType === "SALE") fallbackCore = fallbackCore.in("listing_type", [0, 2]);
            else if (options.listingType === "RENT") fallbackCore = fallbackCore.in("listing_type", [1, 2]);
            else if (options.listingType === "SALE_AND_RENT") fallbackCore = fallbackCore.eq("listing_type", 2);
          }
          const fallbackLimit = effectiveProvince ? Math.min(itemsPerPage * 5, 100) : itemsPerPage;
          const coreRetry = (await fallbackCore.limit(fallbackLimit)) as { data: { id: string }[] | null; error: any };
          if (!coreRetry.error && coreRetry.data) {
            if (coreRetry.data.length === 0) {
              propertiesData = [];
              error = null;
            } else {
              const orderedIds = coreRetry.data.map((r) => r.id);
              const hydrateRetry = await queryPublicPropertiesView<any[]>((viewName) => {
                let hydrateQuery = (supabase.from(viewName) as any)
                  .select(PUBLIC_LIST_COLUMNS)
                  .in("id", orderedIds);
                if (effectiveProvince) {
                  hydrateQuery = hydrateQuery.eq("province", effectiveProvince);
                }
                return hydrateQuery;
              });
              if (!hydrateRetry.error && hydrateRetry.data) {
                const byId = new Map(hydrateRetry.data.map((row: any) => [row.id, row]));
                propertiesData = orderedIds
                  .map((id) => byId.get(id))
                  .filter(Boolean)
                  .slice(0, itemsPerPage);
                error = null;
              }
            }
          }
        }

        if (error) {
          console.error("Error fetching properties:", error);
          // If in build phase, gracefully return empty to prevent hard build crash
          if (process.env.NEXT_PHASE === "phase-production-build") {
            console.warn("[BUILD RESILIENCE] Returning empty properties array to prevent build crash.");
            return { properties: [], facets: null };
          }
          // 🚨 In runtime ISR, throw error so Next.js serves stale cache instead of caching empty
          throw new Error(`Database error fetching properties: ${error.message}`);
        }

        let facets: PropertyFacets | null = null;
        if (options.includeFacets !== false) {
          const rpcParams = {
            p_q: options.q || undefined,
            p_province: effectiveProvince,
            p_property_type: options.propertyType || undefined,
            p_listing_type: options.listingType || undefined
          };

          const cacheKey = `facets-v4-${JSON.stringify(rpcParams)}`;
          const now = Date.now();
          const cachedMemoryFacets = facetsMemoryCache.get(cacheKey);

          if (cachedMemoryFacets && now - cachedMemoryFacets.timestamp < FACETS_CACHE_TTL_MS) {
            facets = cachedMemoryFacets.data as PropertyFacets | null;
          } else {
            const getCachedFacets = unstable_cache(
              async () => {
                const [{ data: facetData }, { data: priceProps }] = await Promise.all([
                  supabase.rpc("get_public_property_facets_v2", rpcParams),
                  queryPublicPropertiesView<any[]>((viewName) => {
                    let q = (supabase.from(viewName) as any)
                      .select("price, rental_price, listing_type, property_type, province, size_sqm")
                      .eq("status_int", 1)
                      .is("deleted_at", null);
                    if (effectiveProvince) q = q.eq("province", effectiveProvince);
                    if (options.propertyType && options.propertyType !== "ALL") {
                      if (options.propertyType.includes(",")) {
                        q = q.in("property_type", options.propertyType.split(","));
                      } else {
                        q = q.eq("property_type", options.propertyType);
                      }
                    }
                    return q;
                  }),
                ]);

                const facetsObj = ((facetData as any) || {}) as Record<string, any>;
                if (priceProps && priceProps.length > 0) {
                  const computedPrices: Record<string, number> = {
                    "0-15000-RENT": 0,
                    "15000-20000-RENT": 0,
                    "20000-30000-RENT": 0,
                    "30000-45000-RENT": 0,
                    "45000-70000-RENT": 0,
                    "70000-100000-RENT": 0,
                    "100000--RENT": 0,
                    "0-2000000-SALE": 0,
                    "2000000-5000000-SALE": 0,
                    "5000000-10000000-SALE": 0,
                    "10000000-20000000-SALE": 0,
                    "20000000--SALE": 0,
                  };

                  priceProps.forEach((p: any) => {
                    const isRent = p.listing_type === "RENT" || p.listing_type === "SALE_AND_RENT";
                    const isSale = p.listing_type === "SALE" || p.listing_type === "SALE_AND_RENT";
                    const rPrice = Number(p.rental_price) || 0;
                    const sPrice = Number(p.price) || 0;

                    if (isRent && rPrice > 0) {
                      if (rPrice <= 15000) computedPrices["0-15000-RENT"]++;
                      if (rPrice >= 15000 && rPrice <= 20000) computedPrices["15000-20000-RENT"]++;
                      if (rPrice >= 20000 && rPrice <= 30000) computedPrices["20000-30000-RENT"]++;
                      if (rPrice >= 30000 && rPrice <= 45000) computedPrices["30000-45000-RENT"]++;
                      if (rPrice >= 45000 && rPrice <= 70000) computedPrices["45000-70000-RENT"]++;
                      if (rPrice >= 70000 && rPrice <= 100000) computedPrices["70000-100000-RENT"]++;
                      if (rPrice >= 100000) computedPrices["100000--RENT"]++;
                    }

                    if (isSale && sPrice > 0) {
                      if (sPrice <= 2000000) computedPrices["0-2000000-SALE"]++;
                      if (sPrice >= 2000000 && sPrice <= 5000000) computedPrices["2000000-5000000-SALE"]++;
                      if (sPrice >= 5000000 && sPrice <= 10000000) computedPrices["5000000-10000000-SALE"]++;
                      if (sPrice >= 10000000 && sPrice <= 20000000) computedPrices["10000000-20000000-SALE"]++;
                      if (sPrice >= 20000000) computedPrices["20000000--SALE"]++;
                    }
                  });

                  const computedSizes: Record<string, number> = {
                    "0-30.99": 0,
                    "31-50.99": 0,
                    "51-100.99": 0,
                    "101-200.99": 0,
                    "201-": 0,
                  };

                  priceProps.forEach((p: any) => {
                    const size = Number(p.size_sqm) || 0;
                    if (size > 0) {
                      if (size <= 30.99) computedSizes["0-30.99"]++;
                      else if (size <= 50.99) computedSizes["31-50.99"]++;
                      else if (size <= 100.99) computedSizes["51-100.99"]++;
                      else if (size <= 200.99) computedSizes["101-200.99"]++;
                      else computedSizes["201-"]++;
                    }
                  });

                  facetsObj.availablePrices = computedPrices;
                  facetsObj.availableSizes = computedSizes;
                }
                return facetsObj;
              },
              [cacheKey],
              {
                revalidate: 31536000, // 1 year cache
                tags: ["property-facets", "public-properties"],
              }
            );

            const facetData = await getCachedFacets();
            facets = (facetData as unknown) as PropertyFacets | null;
            facetsMemoryCache.set(cacheKey, { data: facets, timestamp: now });
          }

          // ⚡ Lightweight Server-Side Area Facet Count (Zero extra egress for property cards)
          if (targetArea && targetArea !== "ALL" && facets) {
            try {
              const rawTokens = targetArea.split(",").map((s: string) => s.trim()).filter(Boolean);
              const expandedTokens = new Set<string>();
              rawTokens.forEach((tok: string) => {
                expandedTokens.add(tok);
                Object.entries(AREA_PARENT_MAP).forEach(([childName, parentName]) => {
                  if (parentName.toLowerCase() === tok.toLowerCase()) expandedTokens.add(childName);
                  if (childName.toLowerCase() === tok.toLowerCase()) expandedTokens.add(parentName);
                });
              });
              const areaTokens = Array.from(expandedTokens);
              const orConditions = areaTokens.flatMap((t: string) => [
                `popular_area.ilike.%${t}%`,
                `popular_area_en.ilike.%${t}%`
              ]);

              const { data: areaCountRows } = await queryPublicPropertiesView<any[]>((viewName) => {
                let areaCountQuery = (supabase.from(viewName) as any)
                  .select("id, popular_area, near_transit, is_pet_friendly, is_fully_furnished, is_foreigner_quota, is_tax_registered, is_hot_deal, listing_type, property_type, amenities")
                  .eq("status_int", 1)
                  .is("deleted_at", null);

                if (effectiveProvince) {
                  areaCountQuery = areaCountQuery.eq("province", effectiveProvince);
                }
                if (options.propertyType && options.propertyType !== "ALL") {
                  if (options.propertyType.includes(",")) {
                    areaCountQuery = areaCountQuery.in("property_type", options.propertyType.split(","));
                  } else {
                    areaCountQuery = areaCountQuery.eq("property_type", options.propertyType);
                  }
                }
                if (options.listingType && options.listingType !== "ALL") {
                  if (options.listingType === "SALE")
                    areaCountQuery = areaCountQuery.in("listing_type", ["SALE", "SALE_AND_RENT"]);
                  else if (options.listingType === "RENT")
                    areaCountQuery = areaCountQuery.in("listing_type", ["RENT", "SALE_AND_RENT"]);
                  else if (options.listingType === "SALE_AND_RENT")
                    areaCountQuery = areaCountQuery.eq("listing_type", "SALE_AND_RENT");
                }
                if (orConditions.length > 0) {
                  areaCountQuery = areaCountQuery.or(orConditions.join(","));
                }
                return areaCountQuery;
              });
              if (areaCountRows) {
                const areaQuickCounts = {
                  nearTrain: areaCountRows.filter(p => p.near_transit).length,
                  petFriendly: areaCountRows.filter(p => p.is_pet_friendly).length,
                  fullyFurnished: areaCountRows.filter(p => p.is_fully_furnished).length,
                  isForeigner: areaCountRows.filter(p => p.is_foreigner_quota).length,
                  companyRegistered: areaCountRows.filter(p => p.is_tax_registered).length,
                  isHotDeal: areaCountRows.filter(p => p.is_hot_deal).length,
                  allowAirbnb: areaCountRows.filter(p => (p.amenities as any)?.allow_airbnb).length,
                  cbd: areaCountRows.filter(p => isCbdProperty(p as any)).length,
                };

                const areaListingTypeCounts = {
                  ALL: areaCountRows.length,
                  SALE: areaCountRows.filter(p => p.listing_type === "SALE" || p.listing_type === "SALE_AND_RENT").length,
                  RENT: areaCountRows.filter(p => p.listing_type === "RENT" || p.listing_type === "SALE_AND_RENT").length,
                  SALE_AND_RENT: areaCountRows.filter(p => p.listing_type === "SALE_AND_RENT").length,
                };

                facets = {
                  ...facets,
                  availableQuickFilters: areaQuickCounts,
                  availableListingTypes: areaListingTypeCounts,
                };
              }
            } catch (err) {
              console.warn("Failed to compute area-specific facets:", err);
            }
          }
        }

        const facetAreas = Object.keys(facets?.availableAreas || {}).filter((a) => Boolean(a && a.trim()));
        const popularAreaNames = Array.from(
          new Set([
            ...facetAreas,
            ...(propertiesData || [])
              .map((row: any) => row.popular_area)
              .filter((area: string | null): area is string => Boolean(area && area.trim())),
          ])
        );
        const areaTranslationsMap = new Map<
          string,
          { en: string | null; cn: string | null; ru: string | null; slug: string | null }
        >();

        if (popularAreaNames.length > 0) {
          try {
            const lookupMap = await getPopularAreasLookupMap();
            popularAreaNames.forEach((name) => {
              const matched = lookupMap[name.trim().toLowerCase()];
              if (matched) {
                areaTranslationsMap.set(name, { en: matched.en, cn: matched.cn, ru: matched.ru, slug: matched.slug });
              }
            });
          } catch (err) {
            console.error("Error populating areaTranslationsMap:", err);
          }
        }

        const projectIds = Array.from(
          new Set(
            (propertiesData || [])
              .map((row: any) => row.project_id)
              .filter((id: string | null): id is string => !!id),
          ),
        );
        const propertyIds = (propertiesData || [])
          .map((row: any) => row.id)
          .filter((id: string | null): id is string => !!id);
        const needsSeparateImages =
          selectColumns === PUBLIC_LIST_COLUMNS && propertyIds.length > 0;

        const projectMap = new Map<string, { name_th: string | null; name_en: string | null; slug: string | null; latitude: number | null; longitude: number | null }>();

        const [projectsRes, imagesByPropertyId, imageCountsMap] = await Promise.all([
          projectIds.length > 0
            ? supabase.from("projects").select("id, name, slug, latitude, longitude").in("id", projectIds)
            : Promise.resolve({ data: null }),
          needsSeparateImages
            ? fetchPropertyImagesBatched(supabase, propertyIds, { maxSortOrder: 4 })
            : Promise.resolve(new Map()),
          needsSeparateImages
            ? fetchPropertyImageCounts(supabase, propertyIds)
            : Promise.resolve(new Map<string, number>()),
        ]);

        ((projectsRes as any)?.data || []).forEach((p: any) => {
          if (p.id) {
            // `name` is a JSON column: { th: "...", en: "..." } or a plain string
            const nameObj = p.name;
            const nameTh = typeof nameObj === "object" && nameObj !== null ? (nameObj.th || nameObj.name_th || null) : (typeof nameObj === "string" ? nameObj : null);
            const nameEn = typeof nameObj === "object" && nameObj !== null ? (nameObj.en || nameObj.name_en || null) : null;
            projectMap.set(p.id, {
              name_th: nameTh,
              name_en: nameEn,
              slug: p.slug || null,
              latitude: typeof p.latitude === "number" ? p.latitude : p.latitude ? parseFloat(p.latitude) : null,
              longitude: typeof p.longitude === "number" ? p.longitude : p.longitude ? parseFloat(p.longitude) : null,
            });
          }
        });

        const safeParseJson = (val: unknown) => {
          if (typeof val === "string") {
            try { return JSON.parse(val); } catch { return []; }
          }
          return val;
        };

        const finalProperties = (propertiesData as unknown as PropertyRow[] ?? []).map((row: PropertyRow) => {
          const trans = areaTranslationsMap.get(row.popular_area || "");
          const projectInfo = row.project_id ? projectMap.get(row.project_id) : null;
          const projectsObj = projectInfo
            ? { name_th: projectInfo.name_th, name_en: projectInfo.name_en, slug: projectInfo.slug }
            : row.projects || null;
          const finalProjectName = projectsObj?.name_th || projectsObj?.name_en || row.project_name || null;
          const finalProjectSlug = projectInfo?.slug || (row as any).project_slug || null;

          const rawPlaces = safeParseJson(row.nearby_places);
          const transitInfo = safeParseJson((row as any).transit_info);
          const transitPlaces = safeParseJson(transitInfo?.places);
          const candidatePlaces = Array.isArray(rawPlaces) && rawPlaces.length > 0
            ? rawPlaces
            : Array.isArray(transitPlaces) && transitPlaces.length > 0
              ? transitPlaces
              : [];

          const rawTransits = safeParseJson(row.nearby_transits);
          const transitList = safeParseJson(transitInfo?.transits || transitInfo?.nearby_transits);
          const candidateTransits = Array.isArray(rawTransits) && rawTransits.length > 0
            ? rawTransits
            : Array.isArray(transitList) && transitList.length > 0
              ? transitList
              : [];

          let effectiveTransitStationName = row.transit_station_name;
          let effectiveTransitStationNameEn = row.transit_station_name_en;
          let effectiveTransitStationNameCn = row.transit_station_name_cn;
          let effectiveTransitStationNameRu = row.transit_station_name_ru;
          let effectiveTransitType = row.transit_type;
          let effectiveTransitDistance = row.transit_distance_meters;
          let effectiveNearTransit = row.near_transit;

          if ((!effectiveTransitStationName || !effectiveTransitDistance) && candidateTransits.length > 0) {
            const sortedCandidates = [...candidateTransits]
              .filter((t: any) => t && (t.station_name || t.name))
              .sort((a: any, b: any) => {
                const distA = typeof a.distance_meters === "number" ? a.distance_meters : 999999;
                const distB = typeof b.distance_meters === "number" ? b.distance_meters : 999999;
                return distA - distB;
              });

            if (sortedCandidates[0]) {
              const c = sortedCandidates[0];
              effectiveTransitStationName = c.station_name || c.name;
              effectiveTransitStationNameEn = c.station_name_en || c.name_en || null;
              effectiveTransitStationNameCn = c.station_name_cn || c.name_cn || null;
              effectiveTransitStationNameRu = c.station_name_ru || c.name_ru || null;
              effectiveTransitType = c.type || c.transit_type || "BTS";
              effectiveTransitDistance = typeof c.distance_meters === "number" ? c.distance_meters : null;
              effectiveNearTransit = true;
            }
          }

          let parsedCoords: { lat: number; lng: number } | null = null;
          if (row.google_maps_link) {
            parsedCoords = parseCoordinatesFromUrlSync(row.google_maps_link);
          }

          const { structured_data: _, property_features: __, property_images: embeddedPi, images: legacyImages, ...cardBase } = row;
          const pi = embeddedPi && embeddedPi.length > 0 ? embeddedPi : imagesByPropertyId.get(row.id) || [];
          
          const sortedPi = (pi && pi.length > 0)
            ? [...pi].sort((a: any, b: any) => {
                if (a.is_cover && !b.is_cover) return -1;
                if (!a.is_cover && b.is_cover) return 1;
                return (a.sort_order ?? 0) - (b.sort_order ?? 0);
              })
            : [];

          const finalImages = (sortedPi.length > 0) 
            ? sortedPi.map((img: any) => {
                const target = img.image_url || img.storage_path || "";
                return {
                  ...img,
                  url: getPublicImageUrl(target),
                };
              }) 
            : getSafeImages(legacyImages);

          const rawBumpedAt = ((row as any).meta_data?.bumped_at as string) || (row as any).bumped_at || null;
          const displayOrderAt = ((row as any).display_order_at as string) || null;
          const createTime = row.created_at ? new Date(row.created_at).getTime() : 0;
          const bumpTime = rawBumpedAt ? new Date(rawBumpedAt).getTime() : 0;
          const displayOrderTime = displayOrderAt ? new Date(displayOrderAt).getTime() : 0;
          // Standard newest ordering: only created_at or explicit bumped_at / display_order_at (never updated_at from edits)
          const effectiveTime = Math.max(displayOrderTime, bumpTime, createTime);
          const bumpedAt =
            rawBumpedAt ||
            (displayOrderAt && displayOrderTime > createTime + 60 * 60 * 1000
              ? displayOrderAt
              : null);

          return {
            ...cardBase,
            bumped_at: bumpedAt,
            project_name: finalProjectName,
            project_name_th: projectsObj?.name_th || null,
            project_name_en: projectsObj?.name_en || null,
            project_slug: finalProjectSlug,
            projects: projectsObj,
            popular_area_slug: trans?.slug ?? null,
            popular_area_en: trans?.en ?? null,
            popular_area_cn: trans?.cn ?? null,
            popular_area_ru: trans?.ru ?? null,
            created_at_time: effectiveTime,
            image_url: getCoverImage(finalImages),
            images: finalImages,
            total_images: Math.max(imageCountsMap.get(row.id) ?? 0, finalImages.length),
            location: buildLocation(row),
            features: (row.property_features || []).map((pf: NonNullable<PropertyRow['property_features']>[number]) => pf.features).filter((f): f is NonNullable<typeof f> => !!f),
            verified: row.verified === true ? true : row.verified === false ? false : undefined,
            allow_airbnb: !!(row.amenities as any)?.allow_airbnb,
            airbnb_daily_price: (row.amenities as any)?.airbnb_daily_price ?? null,
            airbnb_monthly_price: (row.amenities as any)?.airbnb_monthly_price ?? null,
            airbnb_min_contract: (row.amenities as any)?.airbnb_min_contract ?? null,
            near_transit: effectiveNearTransit,
            transit_type: effectiveTransitType,
            transit_station_name: effectiveTransitStationName,
            transit_station_name_en: effectiveTransitStationNameEn,
            transit_station_name_cn: effectiveTransitStationNameCn,
            transit_station_name_ru: effectiveTransitStationNameRu,
            transit_distance_meters: effectiveTransitDistance,
            nearby_places: getSafeNearbyPlaces(candidatePlaces),
            nearby_transits: getSafeNearbyTransits(candidateTransits),
            latitude: projectInfo?.latitude ?? parsedCoords?.lat ?? null,
            longitude: projectInfo?.longitude ?? parsedCoords?.lng ?? null,
          };
        });

        if (effectiveSort === "NEWEST") {
          finalProperties.sort((a, b) => (b.created_at_time || 0) - (a.created_at_time || 0));
        }

        return { properties: finalProperties, facets };
}

export const getPublicProperties = cache(async (options: GetPropertiesOptions = {}) => {
    const cacheKeyOptions = serializeCacheOptions(options);
    return unstable_cache(
      async () => fetchPublicPropertiesUncached(options),
      [`public-properties-v5-${cacheKeyOptions}`],
      {
        revalidate: 31536000, // 1 year long-term cache (tag-invalidated)
        tags: ["properties", "public-data"],
      }
    )();
  },
);

export const getPublicPropertyBySlug = cache(async (slug: string) => {
  return unstable_cache(
    async () => {
      const supabase = createPublicClient();
      const { data, error } = await supabase
        .from("properties")
        .select(PUBLIC_DETAIL_COLUMNS)
        .eq("slug", slug)
        .eq("status_int", 1)
        .is("deleted_at", null)
        .single();
      if (error || !data) return null;

      const typedRow = data as unknown as PropertyRow;
      let trans = { en: null as string | null, cn: null as string | null, ru: null as string | null };
      if (typedRow.popular_area) {
        const { data: areaV3 } = await supabase
          .from("popular_areas_v3")
          .select("name")
          .eq("name->>th", typedRow.popular_area)
          .maybeSingle();

        if (areaV3?.name && typeof areaV3.name === "object") {
          const a = areaV3.name as any;
          trans = { en: a.en || null, cn: a.cn || null, ru: a.ru || null };
        } else {
          const { data: areaData } = await supabase
            .from("popular_areas")
            .select("name, name_en, name_cn, name_ru")
            .eq("name", typedRow.popular_area)
            .maybeSingle();
          if (areaData) {
            const a = areaData as { name_en: string | null; name_cn: string | null; name_ru: string | null };
            trans = { en: a.name_en, cn: a.name_cn, ru: a.name_ru };
          }
        }
      }

      const finalImages = (typedRow.property_images && typedRow.property_images.length > 0) 
        ? typedRow.property_images.map((img: any) => {
            const target = img.image_url || img.storage_path || "";
            return {
              ...img,
              url: getPublicImageUrl(target),
            };
          }) 
        : getSafeImages(typedRow.images);

      return {
        ...typedRow,
        popular_area_en: trans.en,
        popular_area_cn: trans.cn,
        popular_area_ru: trans.ru,
        image_url: getCoverImage(finalImages),
        images: finalImages,
        location: buildLocation(typedRow),
        features: (typedRow.property_features || []).map((pf: NonNullable<PropertyRow['property_features']>[number]) => pf.features).filter((f): f is NonNullable<typeof f> => !!f),
        allow_airbnb: !!(typedRow.amenities as any)?.allow_airbnb,
        airbnb_daily_price: (typedRow.amenities as any)?.airbnb_daily_price ?? null,
        airbnb_monthly_price: (typedRow.amenities as any)?.airbnb_monthly_price ?? null,
        airbnb_min_contract: (typedRow.amenities as any)?.airbnb_min_contract ?? null,
        nearby_places: [],
        nearby_transits: getSafeNearbyTransits(typedRow.nearby_transits),
      };
    },
    ["public-property-by-slug", slug],
    { revalidate: 31536000, tags: ["properties", "public-data"] }
  )();
});

/**
 * Get all active property slugs for sitemap generation (Cached 1 year)
 */
export const getAllPropertySlugs = unstable_cache(
  async (): Promise<{ 
    slug: string; 
    updated_at: string; 
    image_url?: string;
    has_en?: boolean;
    has_zh?: boolean;
    has_ru?: boolean;
  }[]> => {
    const supabase = createPublicClient();

    // Primary path: single lightweight SQL RPC with 1,000-row pagination (PostgREST max_rows safe,
    // eliminates full-table scan on property_media_v3?is_cover=eq.true and title JSONB egress)
    if (typeof (supabase as any).rpc === "function") {
      type SitemapRpcRow = {
        slug: string | null;
        updated_at: string | null;
        cover_image: string | null;
        has_en: boolean | null;
        has_zh: boolean | null;
        has_ru: boolean | null;
      };

      const PAGE_SIZE = 1000;
      const rpcRows: SitemapRpcRow[] = [];
      let rpcFailed = false;

      for (let offset = 0; ; offset += PAGE_SIZE) {
        const rpcQuery = (supabase as any).rpc("get_public_property_sitemap");
        const { data: batch, error: rpcError } =
          typeof rpcQuery?.range === "function"
            ? await rpcQuery.range(offset, offset + PAGE_SIZE - 1)
            : await rpcQuery;

        if (rpcError || !Array.isArray(batch)) {
          rpcFailed = true;
          break;
        }

        rpcRows.push(...(batch as SitemapRpcRow[]));
        if (batch.length < PAGE_SIZE || typeof rpcQuery?.range !== "function") {
          break;
        }
      }

      if (!rpcFailed) {
        return rpcRows
          .filter((item): item is SitemapRpcRow & { slug: string } => Boolean(item.slug))
          .map((item) => ({
            slug: item.slug,
            updated_at: item.updated_at || new Date().toISOString(),
            image_url: item.cover_image ? getPublicImageUrl(item.cover_image) || undefined : undefined,
            has_en: Boolean(item.has_en),
            has_zh: Boolean(item.has_zh),
            has_ru: Boolean(item.has_ru),
          }));
      }
    }

    // Fallback before SQL migration is pushed
    const [{ data: coreRows, error }, { data: coverRows }] = await Promise.all([
      supabase
        .from("properties_core")
        .select("id, slug, updated_at, details:properties_details(title)")
        .eq("status", 1)
        .is("deleted_at", null)
        .not("slug", "is", null),
      supabase
        .from("property_media_v3")
        .select("property_id, url, storage_path")
        .eq("is_cover", true),
    ]);

    if (error) {
      // Throw inside unstable_cache so Next.js never caches an empty sitemap for 1 year on transient DB errors
      throw new Error(`getAllPropertySlugs failed: ${error.message}`);
    }

    const coverByPropId = new Map<string, string>();
    for (const m of (coverRows || []) as Array<{ property_id: string | null; url: string | null; storage_path: string | null }>) {
      const rawUrl = m.url || m.storage_path;
      if (m.property_id && rawUrl && !coverByPropId.has(m.property_id)) {
        const resolved = getPublicImageUrl(rawUrl);
        if (resolved) coverByPropId.set(m.property_id, resolved);
      }
    }

    type CoreSlugRow = {
      id: string;
      slug: string | null;
      updated_at: string | null;
      details:
        | { title?: Record<string, string> | null }
        | Array<{ title?: Record<string, string> | null }>
        | null;
    };

    return ((coreRows || []) as unknown as CoreSlugRow[])
      .filter((item): item is CoreSlugRow & { slug: string } => Boolean(item.slug))
      .map((item) => {
        const details = Array.isArray(item.details) ? item.details[0] : item.details;
        const title = details?.title;

        return {
          slug: item.slug,
          updated_at: item.updated_at || new Date().toISOString(),
          image_url: coverByPropId.get(item.id) || undefined,
          has_en: Boolean(title?.en?.trim()),
          has_zh: Boolean(title?.cn?.trim()),
          has_ru: Boolean(title?.ru?.trim()),
        };
      });
  },
  ["all-property-slugs-v5"],
  { revalidate: 31536000, tags: ["properties", "property-slugs", "public-data"] }
);
