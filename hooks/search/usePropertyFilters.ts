"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { normalizeProvinceInput, PROVINCES } from "@/lib/utils/provinces";
import { useLanguage } from "@/components/providers/LanguageProvider";

export interface DefaultPropertyFilters {
  propertyType?: string;
  listingType?: string;
  petFriendly?: boolean;
  minPrice?: string;
  maxPrice?: string;
  luxuryVilla?: boolean;
  cbd?: boolean;
  maxContract?: string;
}

export function usePropertyFilters(
  defaultTransitStation: string = "", 
  basePath?: string,
  defaultFilters?: DefaultPropertyFilters
) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { language } = useLanguage();

  const normalizePropertyType = (val: string | null | undefined) => {
    if (!val) return "ALL";
    if (val === "OFFICE_BUILDING,COMMERCIAL_BUILDING") {
      return "OFFICE_BUILDING,COMMERCIAL_BUILDING,HOME_OFFICE";
    }
    return val;
  };

  // Filters - Init from URL
  const [keyword, setKeyword] = useState(
    () => searchParams.get("keyword") || searchParams.get("q") || ""
  );
  const [type, setType] = useState(
    () => normalizePropertyType(searchParams.get("property_type") || defaultFilters?.propertyType)
  );
  const [listingType, setListingType] = useState(
    () => searchParams.get("listing_type") || searchParams.get("listingType") || defaultFilters?.listingType || "ALL"
  );
  const [minPrice, setMinPrice] = useState(() => searchParams.get("min_price") || defaultFilters?.minPrice || "");
  const [maxPrice, setMaxPrice] = useState(() => searchParams.get("max_price") || defaultFilters?.maxPrice || "");
  const [priceType, setPriceType] = useState(
    () => searchParams.get("price_type") || "",
  );
  const normalizeSort = (val: string | null | undefined) => {
    if (!val) return "NEWEST";
    return ["NEWEST", "BEST_VALUE", "PRICE_ASC", "PRICE_DESC", "AREA_ASC", "AREA_DESC"].includes(val)
      ? val
      : "NEWEST";
  };

  const [minSize, setMinSize] = useState(() => searchParams.get("min_size") || "");
  const [maxSize, setMaxSize] = useState(() => searchParams.get("max_size") || "");
  const [sort, setSort] = useState(() => normalizeSort(searchParams.get("sort")));
  const [transitStation, setTransitStation] = useState(() => {
    const fromUrl = searchParams.get("transit_station") || "";
    if (!fromUrl) return defaultTransitStation;
    if (defaultTransitStation && defaultTransitStation.includes("|")) {
      const [defaultName] = defaultTransitStation.split("|");
      if (fromUrl.toLowerCase() === defaultName.toLowerCase()) {
        return defaultTransitStation;
      }
    }
    return fromUrl;
  });

  const [area, setArea] = useState(() => searchParams.get("popular_area") || "ALL");
  const [province, setProvince] = useState(
    () => normalizeProvinceInput(searchParams.get("province")) || "ALL",
  );
  const [nearTrain, setNearTrain] = useState(
    () => searchParams.get("near_train") === "true",
  );
  const [petFriendly, setPetFriendly] = useState(
    () => searchParams.get("pet_friendly") === "true" || (searchParams.get("pet_friendly") === null && !!defaultFilters?.petFriendly)
  );
  const [fullyFurnished, setFullyFurnished] = useState(
    () => searchParams.get("fully_furnished") === "true",
  );
  const [bedrooms, setBedrooms] = useState(
    () => searchParams.get("bedrooms") || "ALL",
  );
  const normalizeMaxContract = (val: string | null | undefined) => {
    if (!val || val === "ALL") return "ALL";
    return ["1", "3", "6", "12", "24", "36"].includes(val) ? val : "ALL";
  };
  const normalizeTransitDist = (val: string | null | undefined) => {
    if (!val || val === "ALL") return "ALL";
    return ["300", "500", "800"].includes(val) ? val : "ALL";
  };
  const normalizeMinFloor = (val: string | null | undefined) => {
    if (!val || val === "ALL") return "ALL";
    return ["10", "15", "20"].includes(val) ? val : "ALL";
  };
  const normalizeMaxAge = (val: string | null | undefined) => {
    if (!val || val === "ALL") return "ALL";
    return ["7", "14", "30", "60", "90"].includes(val) ? val : "ALL";
  };

  const [unitLayout, setUnitLayout] = useState(
    () => searchParams.get("unit_layout") || "ALL",
  );
  const [maxContract, setMaxContract] = useState(
    () => normalizeMaxContract(searchParams.get("max_contract") || defaultFilters?.maxContract),
  );
  const [maxTransitDist, setMaxTransitDist] = useState(
    () => normalizeTransitDist(searchParams.get("max_transit_dist")),
  );
  const [minFloor, setMinFloor] = useState(
    () => normalizeMinFloor(searchParams.get("min_floor")),
  );
  const [maxAge, setMaxAge] = useState(
    () => normalizeMaxAge(searchParams.get("max_age") || searchParams.get("maxAge")),
  );
  const [isForeigner, setIsForeigner] = useState(
    () => searchParams.get("foreigner") === "true",
  );
  const [companyRegistered, setCompanyRegistered] = useState(
    () => searchParams.get("company_registered") === "true",
  );
  const [isHotDeal, setIsHotDeal] = useState(
    () => searchParams.get("hot_deal") === "true",
  );
  const [newListing, setNewListing] = useState(
    () => searchParams.get("new_listing") === "true",
  );
  const [allowAirbnb, setAllowAirbnb] = useState(
    () => searchParams.get("airbnb") === "true",
  );
  const [luxuryVilla, setLuxuryVilla] = useState(
    () => searchParams.get("luxury_villa") === "true" || (searchParams.get("luxury_villa") === null && !!defaultFilters?.luxuryVilla)
  );
  const [cbd, setCbd] = useState(
    () => searchParams.get("cbd") === "true" || (searchParams.get("cbd") === null && !!defaultFilters?.cbd)
  );

  // --- Agentic AI State ---
  const [aiInsight, setAiInsight] = useState<string | null>(null);

  // --- ⚡ Performance: Keyword Debouncing (Diamond Optimization) ---
  const [debouncedKeyword, setDebouncedKeyword] = useState(keyword);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword), 400);
    return () => clearTimeout(timer);
  }, [keyword]);

  // Update state when params change (for back/forward navigation)
  useEffect(() => {
    setKeyword(searchParams.get("keyword") || searchParams.get("q") || "");
    setType(normalizePropertyType(searchParams.get("property_type") || defaultFilters?.propertyType));
    setListingType(searchParams.get("listing_type") || searchParams.get("listingType") || defaultFilters?.listingType || "ALL");
    setMinPrice(searchParams.get("min_price") || defaultFilters?.minPrice || "");
    setMaxPrice(searchParams.get("max_price") || defaultFilters?.maxPrice || "");
    setPriceType(searchParams.get("price_type") || "");
    setMinSize(searchParams.get("min_size") || "");
    setMaxSize(searchParams.get("max_size") || "");
    setSort(normalizeSort(searchParams.get("sort")));
    setArea(searchParams.get("popular_area") || "ALL");
    setProvince(normalizeProvinceInput(searchParams.get("province")) || "ALL");
    setNearTrain(searchParams.get("near_train") === "true");
    setPetFriendly(searchParams.get("pet_friendly") === "true" || (searchParams.get("pet_friendly") === null && !!defaultFilters?.petFriendly));
    setFullyFurnished(searchParams.get("fully_furnished") === "true");
    setIsForeigner(searchParams.get("foreigner") === "true");
    setCompanyRegistered(searchParams.get("company_registered") === "true");
    setIsHotDeal(searchParams.get("hot_deal") === "true");
    setAllowAirbnb(searchParams.get("airbnb") === "true");
    setNewListing(searchParams.get("new_listing") === "true");
    setBedrooms(searchParams.get("bedrooms") || "ALL");
    setUnitLayout(searchParams.get("unit_layout") || "ALL");
    setMaxContract(normalizeMaxContract(searchParams.get("max_contract") || defaultFilters?.maxContract));
    setMaxTransitDist(normalizeTransitDist(searchParams.get("max_transit_dist")));
    setMinFloor(normalizeMinFloor(searchParams.get("min_floor")));
    setMaxAge(normalizeMaxAge(searchParams.get("max_age") || searchParams.get("maxAge")));
    setLuxuryVilla(searchParams.get("luxury_villa") === "true" || (searchParams.get("luxury_villa") === null && !!defaultFilters?.luxuryVilla));
    setCbd(searchParams.get("cbd") === "true" || (searchParams.get("cbd") === null && !!defaultFilters?.cbd));
    
    const fromUrl = searchParams.get("transit_station") || "";
    if (fromUrl) {
      if (defaultTransitStation && defaultTransitStation.includes("|")) {
        const [defaultName] = defaultTransitStation.split("|");
        if (fromUrl.toLowerCase() === defaultName.toLowerCase()) {
          setTransitStation(defaultTransitStation);
        } else {
          setTransitStation(fromUrl);
        }
      } else {
        setTransitStation(fromUrl);
      }
    } else {
      setTransitStation(defaultTransitStation);
    }
    
    // Clear AI insight on manual navigation change
    setAiInsight(null);
  }, [searchParams, defaultTransitStation, defaultFilters]);
 
  // Auto-clear rental contract filter when user switches strictly to SALE
  useEffect(() => {
    if (listingType === "SALE" && maxContract !== "ALL") {
      setMaxContract("ALL");
    }
  }, [listingType, maxContract]);

  // Sync state to URL without triggering infinite router re-renders
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (keyword) params.set("keyword", keyword); else params.delete("keyword");
    if (type !== "ALL" && type !== defaultFilters?.propertyType) params.set("property_type", type); else params.delete("property_type");
    if (listingType !== "ALL" && listingType !== defaultFilters?.listingType) params.set("listing_type", listingType); else params.delete("listing_type");
    if (minPrice) params.set("min_price", minPrice); else params.delete("min_price");
    if (maxPrice) params.set("max_price", maxPrice); else params.delete("max_price");
    if (area !== "ALL") params.set("popular_area", area); else params.delete("popular_area");
    if (province !== "ALL") {
      const isThaiRoute =
        language === "th" &&
        (typeof window === "undefined" ||
          !window.location.pathname.match(/^\/(en|zh|ru)(\/|$)/));
      const urlProvince = isThaiRoute
        ? province
        : (PROVINCES[province]?.en || province);
      params.set("province", urlProvince);
    } else {
      params.delete("province");
    }
    if (nearTrain) params.set("near_train", "true"); else params.delete("near_train");
    if (petFriendly && !defaultFilters?.petFriendly) params.set("pet_friendly", "true"); else params.delete("pet_friendly");
    if (fullyFurnished) params.set("fully_furnished", "true"); else params.delete("fully_furnished");
    if (bedrooms !== "ALL") params.set("bedrooms", bedrooms); else params.delete("bedrooms");
    if (unitLayout !== "ALL") params.set("unit_layout", unitLayout); else params.delete("unit_layout");
    if (maxContract !== "ALL" && maxContract !== defaultFilters?.maxContract) params.set("max_contract", maxContract); else params.delete("max_contract");
    if (maxTransitDist !== "ALL") params.set("max_transit_dist", maxTransitDist); else params.delete("max_transit_dist");
    if (minFloor !== "ALL") params.set("min_floor", minFloor); else params.delete("min_floor");
    if (maxAge !== "ALL") params.set("max_age", maxAge); else params.delete("max_age");
    params.delete("maxAge");
    if (isForeigner) params.set("foreigner", "true"); else params.delete("foreigner");
    if (companyRegistered) params.set("company_registered", "true"); else params.delete("company_registered");
    if (isHotDeal) params.set("hot_deal", "true"); else params.delete("hot_deal");
    if (newListing) params.set("new_listing", "true"); else params.delete("new_listing");
    if (allowAirbnb) params.set("airbnb", "true"); else params.delete("airbnb");
    if (luxuryVilla && !defaultFilters?.luxuryVilla) params.set("luxury_villa", "true"); else params.delete("luxury_villa");
    if (cbd && !defaultFilters?.cbd) params.set("cbd", "true"); else params.delete("cbd");
    if (transitStation) params.set("transit_station", transitStation); else params.delete("transit_station");
    if (minSize) params.set("min_size", minSize); else params.delete("min_size");
    if (maxSize) params.set("max_size", maxSize); else params.delete("max_size");
    if (priceType && (minPrice || maxPrice)) params.set("price_type", priceType); else params.delete("price_type");
    if (sort && sort !== "NEWEST") params.set("sort", sort); else params.delete("sort");
 
    const query = params.toString();
    const currentPath = basePath || (typeof window !== "undefined" ? window.location.pathname : "/properties");
    const newSearch = query ? `?${query}` : "";
    const currentSearch = typeof window !== "undefined" ? window.location.search : "";

    // Only update URL if search string actually changed
    if (newSearch !== currentSearch) {
      const url = `${currentPath}${newSearch}`;
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", url);
      }
    }
  }, [
    keyword, type, listingType, priceType, minPrice, maxPrice, area, province,
    nearTrain, petFriendly, fullyFurnished, bedrooms, unitLayout, maxContract, maxTransitDist, minFloor, maxAge, isForeigner,
    companyRegistered, isHotDeal, newListing, allowAirbnb, luxuryVilla, cbd, minSize, maxSize, transitStation, sort,
    basePath, language, defaultFilters
  ]);

  const clearFilters = useCallback(() => {
    setKeyword("");
    setType(defaultFilters?.propertyType || "ALL");
    setListingType(defaultFilters?.listingType || "ALL");
    setMinPrice(defaultFilters?.minPrice || "");
    setMaxPrice(defaultFilters?.maxPrice || "");
    setPriceType("");
    setMinSize("");
    setMaxSize("");
    setSort("NEWEST");
    setArea("ALL");
    setProvince("ALL");
    setNearTrain(false);
    setPetFriendly(!!defaultFilters?.petFriendly);
    setFullyFurnished(false);
    setIsForeigner(false);
    setCompanyRegistered(false);
    setIsHotDeal(false);
    setNewListing(false);
    setAllowAirbnb(false);
    setLuxuryVilla(!!defaultFilters?.luxuryVilla);
    setCbd(!!defaultFilters?.cbd);
    setBedrooms("ALL");
    setUnitLayout("ALL");
    setMaxContract(defaultFilters?.maxContract || "ALL");
    setMaxTransitDist("ALL");
    setMinFloor("ALL");
    setMaxAge("ALL");
    setTransitStation(defaultTransitStation);
    setAiInsight(null);
  }, [defaultFilters, defaultTransitStation]);

  // Compute current serialized query string for instant data fetching
  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (debouncedKeyword) p.set("keyword", debouncedKeyword);
    if (type !== "ALL") p.set("property_type", type);
    if (listingType !== "ALL") p.set("listing_type", listingType);
    if (minPrice) p.set("min_price", minPrice);
    if (maxPrice) p.set("max_price", maxPrice);
    if (area !== "ALL") p.set("popular_area", area);
    if (province !== "ALL") p.set("province", province);
    if (nearTrain) p.set("near_train", "true");
    if (petFriendly) p.set("pet_friendly", "true");
    if (fullyFurnished) p.set("fully_furnished", "true");
    if (bedrooms !== "ALL") p.set("bedrooms", bedrooms);
    if (unitLayout !== "ALL") p.set("unit_layout", unitLayout);
    if (maxContract !== "ALL") p.set("max_contract", maxContract);
    if (maxTransitDist !== "ALL") p.set("max_transit_dist", maxTransitDist);
    if (minFloor !== "ALL") p.set("min_floor", minFloor);
    if (maxAge !== "ALL") p.set("max_age", maxAge);
    if (isForeigner) p.set("foreigner", "true");
    if (companyRegistered) p.set("company_registered", "true");
    if (isHotDeal) p.set("hot_deal", "true");
    if (newListing) p.set("new_listing", "true");
    if (allowAirbnb) p.set("airbnb", "true");
    if (luxuryVilla) p.set("luxury_villa", "true");
    if (cbd) p.set("cbd", "true");
    if (transitStation) p.set("transit_station", transitStation);
    if (minSize) p.set("min_size", minSize);
    if (maxSize) p.set("max_size", maxSize);
    if (priceType && (minPrice || maxPrice)) p.set("price_type", priceType);
    if (sort && sort !== "NEWEST") p.set("sort", sort);
    return p.toString();
  }, [
    debouncedKeyword, type, listingType, priceType, minPrice, maxPrice, area, province,
    nearTrain, petFriendly, fullyFurnished, bedrooms, unitLayout, maxContract, maxTransitDist, minFloor, maxAge, isForeigner,
    companyRegistered, isHotDeal, newListing, allowAirbnb, luxuryVilla, cbd, minSize, maxSize, transitStation, sort
  ]);

  /**
   * [S-Tier] Bulk Filter Update
   * Allows the AI Agent to set multiple filters in one pass.
   */
  const setBulkFilters = useCallback((updates: any) => {
    if (updates.keyword !== undefined) setKeyword(updates.keyword);
    if (updates.propertyType !== undefined) setType(updates.propertyType);
    if (updates.listingType !== undefined) setListingType(updates.listingType);
    if (updates.minPrice !== undefined) setMinPrice(updates.minPrice?.toString() || "");
    if (updates.maxPrice !== undefined) setMaxPrice(updates.maxPrice?.toString() || "");
    if (updates.area !== undefined) setArea(updates.area);
    if (updates.province !== undefined) setProvince(updates.province);
    if (updates.nearTrain !== undefined) setNearTrain(updates.nearTrain);
    if (updates.petFriendly !== undefined) setPetFriendly(updates.petFriendly);
    if (updates.fullyFurnished !== undefined) setFullyFurnished(updates.fullyFurnished);
    if (updates.bedrooms !== undefined) setBedrooms(updates.bedrooms);
    if (updates.unitLayout !== undefined) setUnitLayout(updates.unitLayout);
    if (updates.maxContract !== undefined) setMaxContract(normalizeMaxContract(updates.maxContract?.toString()));
    if (updates.maxTransitDist !== undefined) setMaxTransitDist(normalizeTransitDist(updates.maxTransitDist?.toString()));
    if (updates.minFloor !== undefined) setMinFloor(normalizeMinFloor(updates.minFloor?.toString()));
    if (updates.maxAge !== undefined) setMaxAge(normalizeMaxAge(updates.maxAge?.toString()));
    if (updates.isHotDeal !== undefined) setIsHotDeal(updates.isHotDeal);
    if (updates.newListing !== undefined) setNewListing(Boolean(updates.newListing));
    if (updates.allowAirbnb !== undefined) setAllowAirbnb(updates.allowAirbnb);
    if (updates.luxuryVilla !== undefined) setLuxuryVilla(updates.luxuryVilla);
    if (updates.cbd !== undefined) setCbd(updates.cbd);
    if (updates.transitStation !== undefined) setTransitStation(updates.transitStation);
    if (updates.aiInsight !== undefined) setAiInsight(updates.aiInsight);
  }, []);

  return {
    keyword, setKeyword,
    debouncedKeyword,
    type, setType,
    listingType, setListingType,
    minPrice, setMinPrice,
    maxPrice, setMaxPrice,
    priceType, setPriceType,
    minSize, setMinSize,
    maxSize, setMaxSize,
    sort, setSort,
    area, setArea,
    province, setProvince,
    nearTrain, setNearTrain,
    petFriendly, setPetFriendly,
    fullyFurnished, setFullyFurnished,
    bedrooms, setBedrooms,
    unitLayout, setUnitLayout,
    maxContract, setMaxContract,
    maxTransitDist, setMaxTransitDist,
    minFloor, setMinFloor,
    maxAge, setMaxAge,
    isForeigner, setIsForeigner,
    companyRegistered, setCompanyRegistered,
    isHotDeal, setIsHotDeal,
    newListing, setNewListing,
    allowAirbnb, setAllowAirbnb,
    luxuryVilla, setLuxuryVilla,
    cbd, setCbd,
    transitStation, setTransitStation,
    aiInsight, setAiInsight,
    clearFilters,
    setBulkFilters,
    queryString,
  };
}
