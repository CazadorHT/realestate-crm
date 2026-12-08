"use client";

import { Suspense, useEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Map as MapIcon } from "lucide-react";
import { SearchFilterBar } from "./search/SearchFilterBar";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { pushToDataLayer, GTM_EVENTS } from "@/lib/gtm";

// Hooks
import { usePropertyFilters, DefaultPropertyFilters } from "@/hooks/search/usePropertyFilters";
import { usePropertyData } from "@/hooks/search/usePropertyData";
import { usePropertyFiltering } from "@/hooks/search/usePropertyFiltering";
import { useMapPins } from "@/hooks/search/useMapPins";
import { getLocaleValue } from "@/lib/utils/locale-utils";

import { buildAreaHierarchy, expandAreaTokens } from "@/lib/utils/area-hierarchy";
import { computeSmartRelaxations } from "@/lib/utils/smart-relaxation";

// Components
import { SearchResultsHeader, type PropertyViewMode } from "./search/SearchResultsHeader";
import { PropertyGrid } from "./search/PropertyGrid";
import { NoResultsView } from "./search/NoResultsView";
import { PropertyGridSkeleton } from "./search/SearchSkeletons";
import { AiInsightRibbon } from "./search/AiInsightRibbon";
import { PropertyVectorMapLazy } from "./map/PropertyVectorMapLazy";

import { PropertyCardProps } from "./PropertyCard";
import type { SlimMapPin } from "@/lib/services/map-pins";
type ApiProperty = PropertyCardProps;

import { PropertyFacets } from "@/features/properties/types/search";

interface PropertySearchPageProps {
  initialProperties?: ApiProperty[];
  initialFacets?: PropertyFacets | null;
  initialTransitStation?: string;
  basePath?: string;
  defaultFilters?: DefaultPropertyFilters;
  initialDisplayCount?: number;
}

/**
 * [S-Tier] Property Search Page Shell
 * - Hardened with Skeleton UI (Zero CLS)
 * - Managed via Single-Pass Optimization logic
 * - Integrated Analytics Layer
 * - Zero-Egress Interactive Price Map (Grid | Split 50:50 | Full Map)
 */
export function PropertySearchPage(props: PropertySearchPageProps) {
  return (
    <Suspense
      fallback={
        <div className="max-w-screen-2xl mx-auto px-5 md:px-6 lg:px-8 py-8">
          <PropertyGridSkeleton />
        </div>
      }
    >
      <PropertySearchPageInner {...props} />
    </Suspense>
  );
}

