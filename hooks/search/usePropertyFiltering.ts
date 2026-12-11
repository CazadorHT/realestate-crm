import { useMemo, useCallback } from "react";
import { PropertyCardProps } from "@/components/public/PropertyCard";
import { PropertyFacets } from "@/features/properties/types/search";
import {
  detectSearchIntent,
  stripProximityPrefix,
  compactSearchText,
  compactSearchTextNoTones,
} from "@/lib/search-config";
import { isCbdProperty, isNewListing } from "@/lib/property-utils";
import { getParentAreaName, AREA_PARENT_MAP } from "@/lib/utils/area-hierarchy";
import { normalizeProvinceInput } from "@/lib/utils/provinces";
import { inferUnitLayoutFromText } from "@/features/properties/labels";

type ApiProperty = PropertyCardProps;

interface FilteringOptions {
  keyword: string;
  province: string;
  type: string;
  listingType: string;
  priceType: string;
  area: string;
  nearTrain: boolean;
  petFriendly: boolean;
  fullyFurnished: boolean;
  bedrooms: string;
  unitLayout?: string;
  maxContract?: string;
  maxTransitDist?: string;
  minFloor?: string;
  maxAge?: string;
  isForeigner: boolean;
  companyRegistered: boolean;
  isHotDeal: boolean;
  newListing?: boolean;
  allowAirbnb: boolean;
  minPrice: string;
  maxPrice: string;
  minSize: string;
  maxSize: string;
  sort: string;
  transitStation: string;
  luxuryVilla?: boolean;
  cbd?: boolean;
}

/**
 * [Ultra S-Tier] Optimized Property Filtering Hook (Version 6.0 - Centralized)
 * Uses shared intent detection logic to ensure 100% consistency with server results.
 */
