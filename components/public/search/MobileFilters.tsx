"use client";
import { useState, useMemo, useRef } from "react";
import Link from "next/link";
import { UNIT_LAYOUT_CONFIG, UNIT_LAYOUT_ENUM, unitLayoutLabel, MAX_CONTRACT_OPTIONS, maxContractLabel } from "@/features/properties/labels";
import { CalendarClock, ArrowUpRight, MapPin, BedDouble, Wallet } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Search,
  SlidersHorizontal,
  Sparkles,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  Minimize2,
  Maximize2,
  CircleDollarSign,
  X,
  DollarSign,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetFooter,
  SheetClose,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { MobileFilterSheet } from "./MobileFilterSheet";
import { PriceRangeSelect } from "./PriceRangeSelect";
import { AreaSizeSelect } from "./AreaSizeSelect";
import { MagicAiSearch } from "./MagicAiSearch";
import { formatStationLabel } from "@/lib/property-utils";
import { buildAreaHierarchy } from "@/lib/utils/area-hierarchy";

import {
  MdManageSearch,
  MdOutlinePets as PetIcon,
  MdWork as WorkIcon,
} from "react-icons/md";
import {
  FaFire as FireIcon,
  FaTrainSubway as TrainIcon,
  FaAirbnb,
  FaCity as CityIcon,
} from "react-icons/fa6";
import { GiEarthAmerica as EarthIcon } from "react-icons/gi";
import { RiArmchairFill as ArmchairIcon } from "react-icons/ri";
import {
  MdOutlineApartment,
  MdOutlineHouse,
  MdOutlineWarehouse,
  MdOutlineStorefront,
  MdOutlinePool,
  MdOutlineLandscape,
  MdOutlineHolidayVillage,
} from "react-icons/md";
import {
  HiOutlineBuildingOffice2,
  HiOutlineHomeModern,
  HiOutlineSquares2X2,
} from "react-icons/hi2";

const LOGO_PATHS: Record<string, string> = {
  BTS: "/images/transit/BTS-Logo.svg",
  GOLD: "/images/transit/BTS-Logo.svg",
  MRT: "/images/transit/mrt-bangkok-logo.svg",
  MRT_PURPLE: "/images/transit/mrt-bangkok-purple-logo.svg",
  MRT_YELLOW: "/images/transit/mrt-bangkok-yellow-logo.svg",
  MRT_PINK: "/images/transit/MRT_(Bangkok)_Pink_logo.svg",
  MRT_ORANGE: "/images/transit/mrt-bangkok-orange-logo.svg",
  ARL: "/images/transit/ARL_(Bangkok)_logo.svg",
  SRT_RED: "/images/transit/SRT_(Bangkok)_Red_logo.svg",
  SRT: "/images/transit/SRT_(Bangkok)_Red_logo.svg",
  BRT: "/images/transit/BRT_(Bangkok)_logo.svg",
};

const QUICK_COLOR_MAP: Record<string, { activeBg: string; activeBorder: string; activeShadow: string; iconColor: string }> = {
  blue: { activeBg: "bg-blue-600", activeBorder: "border-blue-600", activeShadow: "shadow-blue-500/20", iconColor: "text-blue-500" },
  orange: { activeBg: "bg-orange-600", activeBorder: "border-orange-600", activeShadow: "shadow-orange-500/20", iconColor: "text-orange-500" },
  emerald: { activeBg: "bg-emerald-600", activeBorder: "border-emerald-600", activeShadow: "shadow-emerald-500/20", iconColor: "text-emerald-500" },
  purple: { activeBg: "bg-purple-600", activeBorder: "border-purple-600", activeShadow: "shadow-purple-500/20", iconColor: "text-purple-500" },
  indigo: { activeBg: "bg-indigo-600", activeBorder: "border-indigo-600", activeShadow: "shadow-indigo-500/20", iconColor: "text-indigo-500" },
  rose: { activeBg: "bg-rose-600", activeBorder: "border-rose-600", activeShadow: "shadow-rose-500/20", iconColor: "text-rose-500" },
  pink: { activeBg: "bg-[#FF5A5F]", activeBorder: "border-[#FF5A5F]", activeShadow: "shadow-pink-500/20", iconColor: "text-[#FF5A5F]" },
  teal: { activeBg: "bg-teal-600", activeBorder: "border-teal-600", activeShadow: "shadow-teal-500/20", iconColor: "text-teal-600" },
};

const MobileBadge = ({
  label,
  onClear,
  variant = "blue",
  icon,
}: {
  label: string;
  onClear: () => void;
  variant?: "blue" | "slate" | "emerald" | "purple" | "rose" | "red" | "teal";
  icon?: React.ReactNode;
}) => {
  const variants = {
    blue: "bg-blue-50 border-blue-200 text-blue-700",
    slate: "bg-slate-100 border-slate-200 text-slate-700",
    emerald: "bg-emerald-50 border-emerald-200 text-emerald-700",
    purple: "bg-purple-50 border-purple-200 text-purple-700",
    rose: "bg-rose-50 border-rose-200 text-rose-700",
    red: "bg-red-50 border-red-200 text-red-700",
    teal: "bg-teal-50 border-teal-200 text-teal-700",
  };

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 px-2.5 py-1 border rounded-full text-xs font-semibold shadow-2xs whitespace-nowrap shrink-0 transition-all",
        variants[variant]
      )}
    >
      {icon}
      <span>{label}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClear();
        }}
        className="ml-0.5 p-0.5 rounded-full hover:bg-black/10 transition-colors"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};

interface MobileFiltersProps {
  keyword: string;
  setKeyword: (v: string) => void;
  province: string;
  setProvince: (v: string) => void;
  area: string;
  setArea: (v: string) => void;
  nearTrain: boolean;
  setNearTrain: (v: boolean) => void;
  petFriendly: boolean;
  setPetFriendly: (v: boolean) => void;
  fullyFurnished: boolean;
  setFullyFurnished: (v: boolean) => void;
  isForeigner: boolean;
  setIsForeigner: (v: boolean) => void;
  companyRegistered: boolean;
  setCompanyRegistered: (v: boolean) => void;
  isHotDeal: boolean;
  setIsHotDeal: (v: boolean) => void;
  newListing?: boolean;
  setNewListing?: (v: boolean) => void;
  allowAirbnb: boolean;
  setAllowAirbnb: (v: boolean) => void;
  cbd?: boolean;
  setCbd?: (v: boolean) => void;
  type: string;
  setType: (v: string) => void;
  listingType: string;
  setListingType: (v: string) => void;
  priceType?: string;
  setPriceType?: (v: string) => void;
  currentPriceOption: any;
  flatPriceOptions: any[];
  priceOptions: any[];
  priceCounts: Map<string, number>;
  minPrice?: string;
  maxPrice?: string;
  setMinPrice: (v: string) => void;
  setMaxPrice: (v: string) => void;
  currentSizeOption: any;
  sizeOptions: any[];
  sizeCounts: Map<string, number>;
  minSize?: string;
  maxSize?: string;
  setMinSize: (v: string) => void;
  setMaxSize: (v: string) => void;
  bedrooms: string;
  setBedrooms: (v: string) => void;
  unitLayout?: string;
  setUnitLayout?: (v: string) => void;
  maxContract?: string;
  setMaxContract?: (v: string) => void;
  isShortTermPage?: boolean;
  lockedQuickFilters?: string[];
  maxTransitDist?: string;
  setMaxTransitDist?: (v: string) => void;
  minFloor?: string;
  setMinFloor?: (v: string) => void;
  maxAge?: string;
  setMaxAge?: (v: string) => void;
  availableProvinces: { name: string; count: number }[];
  availableAreas: any[];
  availableTypes: Record<string, number>;
  availableListingTypes: Record<string, number>;
  filteredLength: number;
  showAllProvincesMobile: boolean;
  setShowAllProvincesMobile: (v: boolean) => void;
  showAllAreasMobile: boolean;
  setShowAllAreasMobile: (v: boolean) => void;
  sort: string;
  setSort: (v: string) => void;
  t: (key: string) => string;
  language: string;
  PROPERTY_TYPES: { value: string; label: string }[];
  availableQuickFilters: Record<string, number>;
  availableBedrooms: Record<string, number>;
  availableUnitLayouts?: Record<string, number>;
  availableContractTerms?: Record<string, number>;
  availableTransitDistances?: Record<string, number>;
  availableMinFloors?: Record<string, number>;
  availableMaxAges?: Record<string, number>;
  availableStations: {
    name: string;
    count: number;
    type: string;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
  }[];
  getProvinceName: (name: string, lang: string) => string;
  getLocaleValue: (item: any, field: string, lang: string) => string;
  MOBILE_ITEMS_LIMIT: number;
  pushToDataLayer: (event: string, params: any) => void;
  GTM_EVENTS: any;
  setBulkFilters: (updates: any) => void;
  transitStation: string;
  setTransitStation: (v: string) => void;
  allStations?: {
    name: string;
    type: string;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
  }[];
  clearFilters?: () => void;
}