function PropertySearchPageInner({
  initialProperties,
  initialFacets,
  initialTransitStation = "",
  basePath,
  defaultFilters,
  initialDisplayCount,
}: PropertySearchPageProps) {
  const { t, language, langPrefix } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = usePropertyFilters(initialTransitStation, basePath, defaultFilters);

  const mapExplorerHref = useMemo(() => {
    const mapBase = `${langPrefix || ""}/map`;
    return filters.queryString ? `${mapBase}?${filters.queryString}` : mapBase;
  }, [langPrefix, filters.queryString]);

  // View Mode: defaults strictly to "grid" (0 map JS & 0 map API calls unless user opens split view)
  const [viewMode, setViewMode] = useState<PropertyViewMode>(() => {
    const raw = searchParams.get("view");
    return raw === "split" ? "split" : "grid";
  });

  useEffect(() => {
    const raw = searchParams.get("view");
    if (raw === "map") {
      // Forward legacy/direct ?view=map URLs straight to dedicated /map explorer with filters preserved
      router.replace(mapExplorerHref);
      return;
    }
    if (raw === "split") {
      setViewMode("split");
    } else if (!raw) {
      setViewMode("grid");
    }
  }, [searchParams, router, mapExplorerHref]);

  const handleViewModeChange = useCallback(
    (nextMode: PropertyViewMode) => {
      setViewMode(nextMode);
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (nextMode === "grid") {
          params.delete("view");
        } else {
          params.set("view", nextMode);
        }
        const qs = params.toString();
        const path = basePath || window.location.pathname;
        window.history.replaceState(null, "", qs ? `${path}?${qs}` : path);
      }
    },
    [basePath]
  );

  // 1a. Lightweight Full-Inventory Pipeline (~15KB gzipped, cached 1 year)
  // Provides 100% full-inventory client-side parity across grid, split, and map views
  const isMapActive = viewMode !== "grid";
  // Server-rendered listings are always fresh (ISR purged on mutation). Only check IDs
  // with valid Thailand coordinates (matching map-pins.ts bounds) so listings without
  // coordinates never trigger endless cache-busting refetches to Origin.
  const freshPropertyIds = useMemo(
    () =>
      (initialProperties || [])
        .filter((p) => {
          const lat = (p as { latitude?: number | null }).latitude;
          const lng = (p as { longitude?: number | null }).longitude;
          return (
            Boolean(p.id) &&
            typeof lat === "number" &&
            typeof lng === "number" &&
            lat >= 5 &&
            lat <= 21 &&
            lng >= 97 &&
            lng <= 106
          );
        })
        .map((p) => p.id),
    [initialProperties]
  );
  const {
    pins: mapPins,
    stations: mapStations,
    isLoading: isMapPinsLoading,
  } = useMapPins(true, null, freshPropertyIds);

  // 3. Dynamic Cumulative Loading Logic (Diamond Tier)
  const ITEMS_PER_PAGE = 12;
  const INITIAL_DISPLAY_COUNT = initialDisplayCount ?? ITEMS_PER_PAGE;

  // 1b. Data Access Layer for Standard Paginated Cards (fallback only before mapPins loads in RAM)
  const { properties, facets: serverFacets, isLoading, isRefetching, isFetchingMore, loadMoreProperties } = usePropertyData(
    initialProperties,
    initialFacets,
    filters.queryString,
    mapPins.length > 0,
    INITIAL_DISPLAY_COUNT
  );

  // Full inventory for filtering & facets: prefer full inventory from mapPins if loaded, fallback to properties
  const inventorySource = useMemo(() => {
    return mapPins.length > 0 ? mapPins : properties;
  }, [mapPins, properties]);

  // 2. Optimized Analysis Logic (Paginated Grid Stream)
  const {
    filtered,
    availableProvinces,
    availableAreas,
    availableTypes,
    availableListingTypes,
    availableQuickFilters,
    availableBedrooms,
    availableUnitLayouts,
    availableContractTerms,
    availableTransitDistances,
    availableMinFloors,
    availableMaxAges,
    availablePrices,
    availableSizes,
    availableStations,
    allStations,
    matchesFilters,
  } = usePropertyFiltering(inventorySource, { ...filters, keyword: filters.debouncedKeyword }, serverFacets);

  // 2b. Full-Inventory Filtering for Map Pins (100% filter parity in RAM, 0 network requests)
  const filteredMapPins = filtered;

  // 2-Way Sync State (Card Hover <-> Map Pin & Search-as-map-moves)
  const [hoveredPropertyId, setHoveredPropertyId] = useState<string | null>(null);
  const [searchAsMove, setSearchAsMove] = useState<boolean>(true);
  const [boundsPins, setBoundsPins] = useState<SlimMapPin[]>([]);

  // 3. Dynamic Cumulative Loading State
  const [displayCount, setDisplayCount] = useState(INITIAL_DISPLAY_COUNT);
  const [splitDisplayCount, setSplitDisplayCount] = useState(INITIAL_DISPLAY_COUNT);

  // 🛡️ Industry-Standard Entity Store: Persistent lookup of rich property records (Separation of Index vs Entity)
  const propertyEntitiesRef = useRef<Map<string, ApiProperty>>(new Map());
  const hydratedRequestedIdsRef = useRef<Set<string>>(new Set());
  const [hydrationVersion, setHydrationVersion] = useState(0);

  // Build synchronous merged Entity Map during render so newly loaded +12 cards IMMEDIATELY get full image carousels
  // (Prevents stale-ref race where useMemo ran before useEffect and left cards stuck with 1-photo slim mapPins)
  const entityMap = useMemo(() => {
    const merged = new Map<string, ApiProperty>(propertyEntitiesRef.current);
    if (initialProperties && initialProperties.length > 0) {
      initialProperties.forEach((p) => {
        if (p?.id) {
          merged.set(p.id, p);
          propertyEntitiesRef.current.set(p.id, p);
          hydratedRequestedIdsRef.current.add(p.id);
        }
      });
    }
    if (properties && properties.length > 0) {
      properties.forEach((p) => {
        if (p?.id) {
          merged.set(p.id, p);
          propertyEntitiesRef.current.set(p.id, p);
          hydratedRequestedIdsRef.current.add(p.id);
        }
      });
    }
    return merged;
  }, [initialProperties, properties, hydrationVersion]);

  // Hydrate display cards with full rich entities (images, amenities, features) from the Entity Store
  const visibleProperties = useMemo(() => {
    return filtered.slice(0, displayCount).map((item) => {
      const rich = entityMap.get(item.id);
      if (!rich) return item;
      return {
        ...item,
        ...rich,
        images: (rich.images && rich.images.length > 0) ? rich.images : item.images,
      };
    });
  }, [filtered, displayCount, entityMap]);

  // In Split View: once full map pins are loaded, synchronize left-hand cards directly with map bounds/pins!
  const splitSourceList = useMemo<ApiProperty[]>(() => {
    if (mapPins.length === 0) return filtered;
    const rawMapPins = filteredMapPins as SlimMapPin[];
    return searchAsMove ? boundsPins : rawMapPins;
  }, [mapPins.length, filtered, filteredMapPins, searchAsMove, boundsPins]);

  const visibleSplitProperties = useMemo(() => {
    return splitSourceList.slice(0, splitDisplayCount).map((item) => {
      const rich = entityMap.get(item.id);
      if (!rich) return item;
      return {
        ...item,
        ...rich,
        images: (rich.images && rich.images.length > 0) ? rich.images : item.images,
      };
    });
  }, [splitSourceList, splitDisplayCount, entityMap]);

  // ⚡ On-Demand ID Hydration: Fetch full gallery images ONLY for currently visible cards missing from Entity Store
  // Covers ALL edge cases: ALL-tab PRICE_ASC sort, Split View map panning, and +12 load more — zero facet overhead!
  useEffect(() => {
    if (isLoading || isRefetching || isFetchingMore) return;

    const activeSlice =
      viewMode === "split"
        ? splitSourceList.slice(0, splitDisplayCount)
        : filtered.slice(0, displayCount);

    const missingIds = activeSlice
      .map((item) => item.id)
      .filter(
        (id) =>
          Boolean(id) &&
          !propertyEntitiesRef.current.has(id) &&
          !hydratedRequestedIdsRef.current.has(id)
      )
      .slice(0, 24);

    if (missingIds.length === 0) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      missingIds.forEach((id) => hydratedRequestedIdsRef.current.add(id));
      try {
        const sortedIds = [...missingIds].sort();
        const params = new URLSearchParams({
          ids: sortedIds.join(","),
          limit: String(sortedIds.length),
          includeFacets: "false",
          compact: "true",
        });
        const res = await fetch(`/api/public/properties?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Hydration failed: ${res.status}`);
        const data = await res.json();
        const hydratedList: ApiProperty[] = Array.isArray(data?.properties)
          ? data.properties
          : Array.isArray(data)
            ? data
            : [];

        if (hydratedList.length > 0) {
          hydratedList.forEach((p) => {
            if (p?.id) propertyEntitiesRef.current.set(p.id, p);
          });
          setHydrationVersion((v) => v + 1);
        }
      } catch (err: any) {
        // Allow re-requesting on AbortError OR transient network/server failure so cards don't stay stuck with 1 photo
        missingIds.forEach((id) => {
          if (!propertyEntitiesRef.current.has(id)) {
            hydratedRequestedIdsRef.current.delete(id);
          }
        });
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    viewMode,
    filtered,
    displayCount,
    splitSourceList,
    splitDisplayCount,
    isLoading,
    isRefetching,
    isFetchingMore,
  ]);

  // Reset split pagination when bounds or filters change
  useEffect(() => {
    setSplitDisplayCount(ITEMS_PER_PAGE);
  }, [boundsPins.length, searchAsMove]);

  // Signature for auto-fitting map bounds when user selects an area, province, or transit station
  const locationFilterSignature = useMemo(() => {
    const parts = [
      filters.province && filters.province !== "ALL" ? `p:${filters.province}` : "",
      filters.area && filters.area !== "ALL" ? `a:${filters.area}` : "",
      filters.transitStation ? `s:${filters.transitStation}` : "",
      filters.cbd ? "cbd" : "",
      filters.luxuryVilla ? "villa" : "",
    ].filter(Boolean);
    return parts.join("|");
  }, [filters.province, filters.area, filters.transitStation, filters.cbd, filters.luxuryVilla]);

  // Area hierarchy tree with parent-child cluster aggregation
  const areaHierarchy = useMemo(() => {
    return buildAreaHierarchy(availableAreas, language, getLocaleValue);
  }, [availableAreas, language]);

  // Facet count total for selected areas (expanding parent zones into sub-zones e.g. กรุงเทพกรีฑา 8 + กรุงเทพกรีฑาตัดใหม่ 2 = 10)
  const selectedAreaFacetTotal = useMemo(() => {
    if (!filters.area || filters.area === "ALL") return 0;
    const selected = filters.area.split(",").map((s: string) => s.trim()).filter(Boolean);
    if (selected.length === 0) return 0;
    const expandedTokens = expandAreaTokens(selected, areaHierarchy);
    const uniqueTokens = Array.from(new Set(expandedTokens));
    return uniqueTokens.reduce((acc: number, a: string) => {
      const facetCount = serverFacets?.availableAreas?.[a]?.count 
        ?? availableAreas.find((item: any) => item.name === a || item.name_en === a)?.count 
        ?? 0;
      return acc + facetCount;
    }, 0);
  }, [filters.area, areaHierarchy, serverFacets?.availableAreas, availableAreas]);

  // Total count for current active filter state
  const totalAvailableCount = useMemo(() => {
    // When full map dataset is loaded in RAM, filtered.length is the exact 100% truth across ALL active inventory
    if (mapPins.length > 0) {
      return viewMode === "split" && searchAsMove
        ? splitSourceList.length
        : filtered.length;
    }

    const hasSpecificPrice = Boolean(
      (filters.minPrice !== undefined && filters.minPrice !== "" && Number(filters.minPrice) > 0) ||
      (filters.maxPrice !== undefined && filters.maxPrice !== "" && Number(filters.maxPrice) > 0)
    );

    const hasSpecificBedrooms = Boolean(filters.bedrooms && filters.bedrooms !== "ALL");
    const hasSpecificType = Boolean(filters.type && filters.type !== "ALL");
    const hasKeyword = Boolean(filters.debouncedKeyword);
    const hasTransit = Boolean(filters.transitStation);
    const hasArea = Boolean(filters.area && filters.area !== "ALL");
    const hasQuickFilter = Boolean(
      filters.petFriendly ||
      filters.cbd ||
      filters.nearTrain ||
      filters.isForeigner ||
      filters.companyRegistered ||
      filters.isHotDeal ||
      filters.luxuryVilla ||
      filters.allowAirbnb ||
      (filters.maxContract && filters.maxContract !== "ALL") ||
      (filters.maxTransitDist && filters.maxTransitDist !== "ALL") ||
      (filters.minFloor && filters.minFloor !== "ALL") ||
      (filters.maxAge && filters.maxAge !== "ALL")
    );

    // 1. If user filtered by price range (and no other narrowing compound filters like keyword, bedrooms, type, area, quick filters)
    if (hasSpecificPrice && !hasSpecificBedrooms && !hasSpecificType && !hasKeyword && !hasTransit && !hasArea && !hasQuickFilter) {
      const minStr = String(filters.minPrice ?? "0");
      const maxStr = String(filters.maxPrice ?? "");
      const pt = filters.priceType || (filters.listingType !== "ALL" ? filters.listingType : "ALL") || "ALL";

      const candidateKeys = [
        `${minStr}-${maxStr}-${pt}`,
        `${minStr}-${maxStr}-RENT`,
        `${minStr}-${maxStr}-SALE`,
        `${minStr}-${maxStr}-ALL`,
      ];
      for (const k of candidateKeys) {
        if (serverFacets?.availablePrices?.[k] !== undefined) {
          return serverFacets.availablePrices[k];
        }
      }
    }

    // 2. If user filtered by property type (and no other narrowing compound filters)
    if (hasSpecificType && !hasSpecificPrice && !hasSpecificBedrooms && !hasKeyword && !hasTransit && !hasArea && !hasQuickFilter) {
      if (serverFacets?.availableTypes?.[filters.type] !== undefined) {
        return serverFacets.availableTypes[filters.type];
      }
    }

    // 3. If we have narrowing compound filters (e.g. specific keyword, bedrooms, price range, property type),
    // then local filtered.length reflects the exact intersection of these granular filters in memory
    const hasNarrowingFilters = Boolean(
      hasSpecificType ||
      hasSpecificBedrooms ||
      hasSpecificPrice ||
      hasKeyword ||
      hasTransit ||
      (filters.petFriendly && (filters.companyRegistered || filters.nearTrain || filters.isForeigner || filters.fullyFurnished || filters.isHotDeal))
    );

    if (hasNarrowingFilters) {
      return filtered.length;
    }

    // 4. Listing types
    if (filters.listingType === "RENT" && serverFacets?.availableListingTypes?.RENT !== undefined) {
      return serverFacets.availableListingTypes.RENT;
    }
    if (filters.listingType === "SALE" && serverFacets?.availableListingTypes?.SALE !== undefined) {
      return serverFacets.availableListingTypes.SALE;
    }

    // 5. Server facets total count for active query (includes area, quick filters, etc.)
    if (serverFacets?.availableListingTypes?.ALL !== undefined && serverFacets.availableListingTypes.ALL > 0) {
      return serverFacets.availableListingTypes.ALL;
    }

    // 6. Area filters fallback
    if (hasArea && selectedAreaFacetTotal > 0) {
      return selectedAreaFacetTotal;
    }

    // 7. Quick filters
    if (filters.petFriendly && serverFacets?.availableQuickFilters?.petFriendly !== undefined) {
      return serverFacets.availableQuickFilters.petFriendly;
    }
    if (filters.cbd && serverFacets?.availableQuickFilters?.cbd !== undefined) {
      return serverFacets.availableQuickFilters.cbd;
    }
    if (filters.nearTrain && serverFacets?.availableQuickFilters?.nearTrain !== undefined) {
      return serverFacets.availableQuickFilters.nearTrain;
    }
    if (filters.isForeigner && serverFacets?.availableQuickFilters?.isForeigner !== undefined) {
      return serverFacets.availableQuickFilters.isForeigner;
    }
    if (filters.companyRegistered && serverFacets?.availableQuickFilters?.companyRegistered !== undefined) {
      return serverFacets.availableQuickFilters.companyRegistered;
    }
    if (filters.isHotDeal && serverFacets?.availableQuickFilters?.isHotDeal !== undefined) {
      return serverFacets.availableQuickFilters.isHotDeal;
    }

    return serverFacets?.availableListingTypes?.ALL || filtered.length;
  }, [
    isMapActive,
    mapPins.length,
    viewMode,
    searchAsMove,
    splitSourceList.length,
    filteredMapPins.length,
    filters,
    serverFacets,
    filtered.length,
    selectedAreaFacetTotal,
  ]);

  // Can load more if we haven't displayed all local filtered properties OR if server has more properties
  const hasMore =
    visibleProperties.length < filtered.length ||
    (properties.length < totalAvailableCount && filtered.length < totalAvailableCount) ||
    (filtered.length === properties.length && properties.length >= ITEMS_PER_PAGE && properties.length % ITEMS_PER_PAGE === 0 && !isFetchingMore);

  const loadMore = useCallback(() => {
    const nextDisplayCount = displayCount + ITEMS_PER_PAGE;
    setDisplayCount(nextDisplayCount);
    // Hydrate newly revealed cards with full gallery images from server so image carousel works on +12 cards
    if (properties.length < nextDisplayCount && !isFetchingMore) {
      loadMoreProperties(nextDisplayCount);
    }
  }, [displayCount, properties.length, isFetchingMore, loadMoreProperties]);

  const loadMoreSplit = useCallback(() => {
    const nextSplitCount = splitDisplayCount + ITEMS_PER_PAGE;
    setSplitDisplayCount(nextSplitCount);
    if (properties.length < nextSplitCount && !isFetchingMore) {
      loadMoreProperties(nextSplitCount);
    }
  }, [splitDisplayCount, properties.length, isFetchingMore, loadMoreProperties]);

  // 4. Analytics Layer (Hardened Effects)
  useEffect(() => {
    if (!isLoading && properties.length === 0) {
      pushToDataLayer(GTM_EVENTS.SEARCH_NO_RESULTS, {
        keyword: filters.keyword,
        province: filters.province,
        popular_area: filters.area,
        property_type: filters.type,
      });
    }
  }, [isLoading, properties.length, filters.keyword, filters.province, filters.area, filters.type]);

  useEffect(() => {
    if (!isLoading && filtered.length > 0) {
      pushToDataLayer(GTM_EVENTS.VIEW_ITEM_LIST, {
        items_count: filtered.length,
        property_type: filters.type,
        listing_type: filters.listingType,
      });
    }
  }, [isLoading, filtered.length, filters.type, filters.listingType]);

  // Reset display count on filter changes (Only when actual filtering parameters change)
  const filterFingerprint = JSON.stringify([
    filters.debouncedKeyword, filters.type, filters.listingType, filters.minPrice, 
    filters.maxPrice, filters.area, filters.province, filters.nearTrain, 
    filters.petFriendly, filters.fullyFurnished, filters.bedrooms, 
    filters.isForeigner, filters.isHotDeal, filters.luxuryVilla, filters.cbd, filters.transitStation
  ]);
  const storageKey = `vcc_prop_count:${basePath}:${filterFingerprint}`;
  const prevFilterFingerprintRef = useRef<string | null>(null);

  // Restore persisted displayCount on page refresh / back navigation; reset only on real filter change
  useEffect(() => {
    if (prevFilterFingerprintRef.current === null) {
      prevFilterFingerprintRef.current = filterFingerprint;
      try {
        const saved = Number(sessionStorage.getItem(storageKey) || "0");
        if (saved > INITIAL_DISPLAY_COUNT && Number.isFinite(saved)) {
          const clamped = Math.min(saved, 120);
          setDisplayCount(clamped);
          setSplitDisplayCount(clamped);
          if (properties.length < clamped) {
            loadMoreProperties(clamped);
          }
        }
      } catch {
        // Ignore sessionStorage errors in restricted browsers
      }
      return;
    }

    if (prevFilterFingerprintRef.current !== filterFingerprint) {
      prevFilterFingerprintRef.current = filterFingerprint;
      setDisplayCount(INITIAL_DISPLAY_COUNT);
      setSplitDisplayCount(INITIAL_DISPLAY_COUNT);
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }
    }
  }, [filterFingerprint, storageKey, INITIAL_DISPLAY_COUNT]);

  // Persist displayCount whenever user clicks "Load More" so refresh / back keeps loaded cards
  useEffect(() => {
    if (displayCount > INITIAL_DISPLAY_COUNT) {
      try {
        sessionStorage.setItem(storageKey, String(displayCount));
      } catch {
        // Ignore
      }
    }
  }, [displayCount, storageKey]);

  // Localized Area Filter Name for NoResultsView and PropertyGrid
  const localizedAreaFilterName = useMemo(() => {
    if (!filters.area || filters.area === "ALL") return undefined;
    const tokens = filters.area.split(",").map((s: string) => s.trim()).filter(Boolean);
    return tokens
      .map((name: string) => {
        const facet = serverFacets?.availableAreas?.[name] || availableAreas.find((a: any) => a.name === name || a.name_en === name);
        if (facet) {
          return (
            getLocaleValue(
              {
                name: (facet as any).name || name,
                name_en: facet.name_en,
                name_cn: facet.name_cn,
                name_ru: facet.name_ru,
              },
              "name",
              language
            ) || name
          );
        }
        return name;
      })
      .join(", ");
  }, [filters.area, serverFacets?.availableAreas, availableAreas, language]);

  // Synchronize dynamic client browser tab document.title when area filter or language changes
  useEffect(() => {
    if (typeof window === "undefined" || !document) return;
    const siteName = "VC Connect Asset";
    if (localizedAreaFilterName) {
      if (language === "en") {
        document.title = `Properties in ${localizedAreaFilterName} for Sale & Rent | ${siteName}`;
      } else if (language === "cn") {
        document.title = `${localizedAreaFilterName} 房源出售与出租 | ${siteName}`;
      } else if (language === "ru") {
        document.title = `Недвижимость в ${localizedAreaFilterName} | ${siteName}`;
      } else {
        document.title = `อสังหาฯ ย่าน${localizedAreaFilterName} ซื้อ-เช่า | ${siteName}`;
      }
    }
  }, [localizedAreaFilterName, language]);

  const activeEndIndex =
    viewMode === "split" ? visibleSplitProperties.length : visibleProperties.length;

  const activeTotalFound =
    viewMode === "split" ? splitSourceList.length : filtered.length;

  // ⚡ Zero-Result Rescue (Smart Relaxation): only computed when filtered.length === 0 (0 cost otherwise!)
  const smartRelaxations = useMemo(() => {
    if (filtered.length > 0 || inventorySource.length === 0) return [];
    return computeSmartRelaxations({
      properties: inventorySource,
      matchesFilters,
      language,
      filters,
    });
  }, [filtered.length, inventorySource, matchesFilters, language, filters]);

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <SearchFilterBar
        {...filters}
        isLoading={isLoading}
        filteredLength={filtered.length}
        availableAreas={availableAreas}
        availableProvinces={availableProvinces}
        availableTypes={availableTypes}
        availableListingTypes={availableListingTypes}
        availableQuickFilters={availableQuickFilters}
        availablePrices={availablePrices}
        availableSizes={availableSizes}
        availableBedrooms={availableBedrooms}
        availableUnitLayouts={availableUnitLayouts}
        availableContractTerms={availableContractTerms}
        availableTransitDistances={availableTransitDistances}
        availableMinFloors={availableMinFloors}
        availableMaxAges={availableMaxAges}
        availableStations={availableStations}
        allStations={allStations}
        properties={inventorySource}
        matchesFilters={matchesFilters}
        setBulkFilters={filters.setBulkFilters}
        isShortTermPage={Boolean(basePath?.includes("/short-term-rent"))}
        lockedQuickFilters={[
          ...(basePath?.includes("/short-term-rent") || defaultFilters?.maxContract === "6"
            ? ["shortTerm"]
            : []),
          ...(basePath?.includes("/pet-friendly") || defaultFilters?.petFriendly
            ? ["petFriendly"]
            : []),
          ...(basePath?.includes("/prime-cbd") || defaultFilters?.cbd
            ? ["cbd"]
            : []),
        ]}
      />

      <div className="max-w-screen-2xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
        <SearchResultsHeader
          totalFound={activeTotalFound}
          startIndex={0}
          endIndex={activeEndIndex}
          totalAvailableCount={totalAvailableCount}
          isLoading={isLoading || isRefetching}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          mapHref={mapExplorerHref}
        />

        {filters.aiInsight && (
          <AiInsightRibbon 
            insight={filters.aiInsight} 
            onClear={() => filters.setAiInsight(null)} 
          />
        )}

        {/* MODE A: SPLIT VIEW 50:50 (Airbnb / Zillow Style with 2-Way Sync) */}
        {viewMode === "split" ? (
          <div className="lg:grid lg:grid-cols-12 lg:gap-6 items-start">
            <div className="lg:col-span-6 xl:col-span-6 min-w-0">
              {isLoading && mapPins.length === 0 ? (
                <PropertyGridSkeleton count={6} />
              ) : splitSourceList.length === 0 ? (
                searchAsMove && filteredMapPins.length > 0 ? (
                  <div className="bg-white rounded-3xl border border-slate-200/90 p-8 text-center shadow-xs my-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
                      <MapIcon className="w-6 h-6" />
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 mb-1">
                      {language === "th"
                        ? "ไม่มีทรัพย์ในกรอบแผนที่ที่คุณกำลังซูมอยู่"
                        : language === "cn"
                          ? "当前地图视野内暂无房源"
                          : language === "ru"
                            ? "В этой области карты нет объектов"
                            : "No properties in this map area"}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 mb-5">
                      {language === "th"
                        ? `แต่มีทรัพย์ที่ตรงกับตัวกรองของคุณทั้งหมด ${filteredMapPins.length} รายการในพื้นที่อื่น`
                        : language === "cn"
                          ? `但在其他区域共有 ${filteredMapPins.length} 套符合筛选条件的房源。`
                          : language === "ru"
                            ? `Однако в других районах найдено ${filteredMapPins.length} подходящих объектов.`
                            : `However, ${filteredMapPins.length} properties match your filters across other areas.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchAsMove(false)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                    >
                      {language === "th"
                        ? `แสดงทรัพย์ทั้งหมดที่ตรงเงื่อนไข (${filteredMapPins.length})`
                        : language === "cn"
                          ? `显示全部符合条件的房源 (${filteredMapPins.length})`
                          : language === "ru"
                            ? `Показать все подходящие объекты (${filteredMapPins.length})`
                            : `Show all ${filteredMapPins.length} matching properties`}
                    </button>
                  </div>
                ) : (
                  <NoResultsView
                    onClearFilters={filters.clearFilters}
                    keyword={filters.keyword}
                    onClearKeyword={() => filters.setKeyword("")}
                    areaFilterName={localizedAreaFilterName}
                    onSelectSuggestion={(text) => filters.setKeyword(text)}
                    serverAreaTotal={selectedAreaFacetTotal}
                    serverGrandTotal={totalAvailableCount}
                    onFetchMoreServer={loadMoreProperties}
                    isFetchingMore={isFetchingMore}
                    relaxations={smartRelaxations}
                    filterSnapshot={{
                      listingType: filters.listingType,
                      propertyType: filters.type,
                      area: filters.area,
                      maxPrice: filters.maxPrice,
                      minPrice: filters.minPrice,
                      bedrooms: filters.bedrooms,
                      maxContract: filters.maxContract,
                      petFriendly: filters.petFriendly,
                      nearTrain: filters.nearTrain,
                      transitStation: filters.transitStation,
                      maxTransitDist: filters.maxTransitDist,
                      minFloor: filters.minFloor,
                      keyword: filters.keyword,
                    }}
                  />
                )
              ) : (
                <>
                  <PropertyGrid
                    properties={visibleSplitProperties}
                    currentPage={1}
                    compactColumns
                    hoveredPropertyId={hoveredPropertyId}
                    onHoverProperty={setHoveredPropertyId}
                    hasMore={visibleSplitProperties.length < splitSourceList.length}
                    totalRemainingCount={Math.max(
                      0,
                      splitSourceList.length - visibleSplitProperties.length
                    )}
                    isFetchingMore={isFetchingMore}
                    loadMore={loadMoreSplit}
                    areaFilterName={localizedAreaFilterName}
                  />
                </>
              )}
            </div>

            <div className="hidden lg:block lg:col-span-6 xl:col-span-6 sticky top-[calc(var(--nav-offset,0px)+148px)] h-[calc(100dvh-var(--nav-offset,0px)-164px)] isolate z-10 rounded-3xl overflow-hidden shadow-lg border border-slate-200/90 bg-slate-100 transition-[top,height] duration-300">
              <PropertyVectorMapLazy
                filteredPins={filteredMapPins as SlimMapPin[]}
                stations={mapStations}
                isLoading={isMapPinsLoading}
                activeListingFilter={filters.priceType || filters.listingType}
                activeStationFilter={filters.transitStation}
                locationFilterSignature={locationFilterSignature}
                hoveredPropertyId={hoveredPropertyId}
                onHoverPropertyId={setHoveredPropertyId}
                enableSearchAsMove
                searchAsMove={searchAsMove}
                onSearchAsMoveChange={setSearchAsMove}
                onBoundsPinsChange={setBoundsPins}
                onFallbackToList={() => handleViewModeChange("grid")}
              />
            </div>
          </div>
        ) : /* MODE C (DEFAULT): STANDARD 4-COL GRID VIEW (0 Map Overhead) */ isLoading ||
          isRefetching ? (
          <PropertyGridSkeleton count={8} />
        ) : filtered.length === 0 ? (
          <NoResultsView
            onClearFilters={filters.clearFilters}
            keyword={filters.keyword}
            onClearKeyword={() => filters.setKeyword("")}
            areaFilterName={localizedAreaFilterName}
            onSelectSuggestion={(text) => filters.setKeyword(text)}
            serverAreaTotal={selectedAreaFacetTotal}
            serverGrandTotal={totalAvailableCount}
            onFetchMoreServer={loadMoreProperties}
            isFetchingMore={isFetchingMore}
            relaxations={smartRelaxations}
            filterSnapshot={{
              listingType: filters.listingType,
              propertyType: filters.type,
              area: filters.area,
              maxPrice: filters.maxPrice,
              minPrice: filters.minPrice,
              bedrooms: filters.bedrooms,
              maxContract: filters.maxContract,
              petFriendly: filters.petFriendly,
              nearTrain: filters.nearTrain,
              transitStation: filters.transitStation,
              maxTransitDist: filters.maxTransitDist,
              minFloor: filters.minFloor,
              keyword: filters.keyword,
            }}
          />
        ) : (
          <>
            <div>
              <PropertyGrid
                properties={visibleProperties}
                currentPage={1}
                hasMore={hasMore}
                areaRemainingCount={
                  filters.area && filters.area !== "ALL" && selectedAreaFacetTotal > 0
                    ? Math.max(0, selectedAreaFacetTotal - visibleProperties.length)
                    : Math.max(0, filtered.length - visibleProperties.length)
                }
                totalRemainingCount={Math.max(
                  0,
                  totalAvailableCount > visibleProperties.length
                    ? totalAvailableCount - visibleProperties.length
                    : hasMore
                    ? 12
                    : 0
                )}
                isFetchingMore={isFetchingMore}
                loadMore={loadMore}
                areaFilterName={localizedAreaFilterName}
                filterLabel={
                  filters.petFriendly
                    ? language === "en" ? "Pet-Friendly properties" : language === "cn" ? "允许养宠物的房源" : language === "ru" ? "объектов, разрешенных для животных" : "คอนโดเลี้ยงสัตว์ได้"
                    : filters.luxuryVilla
                    ? language === "en" ? "Luxury Villas" : language === "cn" ? "独栋奢华别墅" : language === "ru" ? "роскошных вилл" : "วิลล่าหรู"
                    : filters.cbd
                    ? language === "en" ? "Prime CBD & New CBD Properties" : language === "cn" ? "核心CBD与新CBD房源" : language === "ru" ? "CBD и New CBD объекты" : "ทำเล CBD & New CBD"
                    : undefined
                }
              />
            </div>

            {/* Load More Button */}
            {hasMore && (
              <div className="mt-12 flex flex-col items-center justify-center gap-3">
                <button
                  onClick={loadMore}
                  disabled={isFetchingMore}
                  className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-bold text-sm sm:text-base shadow-lg shadow-blue-500/25 hover:shadow-blue-500/40 transition-all duration-300 active:scale-95 cursor-pointer group"
                >
                  {isFetchingMore ? (
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{t("common.loading") || "กำลังโหลด..."}</span>
                    </div>
                  ) : (
                    <>
                      <span>
                        {language === "en"
                          ? "Load More Properties"
                          : language === "cn"
                          ? "加载更多房源"
                          : language === "ru"
                          ? "Показать еще объекты"
                          : "โหลดทรัพย์เพิ่มเติม"}
                      </span>
                      {totalAvailableCount > visibleProperties.length && (
                        <span className="px-2 py-0.5 rounded-full bg-white/20 text-xs font-semibold">
                          +{Math.min(ITEMS_PER_PAGE, totalAvailableCount - visibleProperties.length)}
                        </span>
                      )}
                    </>
                  )}
                </button>
                <p className="text-xs text-slate-500 font-medium">
                  {language === "en"
                    ? `Showing ${visibleProperties.length} of ${totalAvailableCount} properties (${totalAvailableCount - visibleProperties.length} remaining)`
                    : language === "cn"
                    ? `已显示 ${totalAvailableCount} 个房源中的 ${visibleProperties.length} 个 (还剩 ${totalAvailableCount - visibleProperties.length} 个)`
                    : language === "ru"
                    ? `Показано ${visibleProperties.length} из ${totalAvailableCount} объектов (осталось ${totalAvailableCount - visibleProperties.length})`
                    : `กำลังแสดง ${visibleProperties.length} จากทั้งหมด ${totalAvailableCount} รายการ (คงเหลืออีก ${totalAvailableCount - visibleProperties.length} รายการ)`}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile Floating Price Map CTA -> Opens Dedicated /map Explorer with Active Filters */}
      <div className="lg:hidden fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30">
        <Link
          href={mapExplorerHref}
          prefetch={false}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#1B263B]/90 hover:bg-slate-900 backdrop-blur-md text-white font-bold text-xs shadow-[0_8px_28px_rgba(27,38,59,0.35)] border border-white/15 transition-all active:scale-95 cursor-pointer"
        >
          <MapIcon className="w-4 h-4 text-blue-300" />
          <span>
            {language === "en"
              ? "Price Map"
              : language === "cn"
                ? "地图找房"
                : language === "ru"
                  ? "На карте"
                  : "ค้นหาจากแผนที่"}
          </span>
        </Link>
      </div>
    </div>
  );
}