export function usePropertyFiltering(
  properties: ApiProperty[],
  options: FilteringOptions,
  serverFacets?: PropertyFacets | null
) {
  const {
    keyword, province, type, listingType, priceType, area,
    nearTrain, petFriendly, fullyFurnished, bedrooms, unitLayout = "ALL", maxContract = "ALL", maxTransitDist = "ALL", minFloor = "ALL", maxAge = "ALL",
    isForeigner, companyRegistered, isHotDeal, newListing = false, allowAirbnb,
    minPrice, maxPrice, minSize, maxSize, sort, transitStation,
    luxuryVilla, cbd,
  } = options;

  const resolveMinTransitMeters = useCallback((p: ApiProperty): number | null => {
    const candidates: number[] = [];
    if (typeof p.transit_distance_meters === "number" && p.transit_distance_meters > 0) {
      candidates.push(p.transit_distance_meters);
    }
    if (Array.isArray(p.nearby_transits)) {
      for (const t of p.nearby_transits as any[]) {
        const d = Number(t?.distance_meters);
        if (Number.isFinite(d) && d > 0) candidates.push(d);
      }
    }
    return candidates.length > 0 ? Math.min(...candidates) : null;
  }, []);

  const resolvePropertyUnitLayout = useCallback((p: ApiProperty): string | null => {
    const raw = ((p as any).unit_layout || (p as any).amenities?.unit_layout || "").toString().trim().toUpperCase();
    if (raw) return raw;
    return inferUnitLayoutFromText(`${p.title || ""} ${p.title_en || ""}`, {
      propertyType: p.property_type,
      bedrooms: p.bedrooms,
      defaultCondoSimplex: true,
    });
  }, []);

  const CBD_AREAS = useMemo(() => [
    "สุขุมวิท", "สาทร", "สีลม", "ทองหล่อ", "พร้อมพงษ์", "พระราม 9",
    "เพลินจิต", "ชิดลม - เพลินจิต", "ชิดลม", "อโศก", "เอกมัย", "วิทยุ",
    "หลังสวน - ลุมพินี", "หลังสวน", "ลุมพินี", "ราชดำริ", "นานา",
    "ช่องนนทรี", "ศาลาแดง", "สุรศักดิ์", "รัชดา", "รัชดาภิเษก"
  ], []);

  // --- ⚡ Expanded Selected Area Tokens (Multilingual & Parent-Child Zone Clustering) ---
  const expandedSelectedAreaSet = useMemo(() => {
    if (!area || area === "ALL") return null;
    const rawTokens = area.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (rawTokens.length === 0) return null;
    const set = new Set<string>();

    rawTokens.forEach((token) => {
      set.add(token);
      // Bidirectional parent-child relationship
      Object.entries(AREA_PARENT_MAP).forEach(([child, parent]) => {
        if (parent.toLowerCase() === token) {
          set.add(child.toLowerCase());
        }
        if (child.toLowerCase() === token) {
          set.add(parent.toLowerCase());
        }
      });
    });

    // Cross-link multilingual translations from properties in memory
    properties.forEach((p) => {
      const th = (p.popular_area || "").trim().toLowerCase();
      const en = (p.popular_area_en || "").trim().toLowerCase();
      const cn = (p.popular_area_cn || "").trim().toLowerCase();
      const ru = (p.popular_area_ru || "").trim().toLowerCase();

      const thSubParts = th.split(/\s*[-–—/]\s*/).filter(Boolean);
      const enSubParts = en.split(/\s*[-–—/]\s*/).filter(Boolean);

      const isMatching = rawTokens.some((t) =>
        t === th || t === en || t === cn || t === ru ||
        thSubParts.includes(t) || enSubParts.includes(t) ||
        (t.length >= 3 && (th.includes(t) || en.includes(t)))
      );

      if (isMatching) {
        if (th) set.add(th);
        if (en) set.add(en);
        if (cn) set.add(cn);
        if (ru) set.add(ru);
        thSubParts.forEach((sub) => set.add(sub));
        enSubParts.forEach((sub) => set.add(sub));
        const parentTh = getParentAreaName(p.popular_area || "")?.toLowerCase();
        if (parentTh) set.add(parentTh);
      }
    });

    return set;
  }, [area, properties]);

  // --- ⚡ Centralized Search Intent (Diamond Optimization) ---
  const searchIntent = useMemo(() => {
    const k = stripProximityPrefix(keyword).toLowerCase();
    if (!k) return null;
    const tokens = k.split(/\s+/).filter(t => t.length > 0);
    return {
      k,
      ...detectSearchIntent(tokens)
    };
  }, [keyword]);

  // Optimized match checker
  const checkMatch = useCallback((p: ApiProperty, excludeFilters: string[] = []) => {
    if (!excludeFilters.includes("keyword") && searchIntent) {
      const { 
        targetCategories, targetListing, targetBeds, 
        targetBaths, targetMinSize, targetLandSize, targetMaxContract, isSearchingPool, remainingTokens 
      } = searchIntent;

      // 1. Strict Category Enforcement
      if (targetCategories.length > 0) {
        if (targetCategories.includes("OFFICE_BUILDING") || targetCategories.includes("COMMERCIAL_BUILDING")) {
           if (p.property_type !== "OFFICE_BUILDING" && p.property_type !== "COMMERCIAL_BUILDING") return false;
        } else if (targetCategories.includes("VILLA")) {
           if (isSearchingPool) { if (p.property_type !== "POOL_VILLA") return false; }
           else { if (p.property_type !== "VILLA" && p.property_type !== "POOL_VILLA") return false; }
        } else {
           if (!targetCategories.includes(p.property_type || "")) return false;
        }
      }

      // 2. Strict Listing Enforcement
      if (targetListing) {
        if (targetListing === "SALE") {
          if (p.listing_type !== "SALE" && p.listing_type !== "SALE_AND_RENT") return false;
        } else if (targetListing === "RENT") {
          if (p.listing_type !== "RENT" && p.listing_type !== "SALE_AND_RENT") return false;
        } else if (targetListing === "SALE_AND_RENT") {
          if (p.listing_type !== "SALE_AND_RENT") return false;
        }
      }

      // 3. Number Enforcement
      if (targetBeds !== null && p.bedrooms !== targetBeds) return false;
      if (targetBaths !== null && p.bathrooms !== targetBaths) return false;
      if (targetMinSize !== null && (p.size_sqm || 0) < targetMinSize) return false;
      if (targetLandSize !== null && (p.land_size_sqwah || 0) < targetLandSize) return false;
      if (targetMaxContract !== null) {
        if (p.listing_type !== "RENT" && p.listing_type !== "SALE_AND_RENT") return false;
        const propMin = p.min_contract_months;
        if (targetMaxContract < 12) {
          if (!propMin || propMin <= 0 || propMin > targetMaxContract) return false;
        } else {
          if (propMin && propMin > targetMaxContract) return false;
        }
      }

      // 4. Remaining Text Token Match (AND logic — includes nearby_place_names, nearby_transits, & no-space/tone resilience)
      if (remainingTokens.length > 0) {
        const projNameTh = (p as any).projects?.name_th || (p as any).project_name || "";
        const projNameEn = (p as any).projects?.name_en || "";
        const nearbyPlaceNames: string[] = Array.isArray((p as any).nearby_place_names)
          ? (p as any).nearby_place_names
          : [];
        const nearbyTransitNames: string[] = Array.isArray(p.nearby_transits)
          ? (p.nearby_transits as any[]).flatMap((t) =>
              typeof t === "string"
                ? [t]
                : [t?.station_name, t?.station_name_en, t?.name].filter(
                    (v): v is string => typeof v === "string" && v.length > 0,
                  ),
            )
          : [];

        const searchableFields = [
          p.title,
          p.title_en || "",
          p.title_cn || "",
          p.title_ru || "",
          p.description || "",
          p.description_en || "",
          projNameTh,
          projNameEn,
          p.popular_area || "",
          p.popular_area_en || "",
          p.province || "",
          p.transit_station_name || "",
          p.transit_station_name_en || "",
          ...(p.meta_keywords || []),
          p.ai_summary_content || "",
          ...nearbyPlaceNames,
          ...nearbyTransitNames,
        ];
        const joinedCompact = compactSearchText(searchableFields.join(" "));
        const joinedNoTones = compactSearchTextNoTones(searchableFields.join(" "));

        const allMatch = remainingTokens.every((token) => {
          const cleanTok = stripProximityPrefix(token).toLowerCase();
          if (!cleanTok) return true;
          if (searchableFields.some((f) => f.toLowerCase().includes(cleanTok))) return true;
          const tokCompact = compactSearchText(cleanTok);
          if (tokCompact && joinedCompact.includes(tokCompact)) return true;
          const tokNoTones = compactSearchTextNoTones(cleanTok);
          if (tokNoTones.length >= 3 && joinedNoTones.includes(tokNoTones)) return true;
          return false;
        });
        if (!allMatch) return false;
      }
    }

    // 2. Base Metadata Filters (Sidebar)
    if (!excludeFilters.includes("province") && province !== "ALL") {
      const normFilter = normalizeProvinceInput(province) || province;
      const normProp = normalizeProvinceInput(p.province) || p.province;
      if (normFilter !== "ALL" && normProp !== normFilter) return false;
    }
    
    if (!excludeFilters.includes("type") && type !== "ALL") {
      if (type.includes(",")) {
        if (!type.split(",").includes(p.property_type || "")) return false;
      } else {
        if (p.property_type !== type) return false;
      }
    }

    if (!excludeFilters.includes("area") && expandedSelectedAreaSet) {
      const th = (p.popular_area || "").trim().toLowerCase();
      const en = (p.popular_area_en || "").trim().toLowerCase();
      const parentTh = getParentAreaName(p.popular_area || "")?.toLowerCase();
      const parentEn = getParentAreaName(p.popular_area_en || "")?.toLowerCase();

      const thSubParts = th.split(/\s*[-–—/]\s*/).filter(Boolean);
      const enSubParts = en.split(/\s*[-–—/]\s*/).filter(Boolean);

      const match = (th && expandedSelectedAreaSet.has(th)) ||
                    (en && expandedSelectedAreaSet.has(en)) ||
                    (parentTh && expandedSelectedAreaSet.has(parentTh)) ||
                    (parentEn && expandedSelectedAreaSet.has(parentEn)) ||
                    thSubParts.some((sub) => expandedSelectedAreaSet.has(sub)) ||
                    enSubParts.some((sub) => expandedSelectedAreaSet.has(sub)) ||
                    Array.from(expandedSelectedAreaSet).some(
                      (token) => token.length >= 3 && (th.includes(token) || en.includes(token))
                    );
      if (!match) return false;
    }

    if (!excludeFilters.includes("listingType") && listingType !== "ALL") {
      if (listingType === "SALE") {
        if (p.listing_type !== "SALE" && p.listing_type !== "SALE_AND_RENT") return false;
      } else if (listingType === "RENT") {
        if (p.listing_type !== "RENT" && p.listing_type !== "SALE_AND_RENT") return false;
      } else if (listingType === "SALE_AND_RENT") {
        if (p.listing_type !== "SALE_AND_RENT") return false;
      }
    }

    if (!excludeFilters.includes("nearTrain") && nearTrain && !p.near_transit && !(p.nearby_transits && p.nearby_transits.length > 0)) return false;
    if (!excludeFilters.includes("petFriendly") && petFriendly && !p.is_pet_friendly) return false;
    if (!excludeFilters.includes("fullyFurnished") && fullyFurnished && !p.is_fully_furnished) return false;
    if (!excludeFilters.includes("isForeigner") && isForeigner && !p.is_foreigner_quota) return false;
    if (!excludeFilters.includes("companyRegistered") && companyRegistered && !p.is_tax_registered) return false;
    if (!excludeFilters.includes("isHotDeal") && isHotDeal && !p.is_hot_deal) return false;
    if (!excludeFilters.includes("newListing") && newListing && !isNewListing(p.created_at)) return false;
    if (!excludeFilters.includes("allowAirbnb") && allowAirbnb && !p.allow_airbnb) return false;

    if (!excludeFilters.includes("luxuryVilla") && luxuryVilla) {
      const isVillaOrPoolVilla = (p.property_type === "VILLA" || p.property_type === "POOL_VILLA") && ((p.price || 0) > 0 || (p.rental_price || 0) > 0);
      const isLuxuryHouse = p.property_type === "HOUSE" && (p.price || 0) >= 8000000;
      if (!isVillaOrPoolVilla && !isLuxuryHouse) return false;
    }

    if (!excludeFilters.includes("cbd") && cbd) {
      if (!isCbdProperty(p)) return false;
    }

    if (!excludeFilters.includes("bedrooms") && bedrooms !== "ALL") {
      const beds = p.bedrooms || 0;
      if (bedrooms === "4+") { if (beds < 4) return false; }
      else if (beds !== parseInt(bedrooms)) return false;
    }

    if (!excludeFilters.includes("unitLayout") && unitLayout && unitLayout !== "ALL") {
      const resolved = resolvePropertyUnitLayout(p);
      if (resolved !== unitLayout.toUpperCase()) return false;
    }

    if (!excludeFilters.includes("maxContract") && maxContract && maxContract !== "ALL") {
      const targetMonths = Number(maxContract);
      if (Number.isFinite(targetMonths) && targetMonths > 0) {
        if (p.listing_type !== "RENT" && p.listing_type !== "SALE_AND_RENT") return false;
        const propMin = p.min_contract_months;
        if (targetMonths < 12) {
          // Short-term filter (1, 3, 6 mo): require explicit min_contract_months <= targetMonths
          if (!propMin || propMin <= 0 || propMin > targetMonths) return false;
        } else if (targetMonths === 24) {
          // 2+ years: 13–24 months
          if (!propMin || propMin <= 12 || propMin > 24) return false;
        } else if (targetMonths >= 36) {
          // 3+ years (typically office/commercial): > 24 months
          if (!propMin || propMin <= 24) return false;
        } else {
          // 12 months: allow standard rentals (null defaults to 12) or <= 12
          if (propMin && propMin > targetMonths) return false;
        }
      }
    }

    if (!excludeFilters.includes("maxTransitDist") && maxTransitDist && maxTransitDist !== "ALL") {
      const targetMeters = Number(maxTransitDist);
      if (Number.isFinite(targetMeters) && targetMeters > 0) {
        const dist = resolveMinTransitMeters(p);
        if (dist === null || dist > targetMeters) return false;
      }
    }

    if (!excludeFilters.includes("minFloor") && minFloor && minFloor !== "ALL") {
      const targetFloor = Number(minFloor);
      if (Number.isFinite(targetFloor) && targetFloor > 0) {
        const f = typeof p.floor === "number" ? p.floor : null;
        if (f === null || f < targetFloor) return false;
      }
    }

    if (!excludeFilters.includes("maxAge") && maxAge && maxAge !== "ALL") {
      const targetDays = Number(maxAge);
      if (Number.isFinite(targetDays) && targetDays > 0) {
        const rawDate = p.updated_at || p.created_at;
        if (!rawDate) return false;
        const ts = new Date(rawDate).getTime();
        if (!Number.isFinite(ts)) return false;
        const cutoffMs = Date.now() - targetDays * 24 * 60 * 60 * 1000;
        if (ts < cutoffMs) return false;
      }
    }

    if (!excludeFilters.includes("price")) {
      const min = minPrice ? Number(minPrice) : 0;
      const max = maxPrice ? Number(maxPrice) : Infinity;
      if (min > 0 || max < Infinity) {
        const price = p.price || p.original_price || 0;
        const rent = p.rental_price || p.original_rental_price || 0;
        const effectiveIntent = priceType || listingType;
        let matchesPrice = false;
        if (effectiveIntent === "RENT") {
          if (p.listing_type !== "SALE" && rent > 0 && rent >= min && rent <= max) {
            matchesPrice = true;
          }
        } else if (effectiveIntent === "SALE") {
          if (p.listing_type !== "RENT" && price > 0 && price >= min && price <= max) {
            matchesPrice = true;
          }
        } else {
          const matchesSale = p.listing_type !== "RENT" && price > 0 && price >= min && price <= max;
          const matchesRent = p.listing_type !== "SALE" && rent > 0 && rent >= min && rent <= max;
          if (matchesSale || matchesRent) {
            matchesPrice = true;
          }
        }
        if (!matchesPrice) return false;
      }
    }

    if (!excludeFilters.includes("size")) {
      const minS = minSize ? Number(minSize) : 0;
      const maxS = maxSize ? Number(maxSize) : Infinity;
      const size = p.size_sqm || 0;
      if (size < minS || size > maxS) return false;
    }

    if (!excludeFilters.includes("transitStation") && transitStation) {
      const selectedEntries = transitStation
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .map((entry) => {
          const [stationName, stationType] = entry.split("|");
          return {
            station: (stationName || "").replace(/_/g, " ").trim(),
            stationType: stationType?.trim() || "",
          };
        })
        .filter((e) => e.station.length > 0);

      if (selectedEntries.length > 0) {
        const pTransitsList = [
          ...(Array.isArray(p.nearby_transits) ? p.nearby_transits : []),
          ...(p.transit_station_name
            ? [
                {
                  station_name: p.transit_station_name,
                  station_name_en: p.transit_station_name_en,
                  station_name_cn: p.transit_station_name_cn,
                  station_name_ru: p.transit_station_name_ru,
                  type: p.transit_type || "BTS",
                },
              ]
            : []),
        ];
        const hasAnyStation = selectedEntries.some(({ station, stationType }) =>
          pTransitsList.some((t) => {
            const matchesName =
              (t.station_name || "").toLowerCase() === station ||
              (t.station_name_en || "").toLowerCase() === station ||
              (t.station_name_cn || "").toLowerCase() === station ||
              (t.station_name_ru || "").toLowerCase() === station;
            if (!matchesName) return false;
            if (stationType) {
              return (t.type || "").toLowerCase() === stationType;
            }
            return true;
          })
        );
        if (!hasAnyStation) return false;
      }
    }

    return true;
  }, [searchIntent, province, type, listingType, priceType, area, expandedSelectedAreaSet, nearTrain, petFriendly, fullyFurnished, bedrooms, unitLayout, maxContract, maxTransitDist, minFloor, maxAge, resolveMinTransitMeters, resolvePropertyUnitLayout, isForeigner, companyRegistered, isHotDeal, newListing, allowAirbnb, luxuryVilla, cbd, CBD_AREAS, minPrice, maxPrice, minSize, maxSize, transitStation]);

  // Single-Pass Engine (O(N))
  const results = useMemo(() => {
    const filteredList: ApiProperty[] = [];
    const provinceMap = new Map<string, number>();
    const areaMap = new Map<string, { count: number; name_en?: string | null; name_cn?: string | null; name_ru?: string | null }>();
    const typeCounts: Record<string, number> = {};
    const listingTypeCounts: Record<string, number> = { ALL: 0, SALE: 0, RENT: 0, SALE_AND_RENT: 0 };
    const quickCounts = { nearTrain: 0, petFriendly: 0, fullyFurnished: 0, isForeigner: 0, companyRegistered: 0, isHotDeal: 0, newListing: 0, allowAirbnb: 0, cbd: 0, shortTerm: 0 };
    const bedroomCounts: Record<string, number> = { ALL: 0, "1": 0, "2": 0, "3": 0, "4+": 0 };
    const unitLayoutCounts: Record<string, number> = { ALL: 0 };
    const contractTermCounts: Record<string, number> = { ALL: 0, "1": 0, "3": 0, "6": 0, "12": 0, "24": 0, "36": 0 };
    const transitDistCounts: Record<string, number> = { "300": 0, "500": 0, "800": 0 };
    const minFloorCounts: Record<string, number> = { "10": 0, "15": 0, "20": 0 };
    const maxAgeCounts: Record<string, number> = { ALL: 0, "7": 0, "14": 0, "30": 0, "60": 0, "90": 0 };
    const nowMs = Date.now();

    // Market Price Insight (O(N) RAM benchmark by project_id and area+type — 0 egress!)
    const projRentSums = new Map<string, { sum: number; count: number }>();
    const projSaleSums = new Map<string, { sum: number; count: number }>();
    const areaRentSums = new Map<string, { sum: number; count: number }>();
    const areaSaleSums = new Map<string, { sum: number; count: number }>();
    for (const p of properties) {
      const sqm = p.size_sqm && p.size_sqm > 5 ? p.size_sqm : 0;
      if (!sqm) continue;
      const projId = (p as any).project_id as string | undefined;
      const areaKey = p.popular_area ? `${p.popular_area}|${p.property_type || "CONDO"}` : "";
      const rentPs = p.rent_price_per_sqm || (p.rental_price && p.rental_price > 0 ? p.rental_price / sqm : 0);
      const salePs = p.price_per_sqm || (p.price && p.price > 0 ? p.price / sqm : 0);
      if (rentPs > 50 && rentPs < 10000) {
        if (projId) {
          const cur = projRentSums.get(projId) || { sum: 0, count: 0 };
          cur.sum += rentPs; cur.count += 1;
          projRentSums.set(projId, cur);
        }
        if (areaKey) {
          const cur = areaRentSums.get(areaKey) || { sum: 0, count: 0 };
          cur.sum += rentPs; cur.count += 1;
          areaRentSums.set(areaKey, cur);
        }
      }
      if (salePs > 10000 && salePs < 2000000) {
        if (projId) {
          const cur = projSaleSums.get(projId) || { sum: 0, count: 0 };
          cur.sum += salePs; cur.count += 1;
          projSaleSums.set(projId, cur);
        }
        if (areaKey) {
          const cur = areaSaleSums.get(areaKey) || { sum: 0, count: 0 };
          cur.sum += salePs; cur.count += 1;
          areaSaleSums.set(areaKey, cur);
        }
      }
    }
    const stationMap = new Map<string, { count: number; type: string; name_en?: string | null; name_cn?: string | null; name_ru?: string | null }>();
    const allStationsMap = new Map<string, { type: string; name_en?: string | null; name_cn?: string | null; name_ru?: string | null }>();

    properties.forEach((p) => {
      // Collect all transit stations for metadata resolution and search select
      const pTransits: Array<{ station_name: string; type: string; station_name_en?: string | null; station_name_cn?: string | null; station_name_ru?: string | null }> = [];
      if (Array.isArray(p.nearby_transits)) {
        p.nearby_transits.forEach((t: any) => {
          if (t && (t.station_name || t.name)) {
            pTransits.push({
              station_name: t.station_name || t.name,
              type: t.type || "BTS",
              station_name_en: t.station_name_en || t.name_en || null,
              station_name_cn: t.station_name_cn || t.name_cn || null,
              station_name_ru: t.station_name_ru || t.name_ru || null,
            });
          }
        });
      }
      if (p.transit_station_name) {
        if (!pTransits.some(t => t.station_name === p.transit_station_name)) {
          pTransits.push({
            station_name: p.transit_station_name,
            type: p.transit_type || "BTS",
            station_name_en: p.transit_station_name_en || null,
            station_name_cn: p.transit_station_name_cn || null,
            station_name_ru: p.transit_station_name_ru || null,
          });
        }
      }

      pTransits.forEach((t) => {
        const key = `${t.station_name}|${t.type}`;
        if (!allStationsMap.has(key)) {
          allStationsMap.set(key, {
            type: t.type,
            name_en: t.station_name_en,
            name_cn: t.station_name_cn,
            name_ru: t.station_name_ru
          });
        }
      });

      const fullMatch = checkMatch(p);
      if (fullMatch) {
        filteredList.push(p);
      }

      // Extract stations from properties matching other active filters (disjunctive facet)
      if (checkMatch(p, ["transitStation"])) {
        pTransits.forEach((t) => {
          const key = `${t.station_name}|${t.type}`;
          const existing = stationMap.get(key);
          if (existing) {
            existing.count++;
          } else {
            stationMap.set(key, {
              count: 1,
              type: t.type,
              name_en: t.station_name_en,
              name_cn: t.station_name_cn,
              name_ru: t.station_name_ru
            });
          }
        });
      }

      if (checkMatch(p, ["province"]) && p.province) {
        const normProv = normalizeProvinceInput(p.province) || p.province;
        provinceMap.set(normProv, (provinceMap.get(normProv) || 0) + 1);
      }

      if (checkMatch(p, ["area"]) && p.popular_area && p.popular_area.trim() !== "") {
        const cleanArea = p.popular_area.trim();
        const existing = areaMap.get(cleanArea) || { count: 0, name_en: null as string | null, name_cn: null as string | null, name_ru: null as string | null };
        areaMap.set(cleanArea, { 
          count: existing.count + 1, 
          name_en: p.popular_area_en || existing.name_en,
          name_cn: p.popular_area_cn || existing.name_cn,
          name_ru: p.popular_area_ru || existing.name_ru
        });
      }

      if (checkMatch(p, ["type"]) && p.property_type) {
        typeCounts[p.property_type] = (typeCounts[p.property_type] || 0) + 1;
      }

      if (checkMatch(p, ["listingType"])) {
        listingTypeCounts.ALL++;
        if (p.listing_type === "SALE" || p.listing_type === "SALE_AND_RENT") listingTypeCounts.SALE++;
        if (p.listing_type === "RENT" || p.listing_type === "SALE_AND_RENT") listingTypeCounts.RENT++;
        if (p.listing_type === "SALE_AND_RENT") listingTypeCounts.SALE_AND_RENT++;
      }

      if (checkMatch(p, ["nearTrain"]) && (p.near_transit || (p.nearby_transits && p.nearby_transits.length > 0))) quickCounts.nearTrain++;
      if (checkMatch(p, ["petFriendly"]) && p.is_pet_friendly) quickCounts.petFriendly++;
      if (checkMatch(p, ["cbd"]) && isCbdProperty(p)) quickCounts.cbd++;
      if (checkMatch(p, ["fullyFurnished"]) && p.is_fully_furnished) quickCounts.fullyFurnished++;
      if (checkMatch(p, ["isForeigner"]) && p.is_foreigner_quota) quickCounts.isForeigner++;
      if (checkMatch(p, ["companyRegistered"]) && p.is_tax_registered) quickCounts.companyRegistered++;
      if (checkMatch(p, ["isHotDeal"]) && p.is_hot_deal) quickCounts.isHotDeal++;
      if (checkMatch(p, ["newListing"]) && isNewListing(p.created_at)) quickCounts.newListing++;
      if (checkMatch(p, ["allowAirbnb"]) && p.allow_airbnb) quickCounts.allowAirbnb++;

      if (checkMatch(p, ["maxContract"])) {
        const isRental = p.listing_type === "RENT" || p.listing_type === "SALE_AND_RENT";
        if (isRental) {
          contractTermCounts.ALL++;
          const m = p.min_contract_months;
          if (m && m > 0) {
            if (m <= 1) contractTermCounts["1"]++;
            if (m <= 3) contractTermCounts["3"]++;
            if (m <= 6) {
              contractTermCounts["6"]++;
              quickCounts.shortTerm++;
            }
            if (m <= 12) contractTermCounts["12"]++;
            if (m > 12 && m <= 24) contractTermCounts["24"]++;
            if (m > 24) contractTermCounts["36"]++;
          } else {
            // Unspecified contract on a rental defaults to 1 year (12 mo)
            contractTermCounts["12"]++;
          }
        }
      }

      if (checkMatch(p, ["maxTransitDist"])) {
        const dist = resolveMinTransitMeters(p);
        if (dist !== null) {
          if (dist <= 300) transitDistCounts["300"]++;
          if (dist <= 500) transitDistCounts["500"]++;
          if (dist <= 800) transitDistCounts["800"]++;
        }
      }

      if (checkMatch(p, ["minFloor"])) {
        const f = typeof p.floor === "number" ? p.floor : null;
        if (f !== null) {
          if (f >= 10) minFloorCounts["10"]++;
          if (f >= 15) minFloorCounts["15"]++;
          if (f >= 20) minFloorCounts["20"]++;
        }
      }

      if (checkMatch(p, ["maxAge"])) {
        maxAgeCounts.ALL++;
        const rawDate = p.updated_at || p.created_at;
        if (rawDate) {
          const ts = new Date(rawDate).getTime();
          if (Number.isFinite(ts)) {
            const ageDays = (nowMs - ts) / (24 * 60 * 60 * 1000);
            if (ageDays <= 7) maxAgeCounts["7"]++;
            if (ageDays <= 14) maxAgeCounts["14"]++;
            if (ageDays <= 30) maxAgeCounts["30"]++;
            if (ageDays <= 60) maxAgeCounts["60"]++;
            if (ageDays <= 90) maxAgeCounts["90"]++;
          }
        }
      }

      if (checkMatch(p, ["bedrooms"])) {
        bedroomCounts.ALL++;
        const beds = p.bedrooms || 0;
        if (beds >= 4) bedroomCounts["4+"]++;
        else if (beds >= 1 && beds <= 3) bedroomCounts[beds.toString()]++;
      }

      if (checkMatch(p, ["unitLayout"])) {
        unitLayoutCounts.ALL++;
        const layout = resolvePropertyUnitLayout(p);
        if (layout) {
          unitLayoutCounts[layout] = (unitLayoutCounts[layout] || 0) + 1;
        }
      }
    });

    filteredList.sort((a, b) => {
      if (sort === "NEWEST") return (b.created_at_time || 0) - (a.created_at_time || 0);
      const getPrice = (p: ApiProperty) => {
        const pSale = p.price || p.original_price || 0;
        const pRent = p.rental_price || p.original_rental_price || 0;
        if (listingType === "RENT" || priceType === "RENT") return pRent || pSale;
        return pSale || pRent;
      };
      if (sort === "PRICE_ASC") return getPrice(a) - getPrice(b);
      if (sort === "PRICE_DESC") return getPrice(b) - getPrice(a);
      if (sort === "AREA_ASC") return (a.size_sqm || 0) - (b.size_sqm || 0);
      if (sort === "AREA_DESC") return (b.size_sqm || 0) - (a.size_sqm || 0);
      return 0;
    });

    // Attach Market Discount % (only when >= 10% and <= 45% below project/area average to avoid typos)
    const enrichedFiltered = filteredList.map((p) => {
      const sqm = p.size_sqm && p.size_sqm > 5 ? p.size_sqm : 0;
      if (!sqm) return p;
      const projId = (p as any).project_id as string | undefined;
      const areaKey = p.popular_area ? `${p.popular_area}|${p.property_type || "CONDO"}` : "";
      const preferRent = listingType === "RENT" || priceType === "RENT" || (p.listing_type === "RENT");
      let discountPct: number | null = null;
      let insight: PropertyCardProps["market_insight"] = null;

      if (preferRent || (p.rental_price && !p.price)) {
        const rentPs = p.rent_price_per_sqm || (p.rental_price && p.rental_price > 0 ? p.rental_price / sqm : 0);
        if (rentPs > 50) {
          const pStat = projId ? projRentSums.get(projId) : undefined;
          const aStat = areaKey ? areaRentSums.get(areaKey) : undefined;
          const useProject = Boolean(pStat && pStat.count >= 3);
          const stat = useProject ? pStat : (aStat && aStat.count >= 4 ? aStat : undefined);
          const avg = stat ? stat.sum / stat.count : 0;
          if (avg > 0 && stat && rentPs < avg) {
            const pct = Math.round(((avg - rentPs) / avg) * 100);
            if (pct >= 10 && pct <= 45) {
              discountPct = pct;
              insight = {
                pct,
                unitRate: Math.round(rentPs),
                benchmarkRate: Math.round(avg),
                scope: useProject ? "project" : "area",
                sampleSize: stat.count,
                isRent: true,
              };
            }
          }
        }
      } else {
        const salePs = p.price_per_sqm || (p.price && p.price > 0 ? p.price / sqm : 0);
        if (salePs > 10000) {
          const pStat = projId ? projSaleSums.get(projId) : undefined;
          const aStat = areaKey ? areaSaleSums.get(areaKey) : undefined;
          const useProject = Boolean(pStat && pStat.count >= 3);
          const stat = useProject ? pStat : (aStat && aStat.count >= 4 ? aStat : undefined);
          const avg = stat ? stat.sum / stat.count : 0;
          if (avg > 0 && stat && salePs < avg) {
            const pct = Math.round(((avg - salePs) / avg) * 100);
            if (pct >= 10 && pct <= 45) {
              discountPct = pct;
              insight = {
                pct,
                unitRate: Math.round(salePs),
                benchmarkRate: Math.round(avg),
                scope: useProject ? "project" : "area",
                sampleSize: stat.count,
                isRent: false,
              };
            }
          }
        }
      }

      return discountPct !== null
        ? { ...p, market_discount_pct: discountPct, market_insight: insight }
        : p;
    });

    if (sort === "BEST_VALUE") {
      enrichedFiltered.sort((a, b) => {
        const diff = (b.market_discount_pct || 0) - (a.market_discount_pct || 0);
        if (diff !== 0) return diff;
        return (b.created_at_time || 0) - (a.created_at_time || 0);
      });
    }

    return {
      filtered: enrichedFiltered,
      availableProvinces: Array.from(provinceMap.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      availableAreas: Array.from(areaMap.entries())
        .filter(([name]) => Boolean(name && name.trim() !== ""))
        .map(([name, val]) => ({ name, count: val.count, name_en: val.name_en, name_cn: val.name_cn, name_ru: val.name_ru })),
      availableTypes: typeCounts,
      availableListingTypes: listingTypeCounts,
      availableQuickFilters: quickCounts,
      availableBedrooms: bedroomCounts,
      availableUnitLayouts: unitLayoutCounts,
      availableContractTerms: contractTermCounts,
      availableTransitDistances: transitDistCounts,
      availableMinFloors: minFloorCounts,
      availableMaxAges: maxAgeCounts,
      availableStations: Array.from(stationMap.entries()).map(([name, val]) => ({
        name,
        count: val.count,
        type: val.type,
        name_en: val.name_en,
        name_cn: val.name_cn,
        name_ru: val.name_ru
      })).sort((a, b) => b.count - a.count),
      allStations: Array.from(allStationsMap.entries()).map(([name, val]) => ({
        name,
        type: val.type,
        name_en: val.name_en,
        name_cn: val.name_cn,
        name_ru: val.name_ru
      })),
      availablePrices: undefined as Record<string, number> | undefined,
      availableSizes: undefined as Record<string, number> | undefined,
    };
  }, [properties, checkMatch, sort, listingType, priceType]);

  const finalFacets = useMemo(() => {
    if (!serverFacets) return results;
    const serverProvinces = Object.entries(serverFacets.availableProvinces || {}).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const serverAreas = Object.entries(serverFacets.availableAreas || {})
      .filter(([name]) => Boolean(name && name.trim() !== ""))
      .map(([name, val]) => ({ name, count: val.count, name_en: val.name_en, name_cn: val.name_cn, name_ru: val.name_ru }));
    const serverStations = Object.entries(serverFacets.availableStations || {}).map(([name, val]) => ({
      name,
      count: val.count,
      type: val.type,
      name_en: val.name_en,
      name_cn: val.name_cn,
      name_ru: val.name_ru
    })).sort((a, b) => b.count - a.count);

    // If we have active category/area/quick/landing filters, the local counts accurately reflect this subset.
    // Use serverFacets only when no restrictive filters are applied.
    const hasActiveRestrictions = Boolean(
      (area && area !== "ALL") ||
      (province && province !== "ALL") ||
      (type && type !== "ALL") ||
      (listingType && listingType !== "ALL") ||
      (bedrooms && bedrooms !== "ALL") ||
      (unitLayout && unitLayout !== "ALL") ||
      (maxContract && maxContract !== "ALL") ||
      (maxTransitDist && maxTransitDist !== "ALL") ||
      (minFloor && minFloor !== "ALL") ||
      (maxAge && maxAge !== "ALL") ||
      minPrice || maxPrice || minSize || maxSize ||
      keyword || searchIntent || transitStation ||
      petFriendly || luxuryVilla || cbd || nearTrain ||
      fullyFurnished || isForeigner || companyRegistered ||
      isHotDeal || newListing || allowAirbnb
    );

    // When full inventory (mapPins) is loaded in RAM (> 24 items) or any filter is active,
    // always use local counts from `results` so every badge/facet matches the exact displayed list 100%
    // (prevents e.g. Quick Filter showing 365 from serverFacets when displayed inventory is 330).
    const useLocalCounts = hasActiveRestrictions || properties.length > 24;

    // Contextual provinces: retain all provinces, but reflect matched count (0 if no listings in current filter)
    const finalProvinces = (serverProvinces.length > 0 ? serverProvinces : results.availableProvinces).map((sp) => {
      if (!useLocalCounts) return sp;
      const matched = results.availableProvinces.find((p) => p.name === sp.name);
      return {
        ...sp,
        count: matched ? matched.count : 0,
      };
    }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Contextual areas: retain all areas, but reflect matched count (0 if no listings in current filter)
    const finalAreas = (serverAreas.length > 0 ? serverAreas : results.availableAreas).map((sa) => {
      if (!useLocalCounts) return sa;
      const matched = results.availableAreas.find((a) => a.name === sa.name);
      return {
        ...sa,
        count: matched ? matched.count : 0,
      };
    }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    // Full station catalogue for metadata and dropdown discovery
    const finalAllStations = serverStations.length > 0
      ? serverStations.map(s => ({
          name: s.name,
          type: s.type,
          name_en: s.name_en,
          name_cn: s.name_cn,
          name_ru: s.name_ru
        }))
      : results.allStations;

    // Contextual transit stations: stations matching current filters have count > 0, others 0
    const cleanStationName = (s: string) => (s || "").split("|")[0].trim().toLowerCase();

    const finalStations = (serverStations.length > 0 ? serverStations : results.availableStations).map((ss) => {
      if (!useLocalCounts) return ss;
      const matched = results.availableStations.find(
        (s) => cleanStationName(s.name) === cleanStationName(ss.name)
      );
      return {
        ...ss,
        count: matched ? matched.count : 0,
      };
    }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    return {
      ...results,
      allStations: finalAllStations,
      availableProvinces: finalProvinces,
      availableAreas: finalAreas,
      availableStations: finalStations,
      availableTypes: serverFacets.availableTypes && !useLocalCounts ? serverFacets.availableTypes : results.availableTypes,
      availableListingTypes: serverFacets.availableListingTypes && !useLocalCounts ? serverFacets.availableListingTypes : results.availableListingTypes,
      availableQuickFilters: serverFacets.availableQuickFilters && !useLocalCounts
        ? { ...serverFacets.availableQuickFilters, shortTerm: results.availableQuickFilters.shortTerm }
        : results.availableQuickFilters,
      availablePrices: serverFacets.availablePrices && !useLocalCounts ? serverFacets.availablePrices : undefined,
      availableSizes: serverFacets.availableSizes && !useLocalCounts ? serverFacets.availableSizes : undefined,
    };
  }, [
    properties.length,
    results,
    serverFacets,
    area,
    province,
    type,
    listingType,
    bedrooms,
    unitLayout,
    maxContract,
    maxTransitDist,
    minFloor,
    maxAge,
    minPrice,
    maxPrice,
    minSize,
    maxSize,
    keyword,
    searchIntent,
    transitStation,
    petFriendly,
    luxuryVilla,
    cbd,
    nearTrain,
    fullyFurnished,
    isForeigner,
    companyRegistered,
    isHotDeal,
    newListing,
    allowAirbnb,
  ]);

  return {
    ...finalFacets,
    matchesFilters: checkMatch,
  };
}