export function MobileFilters({
  keyword,
  setKeyword,
  province,
  setProvince,
  area,
  setArea,
  nearTrain,
  setNearTrain,
  petFriendly,
  setPetFriendly,
  fullyFurnished,
  setFullyFurnished,
  isForeigner,
  setIsForeigner,
  companyRegistered,
  setCompanyRegistered,
  isHotDeal,
  setIsHotDeal,
  newListing = false,
  setNewListing,
  allowAirbnb,
  setAllowAirbnb,
  cbd,
  setCbd,
  type,
  setType,
  listingType,
  setListingType,
  priceType,
  setPriceType,
  currentPriceOption,
  flatPriceOptions,
  priceOptions,
  priceCounts,
  minPrice,
  maxPrice,
  setMinPrice,
  setMaxPrice,
  currentSizeOption,
  sizeOptions,
  sizeCounts,
  minSize,
  maxSize,
  setMinSize,
  setMaxSize,
  bedrooms,
  setBedrooms,
  unitLayout = "ALL",
  setUnitLayout,
  maxContract = "ALL",
  setMaxContract,
  isShortTermPage = false,
  lockedQuickFilters = [],
  maxTransitDist = "ALL",
  setMaxTransitDist,
  minFloor = "ALL",
  setMinFloor,
  maxAge = "ALL",
  setMaxAge,
  availableProvinces,
  availableAreas,
  availableTypes,
  availableListingTypes,
  availableQuickFilters,
  availableBedrooms,
  availableUnitLayouts = {},
  availableContractTerms = {},
  availableTransitDistances = {},
  availableMinFloors = {},
  availableMaxAges = {},
  availableStations,
  filteredLength,
  showAllProvincesMobile,
  setShowAllProvincesMobile,
  showAllAreasMobile,
  setShowAllAreasMobile,
  sort,
  setSort,
  t,
  language,
  PROPERTY_TYPES,
  getProvinceName,
  getLocaleValue,
  MOBILE_ITEMS_LIMIT,
  pushToDataLayer,
  GTM_EVENTS,
  setBulkFilters,
  transitStation,
  setTransitStation,
  allStations,
  clearFilters,
}: MobileFiltersProps) {
  const [trainTypeFilter, setTrainTypeFilter] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<"budget" | "location" | "specs" | "perks" | "more">("budget");
  const contentScrollRef = useRef<HTMLDivElement>(null);

  const handleSelectTab = (tabId: "budget" | "location" | "specs" | "perks" | "more") => {
    setActiveTab(tabId);
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  };

  const selectedAreaList = useMemo(() => {
    if (!area || area === "ALL") return [];
    return area.split(",").map((s) => s.trim()).filter(Boolean);
  }, [area]);

  const sortedAvailableAreas = useMemo(() => {
    const hierarchy = buildAreaHierarchy(availableAreas, language, getLocaleValue);
    return hierarchy.filter((item: any) => {
      const isSelected =
        selectedAreaList.includes(item.name) ||
        (item.children && item.children.some((c: any) => selectedAreaList.includes(c.name)));
      return item.totalCount > 0 || isSelected;
    });
  }, [availableAreas, language, getLocaleValue, selectedAreaList]);

  const hasActivePrice = Boolean(
    (minPrice && minPrice !== "0" && minPrice !== "") ||
    (maxPrice && maxPrice !== "0" && maxPrice !== "")
  );

  const hasActiveSize = Boolean(
    (minSize && minSize !== "0" && minSize !== "") ||
    (maxSize && maxSize !== "0" && maxSize !== "")
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (keyword && keyword.trim() !== "") count++;
    if (listingType && listingType !== "ALL") count++;
    if (type && type !== "ALL") count++;
    if (province && province !== "ALL") count++;
    if (selectedAreaList.length > 0) count += selectedAreaList.length;
    if (hasActivePrice) count++;
    if (hasActiveSize) count++;
    if (bedrooms && bedrooms !== "ALL") count++;
    if (unitLayout && unitLayout !== "ALL") count++;
    if (maxContract && maxContract !== "ALL") count++;
    if (maxTransitDist && maxTransitDist !== "ALL") count++;
    if (minFloor && minFloor !== "ALL") count++;
    if (maxAge && maxAge !== "ALL") count++;
    if (transitStation) count++;
    if (nearTrain) count++;
    if (petFriendly) count++;
    if (fullyFurnished) count++;
    if (isForeigner) count++;
    if (companyRegistered) count++;
    if (isHotDeal) count++;
    if (newListing) count++;
    if (allowAirbnb) count++;
    if (cbd) count++;
    return count;
  }, [
    keyword, listingType, type, province, selectedAreaList,
    hasActivePrice, hasActiveSize, bedrooms, unitLayout, maxContract, maxTransitDist, minFloor, maxAge, transitStation,
    nearTrain, petFriendly, fullyFurnished, isForeigner,
    companyRegistered, isHotDeal, newListing, allowAirbnb, cbd,
  ]);

  const hasActiveFilters = activeFilterCount > 0;

  const selectedStationCount = useMemo(() => {
    if (!transitStation) return 0;
    return transitStation.split(",").map((s) => s.trim()).filter(Boolean).length;
  }, [transitStation]);

  const filterTabs = useMemo(() => {
    const langKey =
      language === "cn" || language === "zh"
        ? "cn"
        : language === "ru"
          ? "ru"
          : language === "en"
            ? "en"
            : "th";

    const budgetCount =
      (listingType && listingType !== "ALL" ? 1 : 0) +
      (type && type !== "ALL" ? 1 : 0) +
      (hasActivePrice ? 1 : 0);

    const locationCount =
      (province && province !== "ALL" ? 1 : 0) +
      selectedAreaList.length +
      selectedStationCount +
      (maxTransitDist && maxTransitDist !== "ALL" ? 1 : 0);

    const specsCount =
      (bedrooms && bedrooms !== "ALL" ? 1 : 0) +
      (hasActiveSize ? 1 : 0) +
      (unitLayout && unitLayout !== "ALL" ? 1 : 0) +
      (minFloor && minFloor !== "ALL" ? 1 : 0);

    const perksCount =
      (nearTrain ? 1 : 0) +
      (petFriendly ? 1 : 0) +
      (cbd ? 1 : 0) +
      (fullyFurnished ? 1 : 0) +
      (isForeigner ? 1 : 0) +
      (companyRegistered ? 1 : 0) +
      (isHotDeal ? 1 : 0) +
      (newListing ? 1 : 0) +
      (allowAirbnb ? 1 : 0);

    const moreCount =
      (setMaxContract && listingType !== "SALE" && maxContract && maxContract !== "ALL" ? 1 : 0) +
      (setMaxAge && maxAge && maxAge !== "ALL" ? 1 : 0);

    const hasMoreSection = Boolean((setMaxContract && listingType !== "SALE") || setMaxAge);

    const tabs: {
      id: "budget" | "location" | "specs" | "perks" | "more";
      label: string;
      shortLabel: string;
      icon: any;
      count: number;
      accent: string;
    }[] = [
      {
        id: "budget",
        label:
          langKey === "en"
            ? "Budget & Type"
            : langKey === "cn"
              ? "预算与类型"
              : langKey === "ru"
                ? "Бюджет и тип"
                : "งบ & ประเภท",
        shortLabel:
          langKey === "en"
            ? "Budget"
            : langKey === "cn"
              ? "预算/类型"
              : langKey === "ru"
                ? "Бюджет"
                : "งบ & ประเภท",
        icon: Wallet,
        count: budgetCount,
        accent: "bg-blue-600",
      },
      {
        id: "location",
        label:
          langKey === "en"
            ? "Location & BTS"
            : langKey === "cn"
              ? "位置与地铁"
              : langKey === "ru"
                ? "Локация"
                : "ทำเล & BTS",
        shortLabel:
          langKey === "en"
            ? "Location"
            : langKey === "cn"
              ? "位置/地铁"
              : langKey === "ru"
                ? "Локация"
                : "ทำเล & BTS",
        icon: MapPin,
        count: locationCount,
        accent: "bg-sky-600",
      },
      {
        id: "specs",
        label:
          langKey === "en"
            ? "Unit Specs"
            : langKey === "cn"
              ? "户型规格"
              : langKey === "ru"
                ? "Параметры"
                : "สเปกห้อง",
        shortLabel:
          langKey === "en"
            ? "Specs"
            : langKey === "cn"
              ? "户型规格"
              : langKey === "ru"
                ? "Параметры"
                : "สเปกห้อง",
        icon: BedDouble,
        count: specsCount,
        accent: "bg-purple-600",
      },
      {
        id: "perks",
        label:
          langKey === "en"
            ? "Highlights"
            : langKey === "cn"
              ? "特色标签"
              : langKey === "ru"
                ? "Особенности"
                : "สิทธิพิเศษ",
        shortLabel:
          langKey === "en"
            ? "Perks"
            : langKey === "cn"
              ? "特色标签"
              : langKey === "ru"
                ? "Фишки"
                : "สิทธิพิเศษ",
        icon: Sparkles,
        count: perksCount,
        accent: "bg-emerald-500",
      },
    ];

    if (hasMoreSection) {
      tabs.push({
        id: "more",
        label:
          langKey === "en"
            ? "More Options"
            : langKey === "cn"
              ? "更多条件"
              : langKey === "ru"
                ? "Ещё"
                : "เพิ่มเติม",
        shortLabel:
          langKey === "en"
            ? "More"
            : langKey === "cn"
              ? "更多"
              : langKey === "ru"
                ? "Ещё"
                : "เพิ่มเติม",
        icon: SlidersHorizontal,
        count: moreCount,
        accent: "bg-teal-600",
      });
    }

    return tabs;
  }, [
    language,
    listingType,
    type,
    hasActivePrice,
    province,
    selectedAreaList.length,
    selectedStationCount,
    maxTransitDist,
    bedrooms,
    hasActiveSize,
    unitLayout,
    minFloor,
    nearTrain,
    petFriendly,
    cbd,
    fullyFurnished,
    isForeigner,
    companyRegistered,
    isHotDeal,
    newListing,
    allowAirbnb,
    setMaxContract,
    maxContract,
    setMaxAge,
    maxAge,
  ]);

  const effectiveActiveTab = filterTabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : "budget";

  const formatPrice = (p: string) => {
    const num = Number(p);
    if (!num) return p;
    return num.toLocaleString();
  };

  const handleToggleArea = (areaName: string) => {
    if (selectedAreaList.includes(areaName)) {
      const remaining = selectedAreaList.filter((s) => s !== areaName);
      setArea(remaining.length > 0 ? remaining.join(",") : "ALL");
    } else {
      const next = [...selectedAreaList, areaName];
      setArea(next.join(","));
    }
  };

  const getNormalizedType = (type: string): string => {
    const t = type.toUpperCase();
    if (t === "BTS" || t === "GOLD") return "BTS";
    if (t.startsWith("MRT")) return "MRT";
    if (t === "ARL") return "ARL";
    if (t === "SRT_RED" || t === "SRT") return "SRT";
    if (t === "BRT") return "BRT";
    return t;
  };

  const getTypeBadgeClass = (type: string): string => {
    const norm = getNormalizedType(type);
    switch (norm) {
      case "BTS":
        return "bg-emerald-600";
      case "MRT":
        return "bg-blue-800";
      case "ARL":
        return "bg-rose-600";
      case "SRT":
        return "bg-red-700";
      case "BRT":
        return "bg-teal-600";
      default:
        return "bg-slate-500";
    }
  };

  const getTypeTabClass = (type: string, isActive: boolean): string => {
    if (!isActive)
      return "bg-white text-slate-600 border-slate-200 hover:bg-slate-50";
    const norm = getNormalizedType(type);
    switch (norm) {
      case "BTS":
        return "bg-emerald-600 text-white border-emerald-600 shadow-xs";
      case "MRT":
        return "bg-blue-800 text-white border-blue-800 shadow-xs";
      case "ARL":
        return "bg-rose-600 text-white border-rose-600 shadow-xs";
      case "SRT":
        return "bg-red-700 text-white border-red-700 shadow-xs";
      case "BRT":
        return "bg-teal-600 text-white border-teal-600 shadow-xs";
      default:
        return "bg-slate-700 text-white border-slate-700 shadow-xs";
    }
  };

  const mergedStations = useMemo(() => {
    const list =
      allStations && allStations.length > 0 ? allStations : availableStations;
    const filteredList = list.filter(
      (s) => s.type !== "EXPRESSWAY" && s.type !== "MAIN_ROAD",
    );
    const cleanName = (str: string) => (str || "").split("|")[0].trim().toLowerCase();
    const countsMap = new Map<string, number>();
    availableStations.forEach((s) => {
      countsMap.set(cleanName(s.name), s.count);
    });

    return filteredList
      .map((s) => ({
        ...s,
        count: countsMap.get(cleanName(s.name)) ?? (s as any).count ?? 0,
      }))
      .filter((s) => s.count > 0 || transitStation === s.name)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [availableStations, allStations, transitStation]);

  const trainTypes = useMemo(() => {
    const list = mergedStations;
    const types = new Set(
      list
        .filter((s) => s.type !== "EXPRESSWAY" && s.type !== "MAIN_ROAD")
        .map((s) => getNormalizedType(s.type)),
    );
    return Array.from(types).filter(Boolean).sort();
  }, [mergedStations]);

  const filteredStations = useMemo(() => {
    return mergedStations.filter((station) => {
      if (
        trainTypeFilter !== "ALL" &&
        getNormalizedType(station.type) !== trainTypeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [mergedStations, trainTypeFilter]);

  const getPropertyIcon = (val: string, isActive: boolean) => {
    const iconClass = "w-4 h-4 transition-colors";
    switch (val) {
      case "ALL":
        return (
          <HiOutlineSquares2X2
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-slate-400",
            )}
          />
        );
      case "HOUSE":
        return (
          <MdOutlineHouse
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-orange-500",
            )}
          />
        );
      case "CONDO":
        return (
          <MdOutlineApartment
            className={cn(iconClass, isActive ? "text-white" : "text-blue-500")}
          />
        );
      case "OFFICE_BUILDING":
      case "HOME_OFFICE":
        return (
          <HiOutlineBuildingOffice2
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-slate-600",
            )}
          />
        );
      case "VILLA":
        return (
          <HiOutlineHomeModern
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-amber-600",
            )}
          />
        );
      case "POOL_VILLA":
        return (
          <MdOutlinePool
            className={cn(iconClass, isActive ? "text-white" : "text-cyan-500")}
          />
        );
      case "TOWNHOME":
        return (
          <MdOutlineHolidayVillage
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-emerald-600",
            )}
          />
        );
      case "LAND":
        return (
          <MdOutlineLandscape
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-stone-500",
            )}
          />
        );
      case "COMMERCIAL_BUILDING":
        return (
          <MdOutlineStorefront
            className={cn(iconClass, isActive ? "text-white" : "text-rose-500")}
          />
        );
      case "WAREHOUSE":
        return (
          <MdOutlineWarehouse
            className={cn(
              iconClass,
              isActive ? "text-white" : "text-indigo-600",
            )}
          />
        );
      default:
        return null;
    }
  };

  const renderActiveBadges = (includeClearButton = false) => (
    <>
      {keyword && keyword.trim() !== "" && (
        <MobileBadge
          label={`"${keyword}"`}
          onClear={() => setKeyword("")}
          variant="blue"
          icon={<Search className="w-3 h-3 text-blue-500" />}
        />
      )}
      {listingType !== "ALL" && (
        <MobileBadge
          label={t(`search.listing_${listingType.toLowerCase()}`)}
          onClear={() => setListingType("ALL")}
          variant="blue"
        />
      )}
      {type !== "ALL" && (
        <MobileBadge
          label={
            PROPERTY_TYPES.find((pt) => pt.value === type)?.label || type
          }
          onClear={() => setType("ALL")}
          variant="blue"
        />
      )}
      {province !== "ALL" && (
        <MobileBadge
          label={getProvinceName(province, language)}
          onClear={() => setProvince("ALL")}
          variant="slate"
        />
      )}
      {area !== "ALL" &&
        selectedAreaList.map((selectedAreaName) => {
          const found = availableAreas.find((a) => a.name === selectedAreaName);
          const label = found
            ? getLocaleValue(
                {
                  name: found.name,
                  name_en: found.name_en,
                  name_cn: found.name_cn,
                  name_ru: found.name_ru,
                },
                "name",
                language,
              )
            : selectedAreaName.replace("_", " ");
          return (
            <MobileBadge
              key={selectedAreaName}
              label={label}
              onClear={() => {
                const remaining = selectedAreaList.filter((s) => s !== selectedAreaName);
                setArea(remaining.length > 0 ? remaining.join(",") : "ALL");
              }}
              variant="slate"
            />
          );
        })}
      {hasActivePrice && (
        <MobileBadge
          label={
            minPrice && maxPrice
              ? `${formatPrice(minPrice)} - ${formatPrice(maxPrice)}`
              : minPrice
                ? `> ${formatPrice(minPrice)}`
                : `< ${formatPrice(maxPrice!)}`
          }
          onClear={() => {
            setMinPrice("");
            setMaxPrice("");
            setPriceType && setPriceType("");
          }}
          variant="emerald"
          icon={<DollarSign className="w-3 h-3" />}
        />
      )}
      {hasActiveSize && (
        <MobileBadge
          label={
            minSize && maxSize
              ? `${minSize} - ${maxSize} sqm`
              : minSize
                ? `> ${minSize} sqm`
                : `< ${maxSize} sqm`
          }
          onClear={() => {
            setMinSize("");
            setMaxSize("");
          }}
          variant="emerald"
          icon={<Maximize2 className="w-3 h-3" />}
        />
      )}
      {bedrooms !== "ALL" && (
        <MobileBadge
          label={
            bedrooms === "4+"
              ? `4+ ${t("search.bedrooms")}`
              : `${bedrooms} ${t("search.bedrooms")}`
          }
          onClear={() => setBedrooms("ALL")}
          variant="purple"
        />
      )}
      {unitLayout && unitLayout !== "ALL" && setUnitLayout && (
        <MobileBadge
          label={unitLayoutLabel(unitLayout, language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th")}
          onClear={() => setUnitLayout("ALL")}
          variant="purple"
        />
      )}
      {maxContract && maxContract !== "ALL" && setMaxContract && (
        <MobileBadge
          label={maxContractLabel(maxContract, language === "cn" || language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th")}
          onClear={() => setMaxContract("ALL")}
          variant="teal"
          icon={<CalendarClock className="w-3 h-3" />}
        />
      )}
      {maxTransitDist && maxTransitDist !== "ALL" && setMaxTransitDist && (
        <MobileBadge
          label={
            language === "en"
              ? `≤ ${maxTransitDist}m BTS/MRT`
              : language === "cn" || language === "zh"
                ? `BTS/MRT ≤ ${maxTransitDist}米`
                : language === "ru"
                  ? `BTS/MRT ≤ ${maxTransitDist}м`
                  : `รถไฟฟ้า ≤ ${maxTransitDist} ม.`
          }
          onClear={() => setMaxTransitDist("ALL")}
          variant="blue"
        />
      )}
      {minFloor && minFloor !== "ALL" && setMinFloor && (
        <MobileBadge
          label={
            language === "en"
              ? `Floor ${minFloor}+`
              : language === "cn" || language === "zh"
                ? `${minFloor}层+`
                : language === "ru"
                  ? `Этаж ${minFloor}+`
                  : `ชั้น ${minFloor}+`
          }
          onClear={() => setMinFloor("ALL")}
          variant="slate"
        />
      )}
      {maxAge && maxAge !== "ALL" && setMaxAge && (
        <MobileBadge
          label={
            language === "en"
              ? `≤ ${maxAge}d`
              : language === "cn" || language === "zh"
                ? `近${maxAge}天`
                : language === "ru"
                  ? `≤ ${maxAge} дн.`
                  : `≤ ${maxAge} วัน`
          }
          onClear={() => setMaxAge("ALL")}
          variant="emerald"
        />
      )}
      {transitStation &&
        transitStation
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((stationVal) => (
            <MobileBadge
              key={stationVal}
              label={stationVal.split("|")[0].replace(/_/g, " ")}
              onClear={() => {
                const remaining = transitStation
                  .split(",")
                  .map((s) => s.trim())
                  .filter((s) => s && s !== stationVal);
                setTransitStation(remaining.join(","));
              }}
              variant="blue"
              icon={<TrainIcon className="w-3 h-3" />}
            />
          ))}
      {nearTrain && (
        <MobileBadge
          label={t("search.near_train")}
          onClear={() => setNearTrain(false)}
          variant="blue"
        />
      )}
      {petFriendly && (
        <MobileBadge
          label={t("search.pet_allowed")}
          onClear={() => setPetFriendly(false)}
          variant="emerald"
          icon={<PetIcon className="w-3 h-3" />}
        />
      )}
      {cbd && (
        <MobileBadge
          label={t("search.cbd_location")}
          onClear={() => setCbd && setCbd(false)}
          variant="emerald"
          icon={<CityIcon className="w-3 h-3" />}
        />
      )}
      {fullyFurnished && (
        <MobileBadge
          label={t("search.fully_furnished")}
          onClear={() => setFullyFurnished(false)}
          variant="emerald"
        />
      )}
      {isForeigner && (
        <MobileBadge
          label={t("search.foreigner")}
          onClear={() => setIsForeigner(false)}
          variant="purple"
        />
      )}
      {companyRegistered && (
        <MobileBadge
          label={t("search.company_registered")}
          onClear={() => setCompanyRegistered(false)}
          variant="blue"
        />
      )}
      {isHotDeal && (
        <MobileBadge
          label={t("search.hot_deal")}
          onClear={() => setIsHotDeal(false)}
          variant="rose"
          icon={<FireIcon className="w-3 h-3" />}
        />
      )}
      {newListing && setNewListing && (
        <MobileBadge
          label={t("search.new_listing")}
          onClear={() => setNewListing(false)}
          variant="emerald"
          icon={<Sparkles className="w-3 h-3" />}
        />
      )}
      {allowAirbnb && (
        <MobileBadge
          label={t("search.allow_airbnb")}
          onClear={() => setAllowAirbnb(false)}
          variant="rose"
        />
      )}
      {includeClearButton && clearFilters && (
        <button
          type="button"
          onClick={clearFilters}
          className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200/80 px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 hover:bg-rose-100 transition-colors ml-1 cursor-pointer"
        >
          {t("search.clear_all") || "ล้างทั้งหมด"}
        </button>
      )}
    </>
  );

  return (
    <>
      <div className="xl:hidden flex items-center gap-2.5">
        <div className="flex-1 min-w-0">
          <MagicAiSearch keyword={keyword} setKeyword={setKeyword} className="h-12 p-0 md:p-1.5 pl-3.5 w-full" />
        </div>
        {/* Sort by */}
        <Sheet>
          <SheetTrigger asChild>
            <Button
              variant="outline"
              className="h-12 w-12 p-0 rounded-xl border-slate-200 bg-white shadow-sm shrink-0"
            >
              <ArrowUpNarrowWide className="h-5 w-5 text-slate-600" />
            </Button>
          </SheetTrigger>
          <SheetContent
            side="bottom"
            className="h-auto rounded-t-2xl flex flex-col p-0 bg-slate-50 overflow-hidden"
          >
            <SheetHeader className="px-6 py-4 border-b border-slate-100 bg-white text-slate-900">
              <SheetTitle>{t("search.sort_by")}</SheetTitle>
            </SheetHeader>
            <div className="p-4 pb-12 space-y-2">
              {[
                {
                  value: "NEWEST",
                  label: t("search.sort_newest"),
                  icon: Sparkles,
                  color: "text-amber-500",
                },
                {
                  value: "BEST_VALUE",
                  label:
                    language === "en"
                      ? "💎 Best Value (Below Market)"
                      : language === "cn" || language === "zh"
                        ? "💎 最具性价比（低于均价）"
                        : language === "ru"
                          ? "💎 Лучшая цена (Ниже рынка)"
                          : "💎 คุ้มค่าที่สุด (ถูกกว่าตลาด)",
                  icon: Sparkles,
                  color: "text-emerald-600",
                },
                {
                  value: "PRICE_ASC",
                  label: t("search.sort_price_asc"),
                  icon: ArrowUpNarrowWide,
                  color: "text-emerald-500",
                },
                {
                  value: "PRICE_DESC",
                  label: t("search.sort_price_desc"),
                  icon: ArrowDownWideNarrow,
                  color: "text-rose-500",
                },
                {
                  value: "AREA_ASC",
                  label: t("search.sort_area_asc"),
                  icon: Minimize2,
                  color: "text-blue-500",
                },
                {
                  value: "AREA_DESC",
                  label: t("search.sort_area_desc"),
                  icon: Maximize2,
                  color: "text-indigo-500",
                },
              ].map((opt) => (
                <SheetClose asChild key={opt.value}>
                  <button
                    onClick={() => setSort(opt.value)}
                    className={cn(
                      "w-full flex items-center justify-between p-4 rounded-xl border transition-all",
                      sort === opt.value
                        ? "bg-blue-600 text-white border-blue-600 shadow-md"
                        : "bg-white text-slate-700 border-slate-200 hover:border-blue-300",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <opt.icon
                        className={cn(
                          "h-5 w-5",
                          sort === opt.value ? "text-white" : opt.color,
                        )}
                      />
                      <span className="font-medium text-sm">{opt.label}</span>
                    </div>
                    {sort === opt.value && (
                      <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_white]" />
                    )}
                  </button>
                </SheetClose>
              ))}
            </div>
            <div className="h-4 bg-slate-50" />
          </SheetContent>
        </Sheet>
        {/* Filter */}
        <Sheet>
          <SheetTrigger asChild>
            <Button
              variant="outline"
              className="h-12 w-12 p-0 rounded-xl border-slate-200 bg-white shadow-sm shrink-0 relative"
            >
              <SlidersHorizontal className="h-5 w-5 text-slate-600" />
              {activeFilterCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </SheetTrigger>
          <SheetContent
            side="bottom"
            className="h-[82vh] md:h-[78vh] rounded-t-2xl flex flex-col p-0 bg-white overflow-hidden"
          >
            <SheetHeader className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 bg-white text-slate-900 flex flex-row items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-50 rounded-xl">
                  <MdManageSearch className="h-5 w-5 text-blue-600" />
                </div>
                <SheetTitle className="text-lg sm:text-xl font-semibold text-slate-900 flex items-center gap-2">
                  <span>{t("search.filter_title")}</span>
                  {activeFilterCount > 0 && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                      {activeFilterCount}
                    </span>
                  )}
                </SheetTitle>
              </div>
              {hasActiveFilters && clearFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-600 px-2.5 py-1.5 rounded-lg bg-rose-50/80 hover:bg-rose-100 transition-colors cursor-pointer mr-7"
                >
                  {t("search.clear_all") || "ล้างทั้งหมด"}
                </button>
              )}
            </SheetHeader>

            {/* Master-Detail Split View: Left Vertical Tabs + Right Content Pane */}
            <div className="flex-1 flex min-h-0 overflow-hidden bg-slate-50/60">
              {/* Left Vertical Navigation Rail */}
              <nav
                aria-label={t("search.filter_title")}
                className="w-[88px] sm:w-[148px] md:w-[200px] shrink-0 bg-slate-100/80 border-r border-slate-200/80 overflow-y-auto py-2 space-y-1 no-scrollbar"
              >
                {filterTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = effectiveActiveTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectTab(tab.id)}
                      className={cn(
                        "w-full relative flex flex-col sm:flex-row items-center sm:justify-between gap-1 sm:gap-2.5 px-1.5 sm:px-3.5 py-3 sm:py-3.5 text-center sm:text-left transition-all cursor-pointer",
                        isActive
                          ? "bg-white text-blue-600 font-semibold shadow-2xs"
                          : "text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 font-medium",
                      )}
                    >
                      {isActive && (
                        <span
                          className={cn(
                            "absolute left-0 top-2 bottom-2 w-1 rounded-r-full",
                            tab.accent,
                          )}
                        />
                      )}
                      <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2.5 min-w-0">
                        <Icon
                          className={cn(
                            "w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0",
                            isActive ? "text-blue-600" : "text-slate-400",
                          )}
                        />
                        <span className="text-[11px] sm:text-xs md:text-sm leading-tight truncate max-w-full">
                          <span className="sm:hidden">{tab.shortLabel}</span>
                          <span className="hidden sm:inline">{tab.label}</span>
                        </span>
                      </div>
                      {tab.count > 0 && (
                        <span
                          className={cn(
                            "sm:static absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0",
                            isActive
                              ? "bg-blue-600 text-white"
                              : "bg-blue-100 text-blue-700",
                          )}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Right Content Panel */}
              <div
                ref={contentScrollRef}
                className="flex-1 overflow-y-auto p-3.5 sm:p-5 bg-white space-y-6"
              >
                {/* TAB 1: BUDGET & PROPERTY TYPE */}
                {effectiveActiveTab === "budget" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    {/* Needs Zone (Buy / Rent) */}
                    <div className="space-y-2.5">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-blue-600 rounded-full" />
                        {t("search.needs")}
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-200/80">
                        {[
                          { val: "ALL", label: t("common.all") },
                          { val: "SALE", label: t("search.buy") },
                          { val: "RENT", label: t("search.rent") },
                          { val: "SALE_AND_RENT", label: t("search.rent_buy") },
                        ].map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => {
                              const nextVal = listingType === opt.val && opt.val !== "ALL" ? "ALL" : opt.val;
                              setListingType(nextVal);
                              pushToDataLayer(GTM_EVENTS.SEARCH_FILTER, {
                                filter_type: "listing_type",
                                filter_value: nextVal,
                                province,
                                popular_area: area,
                                item_category: type,
                                listing_type: nextVal,
                              });
                            }}
                            className={cn(
                              "py-1 h-10 text-xs font-medium rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                              listingType === opt.val
                                ? opt.val === "SALE"
                                  ? "bg-emerald-600 text-white shadow-sm shadow-emerald-500/20"
                                  : opt.val === "RENT"
                                    ? "bg-blue-600 text-white shadow-sm shadow-blue-500/20"
                                    : opt.val === "SALE_AND_RENT"
                                      ? "bg-purple-600 text-white shadow-sm shadow-purple-500/20"
                                      : "bg-slate-700 text-white shadow-sm shadow-slate-700/20"
                                : opt.val === "SALE"
                                  ? "bg-white text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"
                                  : opt.val === "RENT"
                                    ? "bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                                    : opt.val === "SALE_AND_RENT"
                                      ? "bg-white text-slate-600 hover:bg-purple-50 hover:text-purple-700"
                                      : "bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                            )}
                          >
                            <span>{opt.label}</span>
                            {availableListingTypes[opt.val] > 0 && (
                              <span
                                className={cn(
                                  "text-[10px] font-semibold px-1.5 py-0.5 rounded-full transition-all",
                                  listingType === opt.val
                                    ? "bg-white/20 text-white"
                                    : "bg-blue-50 text-blue-600 border border-blue-200/60",
                                )}
                              >
                                {availableListingTypes[opt.val]}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Price Range */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                        {t("search.price_range")}
                      </label>
                      <PriceRangeSelect
                        currentPriceOption={currentPriceOption}
                        flatPriceOptions={flatPriceOptions}
                        priceOptions={priceOptions}
                        priceCounts={priceCounts}
                        minPrice={minPrice}
                        maxPrice={maxPrice}
                        listingType={listingType}
                        priceType={priceType}
                        setMinPrice={setMinPrice}
                        setMaxPrice={setMaxPrice}
                        setPriceType={setPriceType}
                        placeholder={t("search.price_range")}
                        className="w-full"
                        isMobile
                      />
                    </div>

                    {/* Property Type */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-indigo-500 rounded-full" />
                        {t("search.property_type")}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {PROPERTY_TYPES
                          .filter((pt) => {
                            const count = pt.value.includes(",")
                              ? pt.value.split(",").reduce((sum, val) => sum + (availableTypes[val] || 0), 0)
                              : (availableTypes[pt.value] || 0);
                            return pt.value === "ALL" || count > 0 || type === pt.value;
                          })
                          .map((pt) => {
                            const count = pt.value.includes(",")
                              ? pt.value.split(",").reduce((sum, val) => sum + (availableTypes[val] || 0), 0)
                              : (availableTypes[pt.value] || 0);
                            const hasItems = pt.value === "ALL" || count > 0;
                            const isActive = type === pt.value;

                            return (
                              <button
                                key={pt.value}
                                type="button"
                                disabled={!hasItems}
                                onClick={() => {
                                  const nextType = isActive && pt.value !== "ALL" ? "ALL" : pt.value;
                                  setType(nextType);
                                  pushToDataLayer(GTM_EVENTS.SEARCH_FILTER, {
                                    filter_type: "property_type",
                                    filter_value: nextType,
                                    province,
                                    popular_area: area,
                                    item_category: nextType,
                                    listing_type: listingType,
                                  });
                                }}
                                className={cn(
                                  "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-2 cursor-pointer",
                                  isActive
                                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                                    : hasItems
                                      ? "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-blue-300"
                                      : "bg-slate-50 text-slate-300 border-transparent opacity-50 cursor-not-allowed",
                                )}
                              >
                                {getPropertyIcon(pt.value, isActive)}
                                <span>{pt.label}</span>
                                {count > 0 && pt.value !== "ALL" && (
                                  <span
                                    className={cn(
                                      "text-[10px] font-semibold px-1.5 py-0.5 rounded-full",
                                      isActive
                                        ? "bg-white/20 text-white"
                                        : "bg-blue-50 text-blue-600 border border-blue-200/60",
                                    )}
                                  >
                                    {count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: LOCATION & BTS/MRT */}
                {effectiveActiveTab === "location" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    {/* Province */}
                    <div className="space-y-2.5">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-blue-600 rounded-full" />
                        {t("search.province")}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setProvince("ALL");
                            setArea("ALL");
                          }}
                          className={cn(
                            "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-2 cursor-pointer",
                            province === "ALL"
                              ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                              : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-blue-300",
                          )}
                        >
                          {t("search.all_provinces")}
                        </button>
                        {availableProvinces
                          .filter((p) => p.count > 0 || province === p.name)
                          .slice(
                            0,
                            showAllProvincesMobile ? undefined : MOBILE_ITEMS_LIMIT,
                          )
                          .map((p) => (
                            <button
                              key={p.name}
                              type="button"
                              onClick={() => {
                                const nextProvince = province === p.name ? "ALL" : p.name;
                                setProvince(nextProvince);
                                setArea("ALL");
                                if (nextProvince !== "ALL" && nextProvince !== "กรุงเทพมหานคร" && nextProvince !== "Bangkok") {
                                  setTransitStation("");
                                }
                              }}
                              className={cn(
                                "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-2 cursor-pointer",
                                province === p.name
                                  ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                                  : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-blue-300",
                              )}
                            >
                              <span>{getProvinceName(p.name, language)}</span>
                              <span
                                className={cn(
                                  "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                  province === p.name
                                    ? "bg-white/20 text-white"
                                    : "bg-emerald-50 text-emerald-600",
                                )}
                              >
                                {p.count}
                              </span>
                            </button>
                          ))}
                        {availableProvinces.length > MOBILE_ITEMS_LIMIT && (
                          <button
                            type="button"
                            onClick={() => setShowAllProvincesMobile(!showAllProvincesMobile)}
                            className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold text-blue-600 bg-blue-50 hover:bg-blue-100/80 transition-all border border-blue-100 flex items-center gap-1 cursor-pointer"
                          >
                            {showAllProvincesMobile
                              ? t("search.show_less") || "แสดงน้อยลง"
                              : `+${availableProvinces.length - MOBILE_ITEMS_LIMIT} ${t("search.show_more") || "แสดงเพิ่มเติม"}`}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Area / Location */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-sky-500 rounded-full" />
                        {t("search.location")}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setArea("ALL")}
                          className={cn(
                            "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-2 cursor-pointer",
                            area === "ALL" || selectedAreaList.length === 0
                              ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                              : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-blue-300",
                          )}
                        >
                          {t("search.all_locations")}
                        </button>
                        {sortedAvailableAreas
                          .slice(0, showAllAreasMobile ? undefined : MOBILE_ITEMS_LIMIT)
                          .map((a) => {
                            const hasChildren = a.children && a.children.length > 0;
                            const isSelected = selectedAreaList.includes(a.name);
                            const selectedChildrenCount = hasChildren
                              ? a.children.filter((c: any) => selectedAreaList.includes(c.name)).length
                              : 0;
                            const isAnySelected = isSelected || selectedChildrenCount > 0;

                            return (
                              <div
                                key={a.name}
                                className={cn(
                                  "flex flex-wrap items-center gap-1.5 rounded-2xl transition-all",
                                  hasChildren && isAnySelected ? "p-1 bg-blue-50/40 border border-blue-100/60" : "",
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleToggleArea(a.name)}
                                  className={cn(
                                    "px-3 py-1.5 rounded-xl text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer",
                                    isSelected
                                      ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                                      : selectedChildrenCount > 0
                                        ? "bg-blue-50 text-blue-700 border-blue-200 font-semibold"
                                        : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-blue-300",
                                  )}
                                >
                                  {isSelected && (
                                    <svg
                                      className="w-3.5 h-3.5 animate-in zoom-in-50 text-white"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={3}
                                        d="M5 13l4 4L19 7"
                                      />
                                    </svg>
                                  )}
                                  <span>{a.localizedName}</span>
                                  {selectedChildrenCount > 0 && !isSelected ? (
                                    <span
                                      className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-600 text-white leading-none shadow-2xs"
                                      title={`${selectedChildrenCount} sub-areas selected`}
                                    >
                                      {selectedChildrenCount}
                                    </span>
                                  ) : (
                                    <span
                                      className={cn(
                                        "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                        isSelected
                                          ? "bg-white/20 text-white"
                                          : "bg-emerald-50 text-emerald-600",
                                      )}
                                    >
                                      {a.totalCount}
                                    </span>
                                  )}
                                </button>

                                {hasChildren &&
                                  a.children
                                    .filter((c: any) => c.count > 0 || selectedAreaList.includes(c.name))
                                    .map((c: any) => {
                                      const isChildSelected = selectedAreaList.includes(c.name);
                                      return (
                                        <button
                                          key={c.name}
                                          type="button"
                                          onClick={() => handleToggleArea(c.name)}
                                          className={cn(
                                            "px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer",
                                            isChildSelected
                                              ? "bg-blue-600 text-white border-blue-600 shadow-xs font-semibold"
                                              : "bg-slate-100/70 text-slate-600 border-slate-200 hover:border-blue-300",
                                          )}
                                        >
                                          {isChildSelected && (
                                            <svg
                                              className="w-3 h-3 text-white"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={3}
                                                d="M5 13l4 4L19 7"
                                              />
                                            </svg>
                                          )}
                                          <span>{c.localizedName}</span>
                                          <span className={isChildSelected ? "text-[10px] text-white/80" : "text-[10px] opacity-75"}>
                                            ({c.count})
                                          </span>
                                        </button>
                                      );
                                    })}
                              </div>
                            );
                          })}
                        {sortedAvailableAreas.length > MOBILE_ITEMS_LIMIT && (
                          <button
                            type="button"
                            onClick={() => setShowAllAreasMobile(!showAllAreasMobile)}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100/80 transition-all border border-blue-100 flex items-center gap-1 cursor-pointer"
                          >
                            {showAllAreasMobile
                              ? t("search.show_less") || "แสดงน้อยลง"
                              : `+${sortedAvailableAreas.length - MOBILE_ITEMS_LIMIT} ${t("search.show_more") || "แสดงเพิ่มเติม"}`}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* BTS / MRT Stations */}
                    {availableStations.length > 0 && (
                      <div className="bg-blue-50/50 p-3.5 rounded-2xl border border-blue-100/70 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-bold text-blue-700 flex items-center gap-1.5">
                            <TrainIcon className="w-3.5 h-3.5" />
                            {t("search.select_station")}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => !lockedQuickFilters.includes("nearTrain") && setNearTrain(!nearTrain)}
                              className={cn(
                                "px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer",
                                nearTrain
                                  ? "bg-blue-600 text-white border-blue-600"
                                  : "bg-white text-slate-600 border-slate-200 hover:border-blue-300",
                              )}
                            >
                              {t("search.near_train")}
                            </button>
                            {transitStation && (
                              <button
                                type="button"
                                onClick={() => setTransitStation("")}
                                className="text-[11px] font-medium text-blue-600 hover:text-blue-800 underline cursor-pointer"
                              >
                                {t("search.clear")}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Train Type Tabs */}
                        <div className="flex flex-nowrap overflow-x-auto gap-1.5 pb-1 -mx-1 px-1 scrollbar-hide">
                          <button
                            type="button"
                            onClick={() => setTrainTypeFilter("ALL")}
                            className={cn(
                              "px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all border shrink-0 cursor-pointer",
                              trainTypeFilter === "ALL"
                                ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50",
                            )}
                          >
                            {t("search.all")}
                          </button>
                          {trainTypes.map((trType: string) => {
                            const logoPath = LOGO_PATHS[trType];
                            return (
                              <button
                                key={trType}
                                type="button"
                                onClick={() => setTrainTypeFilter(trType)}
                                className={cn(
                                  "px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition-all border shrink-0 flex items-center gap-1.5 cursor-pointer",
                                  getTypeTabClass(trType, trainTypeFilter === trType),
                                )}
                              >
                                {logoPath && (
                                  <div className="w-5 h-5 rounded-md bg-white border border-slate-200/50 flex items-center justify-center p-0.5 shrink-0">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={logoPath}
                                      alt={trType}
                                      className="w-full h-full object-contain"
                                    />
                                  </div>
                                )}
                                <span>{trType}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid grid-rows-3 grid-flow-col overflow-x-auto gap-2 pb-1 -mx-1 px-1 scrollbar-hide">
                          {filteredStations.map((s: any) => {
                            const selectedList = transitStation
                              ? transitStation.split(",").map((x) => x.trim()).filter(Boolean)
                              : [];
                            const isStationSelected = selectedList.includes(s.name);
                            return (
                              <button
                                key={s.name}
                                type="button"
                                onClick={() => {
                                  const next = isStationSelected
                                    ? selectedList.filter((x) => x !== s.name)
                                    : [...selectedList, s.name];
                                  setTransitStation(next.join(","));
                                }}
                                className={cn(
                                  "flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all border shadow-2xs cursor-pointer",
                                  isStationSelected
                                    ? "bg-blue-600 border-blue-600 text-white shadow-blue-200"
                                    : "bg-white border-slate-200/80 text-slate-700 hover:border-blue-300",
                                )}
                              >
                                {isStationSelected && (
                                  <svg
                                    className="w-3.5 h-3.5 animate-in zoom-in-50 text-white shrink-0"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={3}
                                      d="M5 13l4 4L19 7"
                                    />
                                  </svg>
                                )}
                                {(() => {
                                  const logoPath = LOGO_PATHS[s.type.toUpperCase()];
                                  if (logoPath) {
                                    return (
                                      <div className="w-6 h-6 rounded-md bg-white border border-slate-200/50 flex items-center justify-center p-0.5 shrink-0">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={logoPath}
                                          alt={s.type}
                                          className="w-full h-full object-contain"
                                        />
                                      </div>
                                    );
                                  }
                                  return (
                                    <span
                                      className={cn(
                                        "text-[8px] font-extrabold px-1.5 py-0.5 rounded-md leading-none text-white shrink-0",
                                        getTypeBadgeClass(s.type),
                                      )}
                                    >
                                      {getNormalizedType(s.type)}
                                    </span>
                                  );
                                })()}
                                {getLocaleValue(
                                  {
                                    name: s.name.split("|")[0],
                                    name_en: s.name_en,
                                    name_cn: s.name_cn,
                                    name_ru: s.name_ru,
                                  },
                                  "name",
                                  language,
                                ).replace("_", " ")}
                                <span
                                  className={cn(
                                    "text-[10px]",
                                    isStationSelected ? "text-blue-100" : "text-blue-600",
                                  )}
                                >
                                  ({s.count})
                                </span>
                              </button>
                            );
                          })}
                          {filteredStations.length === 0 && (
                            <span className="text-[11px] text-slate-400 italic py-2 px-2">
                              {t("search.no_stations_type")}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Walking Distance to BTS/MRT (Regrouped into Location) */}
                    {setMaxTransitDist && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-100">
                        <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span className="w-1.5 h-5 bg-sky-600 rounded-full" />
                          {language === "en"
                            ? "Walking Distance to BTS / MRT"
                            : language === "cn" || language === "zh"
                              ? "步行至地铁距离"
                              : language === "ru"
                                ? "Расстояние до метро"
                                : "ระยะเดินถึงรถไฟฟ้า BTS / MRT"}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {["ALL", "300", "500", "800"].map((dist) => {
                            const count = dist === "ALL" ? 0 : availableTransitDistances[dist] || 0;
                            const isSelected = maxTransitDist === dist;
                            const isDisabled = !isSelected && dist !== "ALL" && count === 0;
                            return (
                              <button
                                key={dist}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => setMaxTransitDist(isSelected && dist !== "ALL" ? "ALL" : dist)}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs flex items-center gap-1.5 cursor-pointer",
                                  isSelected
                                    ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                                    : isDisabled
                                      ? "bg-slate-50 text-slate-300 border-slate-100 opacity-60 cursor-not-allowed"
                                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-sky-300",
                                )}
                              >
                                <span>
                                  {dist === "ALL"
                                    ? t("common.all")
                                    : `≤ ${dist}${language === "en" ? "m" : language === "cn" || language === "zh" ? "米" : language === "ru" ? "м" : " ม."}`}
                                </span>
                                {dist !== "ALL" && (
                                  <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full", isSelected ? "bg-white/20 text-white" : "bg-sky-50 text-sky-700")}>
                                    {count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: UNIT SPECS */}
                {effectiveActiveTab === "specs" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    {/* Bedrooms */}
                    <div className="space-y-2.5">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-indigo-600 rounded-full" />
                        {t("search.bedrooms")}
                      </label>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {["ALL", "1", "2", "3", "4+"].map((bed) => {
                          const count = availableBedrooms[bed] || 0;
                          const isSelected = bedrooms === bed;
                          const isDisabled = !isSelected && count === 0;

                          return (
                            <button
                              key={bed}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => setBedrooms(bedrooms === bed && bed !== "ALL" ? "ALL" : bed)}
                              className={cn(
                                "h-10 min-w-14 px-3.5 rounded-xl border transition-all font-medium text-xs flex items-center justify-center relative cursor-pointer",
                                isSelected
                                  ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                                  : isDisabled
                                    ? "bg-slate-50 text-slate-300 border-slate-100 opacity-60 cursor-not-allowed"
                                    : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-indigo-300",
                              )}
                            >
                              <span>
                                {bed === "ALL"
                                  ? t("common.all")
                                  : `${bed} ${language === "en" ? (bed === "1" ? "Bed" : "Beds") : language === "zh" ? "卧" : "ห้องนอน"}`}
                              </span>
                              {count > 0 && (
                                <span
                                  className={cn(
                                    "absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full shadow-2xs border",
                                    isSelected
                                      ? "bg-white text-indigo-600 border-white"
                                      : "bg-emerald-50 text-emerald-600 border-emerald-100",
                                  )}
                                >
                                  {count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Area Size */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                        {t("search.area_size")}
                      </label>
                      <AreaSizeSelect
                        currentSizeOption={currentSizeOption}
                        sizeOptions={sizeOptions}
                        sizeCounts={sizeCounts}
                        minSize={minSize}
                        maxSize={maxSize}
                        setMinSize={setMinSize}
                        setMaxSize={setMaxSize}
                        placeholder={t("search.area_size") || "ขนาดพื้นที่"}
                        className="w-full"
                        isMobile
                      />
                    </div>

                    {/* Unit Layout */}
                    {setUnitLayout && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-100">
                        <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span className="w-1.5 h-5 bg-purple-600 rounded-full" />
                          {language === "en" ? "Unit Layout" : language === "zh" ? "户型" : "ประเภทห้อง / รูปแบบยูนิต"}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setUnitLayout("ALL")}
                            className={cn(
                              "h-9 px-3 rounded-xl border transition-all font-medium text-xs cursor-pointer",
                              unitLayout === "ALL"
                                ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                                : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-purple-300",
                            )}
                          >
                            {t("common.all")}
                          </button>
                          {UNIT_LAYOUT_ENUM.map((key) => {
                            const count = availableUnitLayouts[key] || 0;
                            const isSelected = unitLayout === key;
                            const isDisabled = !isSelected && count === 0;
                            const lbl = UNIT_LAYOUT_CONFIG[key].label[language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th"];
                            return (
                              <button
                                key={key}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => setUnitLayout(isSelected ? "ALL" : key)}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs flex items-center gap-1.5 cursor-pointer",
                                  isSelected
                                    ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                                    : isDisabled
                                      ? "bg-slate-50 text-slate-300 border-slate-100 opacity-60 cursor-not-allowed"
                                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-purple-300",
                                )}
                              >
                                <span>{lbl}</span>
                                <span
                                  className={cn(
                                    "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                    isSelected
                                      ? "bg-white/20 text-white"
                                      : count > 0
                                        ? "bg-purple-50 text-purple-700"
                                        : "bg-slate-100 text-slate-400",
                                  )}
                                >
                                  {count}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Floor Level */}
                    {setMinFloor && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-100">
                        <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span className="w-1.5 h-5 bg-amber-500 rounded-full" />
                          {language === "en"
                            ? "Floor Level (High Floor)"
                            : language === "cn" || language === "zh"
                              ? "高楼层筛选"
                              : language === "ru"
                                ? "Высокий этаж"
                                : "ระดับชั้น (ชั้นสูง / วิวโล่ง)"}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {["ALL", "10", "15", "20"].map((fl) => {
                            const count = fl === "ALL" ? 0 : availableMinFloors[fl] || 0;
                            const isSelected = minFloor === fl;
                            const isDisabled = !isSelected && fl !== "ALL" && count === 0;
                            return (
                              <button
                                key={fl}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => setMinFloor(isSelected && fl !== "ALL" ? "ALL" : fl)}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs flex items-center gap-1.5 cursor-pointer",
                                  isSelected
                                    ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                                    : isDisabled
                                      ? "bg-slate-50 text-slate-300 border-slate-100 opacity-60 cursor-not-allowed"
                                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-amber-300",
                                )}
                              >
                                <span>
                                  {fl === "ALL"
                                    ? t("common.all")
                                    : language === "en"
                                      ? `Fl.${fl}+`
                                      : language === "cn" || language === "zh"
                                        ? `${fl}层+`
                                        : language === "ru"
                                          ? `Эт.${fl}+`
                                          : `ชั้น ${fl}+`}
                                </span>
                                {fl !== "ALL" && (
                                  <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full", isSelected ? "bg-white/20 text-white" : "bg-amber-50 text-amber-700")}>
                                    {count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: QUICK FILTERS / PERKS */}
                {effectiveActiveTab === "perks" && (
                  <div className="space-y-4 animate-in fade-in duration-150">
                    <span className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                      {t("search.quick_filters")}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {[
                        {
                          key: "nearTrain",
                          state: nearTrain,
                          setState: setNearTrain,
                          icon: TrainIcon,
                          label: "near_train",
                          color: "blue",
                          size: "h-5 w-5",
                        },
                        {
                          key: "petFriendly",
                          state: petFriendly,
                          setState: setPetFriendly,
                          icon: PetIcon,
                          label: "pet_allowed",
                          color: "orange",
                          size: "h-5 w-5",
                        },
                        ...(setCbd
                          ? [
                              {
                                key: "cbd",
                                state: !!cbd,
                                setState: setCbd,
                                icon: CityIcon,
                                label: "cbd_location",
                                color: "emerald",
                                size: "h-5 w-5",
                              },
                            ]
                          : []),
                        {
                          key: "fullyFurnished",
                          state: fullyFurnished,
                          setState: setFullyFurnished,
                          icon: ArmchairIcon,
                          label: "fully_furnished",
                          color: "emerald",
                          size: "h-5 w-5",
                        },
                        {
                          key: "isForeigner",
                          state: isForeigner,
                          setState: setIsForeigner,
                          icon: EarthIcon,
                          label: "foreigner",
                          color: "purple",
                          size: "h-5 w-5",
                        },
                        {
                          key: "companyRegistered",
                          state: companyRegistered,
                          setState: setCompanyRegistered,
                          icon: WorkIcon,
                          label: "company_registered",
                          color: "indigo",
                          size: "h-5 w-5",
                        },
                        {
                          key: "isHotDeal",
                          state: isHotDeal,
                          setState: setIsHotDeal,
                          icon: FireIcon,
                          label: "hot_deal",
                          color: "rose",
                          size: "h-5 w-5",
                        },
                        ...(setNewListing
                          ? [
                              {
                                key: "newListing",
                                state: !!newListing,
                                setState: setNewListing,
                                icon: Sparkles,
                                label: "new_listing",
                                color: "emerald",
                                size: "h-5 w-5",
                              },
                            ]
                          : []),
                        {
                          key: "allowAirbnb",
                          state: allowAirbnb,
                          setState: setAllowAirbnb,
                          icon: FaAirbnb,
                          label: "allow_airbnb",
                          color: "pink",
                          size: "h-5 w-5",
                        },
                        ...(setMaxContract && listingType !== "SALE"
                          ? [
                              {
                                key: "shortTerm",
                                state: maxContract === "1" || maxContract === "3" || maxContract === "6",
                                setState: (next: boolean) => setMaxContract(next ? "6" : "ALL"),
                                icon: CalendarClock,
                                label: "short_term",
                                color: "teal",
                                size: "h-5 w-5",
                              },
                            ]
                          : []),
                      ].map((f) => {
                        const qCount = availableQuickFilters[f.key] || 0;
                        const isLocked = lockedQuickFilters.includes(f.key);
                        const isDisabled = !f.state && qCount === 0;
                        const c = QUICK_COLOR_MAP[f.color] || QUICK_COLOR_MAP.blue;

                        return (
                          <div
                            key={f.label}
                            className={cn(
                              "flex flex-col items-center justify-center gap-2 px-2 py-3.5 rounded-2xl border-2 transition-colors duration-200 relative",
                              isLocked ? "cursor-default opacity-95" : "cursor-pointer",
                              f.state
                                ? `${c.activeBg} ${c.activeBorder} text-white shadow-md ${c.activeShadow}`
                                : isDisabled
                                  ? "bg-slate-100 border-transparent text-slate-300 pointer-events-none"
                                  : "bg-slate-50 border-slate-100 text-slate-700 hover:border-slate-300",
                            )}
                            onClick={() => !isLocked && !isDisabled && f.setState(!f.state)}
                          >
                            {qCount > 0 && (
                              <span
                                className={cn(
                                  "absolute -top-1.5 -right-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow-2xs z-10",
                                  f.state ? "bg-white text-blue-600" : "bg-emerald-500 text-white",
                                )}
                              >
                                {qCount}
                              </span>
                            )}
                            <f.icon
                              className={cn(
                                f.size,
                                f.state ? "text-white" : isDisabled ? "text-slate-200" : c.iconColor,
                              )}
                            />
                            <span className="text-[11px] font-medium text-center leading-tight">
                              {t(`search.${f.label}`)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 5: MORE OPTIONS (CONTRACT & FRESHNESS) */}
                {effectiveActiveTab === "more" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    {setMaxContract && listingType !== "SALE" && (() => {
                      const langKey =
                        language === "cn" || language === "zh"
                          ? "cn"
                          : language === "ru"
                            ? "ru"
                            : language === "en"
                              ? "en"
                              : "th";
                      const localePrefix =
                        language === "en"
                          ? "/en"
                          : language === "cn" || language === "zh"
                            ? "/zh"
                            : language === "ru"
                              ? "/ru"
                              : "";
                      const contractOptionsToShow = isShortTermPage
                        ? MAX_CONTRACT_OPTIONS.filter((opt) => opt === "1" || opt === "3" || opt === "6")
                        : MAX_CONTRACT_OPTIONS;
                      const allShortTermLabel =
                        langKey === "en"
                          ? "All Short-Term (1–6 mo)"
                          : langKey === "cn"
                            ? "全部短租 (1–6个月)"
                            : langKey === "ru"
                              ? "Вся краткосрочная (1–6 мес)"
                              : "ทุกสัญญาระยะสั้น (1–6 ด.)";
                      const longTermRedirectLabel =
                        langKey === "en"
                          ? "1+ Year · Main Search"
                          : langKey === "cn"
                            ? "1年以上 · 返回主搜索"
                            : langKey === "ru"
                              ? "От 1 года · Главный поиск"
                              : "1 ปีขึ้นไป · กลับหน้าค้นหาหลัก";
                      return (
                        <div className="space-y-2.5">
                          <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                            <span className="w-1.5 h-5 bg-teal-600 rounded-full" />
                            <CalendarClock className="w-4 h-4 text-teal-600" />
                            <span>{t("search.contract_term")}</span>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {isShortTermPage ? (
                              <button
                                type="button"
                                onClick={() => setMaxContract("6")}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs cursor-pointer",
                                  maxContract === "6" || maxContract === "ALL"
                                    ? "bg-teal-600 text-white border-teal-600 shadow-sm font-semibold"
                                    : "bg-slate-50 text-slate-700 border-slate-200/80",
                                )}
                              >
                                {allShortTermLabel}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setMaxContract("ALL")}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs cursor-pointer",
                                  maxContract === "ALL"
                                    ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                                    : "bg-slate-50 text-slate-700 border-slate-200/80",
                                )}
                              >
                                {t("search.all_contracts")}
                              </button>
                            )}
                            {contractOptionsToShow.map((opt) => {
                              const count = availableContractTerms[opt] || 0;
                              const isSelected = isShortTermPage
                                ? opt !== "6" && maxContract === opt
                                : maxContract === opt;
                              if (!isSelected && count === 0) return null;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setMaxContract(
                                      isSelected ? (isShortTermPage ? "6" : "ALL") : opt,
                                    )
                                  }
                                  className={cn(
                                    "h-9 px-3 rounded-xl border transition-all font-medium text-xs flex items-center gap-1.5 cursor-pointer",
                                    isSelected
                                      ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-teal-300",
                                  )}
                                >
                                  <span>{maxContractLabel(opt, langKey)}</span>
                                  <span
                                    className={cn(
                                      "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                      isSelected
                                        ? "bg-white/20 text-white"
                                        : count > 0
                                          ? "bg-teal-50 text-teal-700"
                                          : "bg-slate-100 text-slate-400",
                                    )}
                                  >
                                    {count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {isShortTermPage && (
                            <div className="pt-2 border-t border-slate-100">
                              <Link
                                href={`${localePrefix}/properties?listing_type=RENT&max_contract=12`}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
                              >
                                <span>{longTermRedirectLabel}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </Link>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {setMaxAge && (
                      <div className={cn("space-y-2.5", setMaxContract && listingType !== "SALE" ? "pt-2 border-t border-slate-100" : "")}>
                        <label className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                          {language === "en"
                            ? "Listing Freshness (Last Updated)"
                            : language === "cn" || language === "zh"
                              ? "房源更新时间"
                              : language === "ru"
                                ? "Актуальность (обновлено)"
                                : "ความใหม่ของทรัพย์ (อัปเดตล่าสุด)"}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {["ALL", "7", "14", "30", "60", "90"].map((days) => {
                            const isSelected = (maxAge || "ALL") === days;
                            const count = availableMaxAges[days];
                            const hasCount = typeof count === "number";
                            const isDisabled = !isSelected && days !== "ALL" && hasCount && count === 0;
                            const dotColor =
                              days === "7" || days === "14"
                                ? "bg-emerald-500"
                                : days === "30"
                                  ? "bg-amber-400"
                                  : "bg-slate-400";
                            return (
                              <button
                                key={days}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => setMaxAge(isSelected && days !== "ALL" ? "ALL" : days)}
                                className={cn(
                                  "h-9 px-3 rounded-xl border transition-all font-medium text-xs flex items-center gap-1.5 cursor-pointer",
                                  isSelected
                                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                                    : isDisabled
                                      ? "bg-slate-50 text-slate-300 border-slate-100 opacity-60 cursor-not-allowed"
                                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:border-emerald-300",
                                )}
                              >
                                {days !== "ALL" && (
                                  <span className={cn("w-2 h-2 rounded-full shrink-0", isSelected ? "bg-white" : dotColor)} />
                                )}
                                <span>
                                  {days === "ALL"
                                    ? t("common.all")
                                    : language === "en"
                                      ? `≤ ${days}d`
                                      : language === "cn" || language === "zh"
                                        ? `近${days}天`
                                        : language === "ru"
                                          ? `≤ ${days} дн.`
                                          : `ไม่เกิน ${days} วัน`}
                                </span>
                                {hasCount && (
                                  <span
                                    className={cn(
                                      "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                      isSelected ? "bg-white/20 text-white" : "bg-emerald-50 text-emerald-700",
                                    )}
                                  >
                                    {count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <SheetFooter className="px-4 sm:px-6 pt-3 pb-6 border-t border-slate-200/80 bg-white flex flex-col gap-2.5 shrink-0">
              {hasActiveFilters && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {renderActiveBadges(false)}
                </div>
              )}
              <SheetClose asChild>
                <Button className="w-full h-12 text-base sm:text-lg rounded-xl bg-linear-to-r from-blue-600 to-purple-600 shadow-lg shadow-blue-200/50 cursor-pointer">
                  {t("search.view_results")} ({filteredLength} {t("search.items")})
                </Button>
              </SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </div>

      {/* Mobile Active Filter Badges Strip */}
      {hasActiveFilters && (
        <div className="xl:hidden flex items-center gap-1.5 py-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 animate-in fade-in slide-in-from-top-1">
          {renderActiveBadges(true)}
        </div>
      )}
    </>
  );
}
