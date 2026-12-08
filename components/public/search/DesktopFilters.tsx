"use client";
import { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MagicAiSearch } from "./MagicAiSearch";
import { m, AnimatePresence } from "framer-motion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  Maximize2,
  Minimize2,
  DollarSign,
  Maximize,
  BedDouble,
  CalendarClock,
  History,
  ArrowUpRight,
} from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import {
  FaFire as FireIcon,
  FaTrainSubway as TrainIcon,
  FaCity as CityIcon,
} from "react-icons/fa6";
import { PriceRangeSelect } from "./PriceRangeSelect";
import { AreaSizeSelect } from "./AreaSizeSelect";
import { QuickFeatureFilters } from "./QuickFeatureFilters";
import { UNIT_LAYOUT_CONFIG, UNIT_LAYOUT_ENUM, unitLayoutLabel, MAX_CONTRACT_OPTIONS, maxContractLabel } from "@/features/properties/labels";
import { StationSearchSelect } from "./StationSearchSelect";
import { cn } from "@/lib/utils";
import { formatStationLabel } from "@/lib/property-utils";
import { buildAreaHierarchy } from "@/lib/utils/area-hierarchy";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

const EXTRA_PANEL_STRINGS: Record<string, Record<string, string>> = {
  hide_extras: {
    th: "ซ่อน",
    en: "Hide",
    cn: "收起",
    ru: "Скрыть",
  },
  show_extras: {
    th: "ตัวกรอง/ทำเล",
    en: "Filters",
    cn: "筛选",
    ru: "Фильтры",
  },
};

const LOGO_PATHS: Record<string, string> = {
  BTS: "/images/transit/BTS-Logo.svg",
  GOLD: "/images/transit/BTS-Logo.svg",
  MRT: "/images/transit/mrt-bangkok-logo.svg",
  MRT_PURPLE: "/images/transit/mrt-bangkok-purple-logo.svg",
  MRT_YELLOW: "/images/transit/mrt-bangkok-yellow-logo.svg",
  MRT_PINK: "/images/transit/mrt-bangkok-pink-logo.svg",
  MRT_ORANGE: "/images/transit/mrt-bangkok-orange-logo.svg",
  ARL: "/images/transit/ARLbangkok.svg",
  SRT_RED: "/images/transit/SRT_Red_Lines_icon.svg",
  SRT: "/images/transit/SRT_Red_Lines_icon.svg",
  BRT: "/images/transit/Bangkok_BRT_logo.svg",
};

interface DesktopFiltersProps {
  keyword: string;
  setKeyword: (v: string) => void;
  province: string;
  setProvince: (v: string) => void;
  type: string;
  setType: (v: string) => void;
  listingType: string;
  setListingType: (v: string) => void;
  sort: string;
  setSort: (v: string) => void;
  currentPriceOption: any;
  flatPriceOptions: any[];
  priceOptions: any[];
  priceCounts: Map<string, number>;
  setMinPrice: (v: string) => void;
  setMaxPrice: (v: string) => void;
  priceType?: string;
  setPriceType?: (v: string) => void;
  currentSizeOption: any;
  sizeOptions: any[];
  sizeCounts: Map<string, number>;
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
  allStations?: {
    name: string;
    type: string;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
  }[];
  availableProvinces: { name: string; count: number }[];
  availableTypes: Record<string, number>;
  availableListingTypes: Record<string, number>;
  availableQuickFilters: Record<string, number>;
  availableAreas: any[];
  area: string;
  setArea: (v: string) => void;
  showAreaSection: boolean;
  setShowAreaSection: (v: boolean) => void;
  isExpanded: boolean;
  setIsExpanded: (v: boolean) => void;
  clearFilters: () => void;
  t: (key: string) => string;
  language: string;
  PROPERTY_TYPES: { value: string; label: string }[];
  getProvinceName: (name: string, lang: string) => string;
  getLocaleValue: (obj: any, field: string, lang: string) => string;
  transitStation: string;
  setTransitStation: (v: string) => void;
  minPrice: string;
  maxPrice: string;
  minSize: string;
  maxSize: string;
  setBulkFilters: (updates: any) => void;
}

const Badge = ({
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
    blue: "bg-blue-50 border-blue-100 text-blue-700",
    slate: "bg-slate-50 border-slate-200 text-slate-700",
    emerald: "bg-emerald-50 border-emerald-100 text-emerald-700",
    purple: "bg-purple-50 border-purple-100 text-purple-700",
    rose: "bg-rose-50 border-rose-100 text-rose-700",
    red: "bg-red-50 border-red-100 text-red-700",
    teal: "bg-teal-50 border-teal-100 text-teal-700",
  };

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 border rounded-full text-xs font-bold shadow-sm transition-all animate-in zoom-in-95",
        variants[variant],
      )}
    >
      {icon}
      <span>{label}</span>
      <button
        onClick={onClear}
        className="ml-1 p-0.5 rounded-full hover:bg-black/5 transition-colors"
      >
        <svg
          className="w-2.5 h-2.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3}
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      </button>
    </div>
  );
};

export function DesktopFilters({
  keyword,
  setKeyword,
  province,
  setProvince,
  type,
  setType,
  listingType,
  setListingType,
  sort,
  setSort,
  currentPriceOption,
  flatPriceOptions,
  priceOptions,
  priceCounts,
  setMinPrice,
  setMaxPrice,
  priceType,
  setPriceType,
  currentSizeOption,
  sizeOptions,
  sizeCounts,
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
  availableBedrooms,
  availableUnitLayouts = {},
  availableContractTerms = {},
  availableTransitDistances = {},
  availableMinFloors = {},
  availableMaxAges = {},
  availableStations,
  allStations,
  availableProvinces,
  availableTypes,
  availableListingTypes,
  availableQuickFilters,
  availableAreas,
  area,
  setArea,
  showAreaSection,
  setShowAreaSection,
  isExpanded,
  setIsExpanded,
  clearFilters,
  t,
  language,
  PROPERTY_TYPES,
  getProvinceName,
  getLocaleValue,
  transitStation,
  setTransitStation,
  minPrice,
  maxPrice,
  minSize,
  maxSize,
  setBulkFilters,
}: DesktopFiltersProps) {
  const [showBottomPanel, setShowBottomPanel] = useState(false);
  const [isRoomDialogOpen, setIsRoomDialogOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);

  const checkScroll = () => {
    const el = scrollRef.current;
    if (el) {
      setShowLeftArrow(el.scrollLeft > 2);
      setShowRightArrow(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    }
  };

  const handleScroll = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    const scrollAmount = 250;
    el.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    checkScroll();
    
    el.addEventListener("scroll", checkScroll);
    window.addEventListener("resize", checkScroll);

    const timer = setTimeout(checkScroll, 150);

    return () => {
      el.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
      clearTimeout(timer);
    };
  }, [availableAreas, showAreaSection, showBottomPanel]);

  const selectedAreaList = useMemo(() => {
    if (!area || area === "ALL") return [];
    return area.split(",").map((s) => s.trim()).filter(Boolean);
  }, [area]);

  const handleToggleArea = (areaName: string) => {
    if (selectedAreaList.includes(areaName)) {
      const remaining = selectedAreaList.filter((s) => s !== areaName);
      setArea(remaining.length > 0 ? remaining.join(",") : "ALL");
    } else {
      const next = [...selectedAreaList, areaName];
      setArea(next.join(","));
    }
  };

  const sortedAvailableAreas = useMemo(() => {
    const hierarchy = buildAreaHierarchy(availableAreas, language, getLocaleValue);
    // Hide areas with 0 listings unless selected
    return hierarchy.filter((item: any) => {
      const isSelected =
        selectedAreaList.includes(item.name) ||
        (item.children && item.children.some((c: any) => selectedAreaList.includes(c.name)));
      return item.totalCount > 0 || isSelected;
    });
  }, [availableAreas, language, getLocaleValue, selectedAreaList]);

  const { row1Areas, row2Areas, row3Areas } = useMemo(() => {
    const total = sortedAvailableAreas.length;
    if (total === 0) {
      return { row1Areas: [], row2Areas: [], row3Areas: [] };
    }
    if (total <= 6) {
      return { row1Areas: sortedAvailableAreas, row2Areas: [], row3Areas: [] };
    }
    const rowSize = Math.ceil(total / 3);
    return {
      row1Areas: sortedAvailableAreas.slice(0, rowSize),
      row2Areas: sortedAvailableAreas.slice(rowSize, rowSize * 2),
      row3Areas: sortedAvailableAreas.slice(rowSize * 2),
    };
  }, [sortedAvailableAreas]);

  const renderAreaChip = (a: any) => {
    const hasChildren = a.children && a.children.length > 0;
    const isParentSelected = selectedAreaList.includes(a.name);
    const selectedChildrenCount = hasChildren
      ? a.children.filter((c: any) => selectedAreaList.includes(c.name)).length
      : 0;
    const isAnySelected = isParentSelected || selectedChildrenCount > 0;

    if (!hasChildren) {
      const isDisabled = a.totalCount === 0;
      return (
        <button
          key={a.name}
          disabled={isDisabled}
          onClick={() => handleToggleArea(a.name)}
          className={`h-[30px] text-xs transition-colors flex items-center gap-1.5 px-3 py-1 shrink-0 rounded-lg whitespace-nowrap ${
            isParentSelected
              ? "font-bold text-blue-600 bg-blue-50/80 border border-blue-300"
              : isDisabled
                ? "text-slate-400 bg-slate-50/80 border border-slate-200/60 cursor-not-allowed opacity-60"
                : "text-slate-600 hover:text-blue-600 bg-white hover:bg-blue-50/50 border border-slate-200 shadow-2xs"
          }`}
        >
          {isParentSelected && (
            <svg
              className="w-3.5 h-3.5 animate-in zoom-in-50"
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
          <span
            className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
              isParentSelected
                ? "bg-blue-600 text-white"
                : isDisabled
                ? "bg-slate-100 text-slate-400"
                : "bg-blue-50 text-blue-600 border border-blue-200/60"
            }`}
          >
            {a.totalCount}
          </span>
        </button>
      );
    }

    // Compound chip with Dropdown for Parent Zone with children
    const isZoneDisabled = a.totalCount === 0;
    return (
      <div
        key={a.name}
        className={`h-[30px] inline-flex items-center rounded-lg border text-xs shrink-0 transition-all whitespace-nowrap ${
          isAnySelected
            ? "bg-blue-50/80 border-blue-300 text-blue-700 shadow-xs"
            : isZoneDisabled
            ? "bg-slate-50/80 border-slate-200/60 text-slate-400 opacity-60"
            : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 shadow-2xs"
        }`}
      >
        {/* Main button (Select entire zone) */}
        <button
          type="button"
          disabled={isZoneDisabled}
          onClick={() => handleToggleArea(a.name)}
          className={`h-full flex items-center gap-1.5 px-2.5 py-1 transition-colors whitespace-nowrap ${
            isZoneDisabled ? "cursor-not-allowed text-slate-400" : "hover:text-blue-600"
          }`}
          title={
            language === "en"
              ? `Select all ${a.localizedName} zone`
              : `เลือกโซน ${a.localizedName} ทั้งหมด`
          }
        >
          {isParentSelected && (
            <svg
              className="w-3.5 h-3.5 text-blue-600 animate-in zoom-in-50"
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
          <span className={isAnySelected ? "font-bold text-blue-700" : isZoneDisabled ? "text-slate-400" : "text-slate-600"}>
            {a.localizedName}
          </span>
          {selectedChildrenCount > 0 && !isParentSelected ? (
            <span
              className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-600 text-white rounded-full leading-none shadow-2xs"
              title={`${selectedChildrenCount} ${language === "en" ? "sub-areas selected" : "ทำเลย่อยที่เลือก"}`}
            >
              {selectedChildrenCount}
            </span>
          ) : (
            <span
              className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                isAnySelected
                  ? "bg-blue-600 text-white"
                  : isZoneDisabled
                  ? "bg-slate-100 text-slate-400"
                  : "bg-blue-50 text-blue-600 border border-blue-200/60"
              }`}
            >
              {a.totalCount}
            </span>
          )}
        </button>

        {/* Sub-zone Dropdown Menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={`h-full px-1.5 border-l border-slate-200/60 hover:bg-black/5 rounded-r-lg transition-colors flex items-center justify-center ${
                selectedChildrenCount > 0 ? "text-blue-600 bg-blue-100/50" : "text-slate-400 hover:text-blue-600"
              }`}
              title={language === "en" ? "Select sub-areas" : "เลือกทำเลย่อย"}
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60 p-1.5 z-50 shadow-lg">
            <DropdownMenuLabel className="text-[11px] text-slate-400 font-medium uppercase tracking-wider px-2 py-1 flex items-center justify-between">
              <span>{language === "en" ? `Zone: ${a.localizedName}` : `โซน: ${a.localizedName}`}</span>
              {selectedChildrenCount > 0 && (
                <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                  {language === "en" ? `${selectedChildrenCount} selected` : `เลือกแล้ว ${selectedChildrenCount}`}
                </span>
              )}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={(e) => e.preventDefault()}
              onClick={() => handleToggleArea(a.name)}
              className={`flex items-center justify-between text-xs py-2 px-2 cursor-pointer font-semibold rounded-md transition-colors ${
                isParentSelected ? "bg-blue-50 text-blue-700" : "hover:bg-slate-100"
              }`}
            >
              <span className="flex items-center gap-2">
                <div
                  className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${
                    isParentSelected ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 bg-white"
                  }`}
                >
                  {isParentSelected && (
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
                {language === "en" ? `All ${a.localizedName}` : `ทั้งหมดใน ${a.localizedName}`}
              </span>
              <span className="text-xs font-semibold text-blue-600">({a.totalCount})</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {a.count > 0 && (
              <DropdownMenuItem
                onSelect={(e) => e.preventDefault()}
                onClick={() => handleToggleArea(a.name)}
                className={`flex items-center justify-between text-xs py-1.5 px-2 cursor-pointer rounded-md transition-colors ${
                  isParentSelected ? "bg-blue-50/50 text-blue-700 font-medium" : "hover:bg-slate-100 text-slate-700"
                }`}
              >
                <span className="flex items-center gap-2">
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${
                      isParentSelected ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 bg-white"
                    }`}
                  >
                    {isParentSelected && (
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </div>
                  <span>
                    {a.localizedName} {language === "en" ? "(Original)" : language === "cn" ? "(原区)" : language === "ru" ? "(Основной)" : "(เดิม)"}
                  </span>
                </span>
                <span className="text-slate-400 text-[11px]">({a.count})</span>
              </DropdownMenuItem>
            )}
            {a.children
              .filter((c: any) => c.count > 0 || selectedAreaList.includes(c.name))
              .map((c: any) => {
              const isChildSelected = selectedAreaList.includes(c.name);
              return (
                <DropdownMenuItem
                  key={c.name}
                  onSelect={(e) => e.preventDefault()}
                  onClick={() => handleToggleArea(c.name)}
                  className={`flex items-center justify-between text-xs py-1.5 px-2 cursor-pointer rounded-md transition-colors ${
                    isChildSelected ? "bg-blue-50 text-blue-700 font-medium" : "hover:bg-slate-100 text-slate-700"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <div
                      className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${
                        isChildSelected ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 bg-white"
                      }`}
                    >
                      {isChildSelected && (
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                    <span>{c.localizedName}</span>
                  </span>
                  <span className="text-slate-400 text-[11px]">({c.count})</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };

  const hasActiveFilters = useMemo(() => {
    return (
      keyword !== "" ||
      province !== "ALL" ||
      type !== "ALL" ||
      listingType !== "ALL" ||
      area !== "ALL" ||
      transitStation !== "" ||
      minPrice !== "0" ||
      maxPrice !== "0" ||
      minSize !== "0" ||
      maxSize !== "0" ||
      bedrooms !== "ALL" ||
      (unitLayout && unitLayout !== "ALL") ||
      (maxContract && maxContract !== "ALL") ||
      (maxTransitDist && maxTransitDist !== "ALL") ||
      (minFloor && minFloor !== "ALL") ||
      (maxAge && maxAge !== "ALL") ||
      petFriendly ||
      fullyFurnished ||
      isForeigner ||
      companyRegistered ||
      isHotDeal ||
      newListing ||
      allowAirbnb ||
      !!cbd
    );
  }, [
    keyword,
    province,
    type,
    listingType,
    area,
    transitStation,
    minPrice,
    maxPrice,
    minSize,
    maxSize,
    bedrooms,
    unitLayout,
    maxContract,
    maxTransitDist,
    minFloor,
    maxAge,
    petFriendly,
    fullyFurnished,
    isForeigner,
    companyRegistered,
    isHotDeal,
    newListing,
    allowAirbnb,
    cbd,
  ]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (listingType && listingType !== "ALL") count += 1;
    if (type && type !== "ALL") count += 1;
    if (province && province !== "ALL") count += 1;
    if (area && area !== "ALL") count += selectedAreaList.length > 0 ? selectedAreaList.length : 1;
    if (transitStation) count += 1;
    if (bedrooms && bedrooms !== "ALL") count += 1;
    if (unitLayout && unitLayout !== "ALL") count += 1;
    if (maxContract && maxContract !== "ALL") count += 1;
    if (maxTransitDist && maxTransitDist !== "ALL") count += 1;
    if (minFloor && minFloor !== "ALL") count += 1;
    if (maxAge && maxAge !== "ALL") count += 1;
    if ((minPrice && minPrice !== "0") || (maxPrice && maxPrice !== "0")) count += 1;
    if ((minSize && minSize !== "0") || (maxSize && maxSize !== "0")) count += 1;
    if (petFriendly) count += 1;
    if (cbd) count += 1;
    if (fullyFurnished) count += 1;
    if (isForeigner) count += 1;
    if (companyRegistered) count += 1;
    if (isHotDeal) count += 1;
    if (newListing) count += 1;
    if (allowAirbnb) count += 1;
    if (keyword && keyword.trim() !== "") count += 1;
    return count;
  }, [
    listingType,
    type,
    province,
    area,
    selectedAreaList,
    transitStation,
    bedrooms,
    unitLayout,
    maxContract,
    maxTransitDist,
    minFloor,
    minPrice,
    maxPrice,
    minSize,
    maxSize,
    petFriendly,
    cbd,
    fullyFurnished,
    isForeigner,
    companyRegistered,
    isHotDeal,
    newListing,
    allowAirbnb,
    keyword,
  ]);

  const hasBadges = activeFilterCount > 0;

  const formatPrice = (val: string) => {
    const num = parseInt(val);
    if (isNaN(num)) return val;
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    return num.toLocaleString();
  };

  return (
    <div className="hidden xl:block">
      {/* Row 1: Core Search */}
      <div className="flex items-center gap-2 mb-3">
        <div className="flex-[1.6] min-w-[220px]">
          <MagicAiSearch keyword={keyword} setKeyword={setKeyword} />
        </div>

        <div className="flex-1 min-w-[130px]">
          <Select
            value={province}
            onValueChange={(val) => {
              setProvince(val);
              setArea("ALL");
              if (val !== "ALL" && val !== "กรุงเทพมหานคร" && val !== "Bangkok") {
                setTransitStation("");
              }
            }}
          >
            <SelectTrigger className="h-10! w-full rounded-xl border-slate-200 bg-white shadow-sm hover:shadow-md transition-all text-xs text-left">
              <SelectValue placeholder={t("search.province")} />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="ALL">
                <div className="flex items-center justify-between w-full gap-4">
                  <span className={province === "ALL" ? "font-medium" : ""}>
                    {t("search.all_provinces")}
                  </span>
                </div>
              </SelectItem>
              {availableProvinces
                .filter((p) => p.count > 0 || province === p.name)
                .map((p) => {
                  const isDisabled = p.count === 0;
                  return (
                    <SelectItem
                      key={p.name}
                      value={p.name}
                      disabled={isDisabled}
                    >
                      <div className="flex items-center justify-between w-full gap-4">
                        <span className={isDisabled ? "text-slate-400" : "text-slate-700"}>
                          {getProvinceName(p.name, language)}
                        </span>
                        <span
                          className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                            isDisabled
                              ? "bg-slate-100 text-slate-400"
                              : "bg-blue-50 text-blue-600 border border-blue-200/60"
                          }`}
                        >
                          {p.count}
                        </span>
                      </div>
                    </SelectItem>
                  );
                })}
            </SelectContent>
          </Select>
        </div>

        <div className="flex-1 min-w-[145px]">
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="h-10! w-full rounded-xl border-slate-200 bg-white shadow-sm hover:shadow-md transition-all text-xs">
              <SelectValue placeholder={t("search.property_type")} />
            </SelectTrigger>
            <SelectContent align="start">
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
                  const isDisabled = count === 0 && pt.value !== "ALL";
                  return (
                    <SelectItem
                      key={pt.value}
                      value={pt.value}
                      disabled={isDisabled}
                    >
                      <div className="flex items-center justify-between w-full gap-4">
                        <span
                          className={
                            pt.value !== "ALL" && count === 0
                              ? "text-slate-400"
                              : "text-slate-700"
                          }
                        >
                          {pt.label}
                        </span>
                        {pt.value !== "ALL" && (
                          <span
                            className="text-[11px] px-1.5 py-0.2 rounded-full font-semibold bg-blue-50 text-blue-600 border border-blue-200/60"
                          >
                            {count}
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  );
                })}
            </SelectContent>
          </Select>
        </div>

        <div className="flex-[1.45] min-w-[295px]">
          <div className="grid grid-cols-4 gap-1 p-1 h-10! bg-white rounded-xl border border-slate-200 shadow-sm">
            {[
              {
                val: "ALL",
                label: t("common.all"),
                active: "bg-slate-700 border-slate-700",
                hover: "hover:bg-slate-100 hover:text-slate-900",
              },
              {
                val: "SALE",
                label: t("search.buy"),
                active: "bg-emerald-600 border-emerald-600",
                hover: "hover:bg-emerald-50 hover:text-emerald-700",
              },
              {
                val: "RENT",
                label: t("search.rent"),
                active: "bg-blue-600 border-blue-600",
                hover: "hover:bg-blue-50 hover:text-blue-700",
              },
              {
                val: "SALE_AND_RENT",
                label: t("search.rent_buy"),
                active: "bg-purple-600 border-purple-600",
                hover: "hover:bg-purple-50 hover:text-purple-700",
              },
            ].map((opt) => {
              const count = availableListingTypes[opt.val] || 0;
              const isDisabled = count === 0 && opt.val !== "ALL";
              return (
                <button
                  key={opt.val}
                  disabled={isDisabled}
                  onClick={() => setListingType(listingType === opt.val && opt.val !== "ALL" ? "ALL" : opt.val)}
                  className={`rounded-lg transition-all font-medium text-xs ${
                    listingType === opt.val
                      ? `${opt.active} text-white shadow-sm`
                      : isDisabled
                        ? "text-slate-300 bg-slate-50 cursor-not-allowed opacity-60"
                        : `text-slate-600 ${opt.hover}`
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Listing Freshness Filter (7 / 14 / 30 / 60 / 90 days based on updated_at) */}
        {setMaxAge && (() => {
          const isCnLang = language === "cn" || language === "zh";
          const isAgeActive = Boolean(maxAge && maxAge !== "ALL");
          const ageOptions: Array<{ value: string; dot: string; label: string }> = [
            {
              value: "ALL",
              dot: "bg-slate-300",
              label: t("common.all") || (language === "en" ? "All" : "ทั้งหมด"),
            },
            {
              value: "7",
              dot: "bg-emerald-500",
              label:
                language === "en"
                  ? "Last 7 days"
                  : isCnLang
                    ? "近7天更新"
                    : language === "ru"
                      ? "За 7 дней"
                      : "ไม่เกิน 7 วัน",
            },
            {
              value: "14",
              dot: "bg-emerald-500",
              label:
                language === "en"
                  ? "Last 14 days"
                  : isCnLang
                    ? "近14天更新"
                    : language === "ru"
                      ? "За 14 дней"
                      : "ไม่เกิน 14 วัน",
            },
            {
              value: "30",
              dot: "bg-amber-400",
              label:
                language === "en"
                  ? "Last 30 days"
                  : isCnLang
                    ? "近30天更新"
                    : language === "ru"
                      ? "За 30 дней"
                      : "ไม่เกิน 30 วัน",
            },
            {
              value: "60",
              dot: "bg-slate-400",
              label:
                language === "en"
                  ? "Last 60 days"
                  : isCnLang
                    ? "近60天更新"
                    : language === "ru"
                      ? "За 60 дней"
                      : "ไม่เกิน 60 วัน",
            },
            {
              value: "90",
              dot: "bg-slate-400",
              label:
                language === "en"
                  ? "Last 90 days"
                  : isCnLang
                    ? "近90天更新"
                    : language === "ru"
                      ? "За 90 дней"
                      : "ไม่เกิน 90 วัน",
            },
          ];
          const currentLabel = isAgeActive
            ? ageOptions.find((o) => o.value === maxAge)?.label || `≤ ${maxAge}d`
            : language === "en"
              ? "Freshness"
              : isCnLang
                ? "更新时间"
                : language === "ru"
                  ? "Актуальность"
                  : "ความใหม่";

          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "h-10 w-[160px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-between gap-1.5 transition-all shrink-0 shadow-sm hover:shadow-md",
                    isAgeActive
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                      : "bg-white border-slate-200 text-slate-700 hover:border-slate-300",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <History className={cn("w-4 h-4 shrink-0", isAgeActive ? "text-emerald-600" : "text-emerald-500")} />
                    <span className="truncate">{currentLabel}</span>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 p-1.5 rounded-xl">
                <DropdownMenuLabel className="text-[11px] font-semibold text-slate-500 px-2 py-1">
                  {language === "en"
                    ? "Last Updated"
                    : isCnLang
                      ? "按更新时间筛选"
                      : language === "ru"
                        ? "Дата обновления"
                        : "อัปเดตล่าสุด"}
                </DropdownMenuLabel>
                {ageOptions.map((opt) => {
                  const isSelected = (maxAge || "ALL") === opt.value;
                  const count = availableMaxAges[opt.value];
                  const hasCount = typeof count === "number";
                  const isDisabled = !isSelected && opt.value !== "ALL" && hasCount && count === 0;
                  return (
                    <DropdownMenuItem
                      key={opt.value}
                      disabled={isDisabled}
                      onClick={() => setMaxAge(opt.value)}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer",
                        isSelected
                          ? "bg-emerald-600 text-white font-semibold focus:bg-emerald-600 focus:text-white"
                          : isDisabled
                            ? "text-slate-400 opacity-60 cursor-not-allowed"
                            : "text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className={cn("w-2 h-2 rounded-full shrink-0", isSelected ? "bg-white" : opt.dot)} />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {hasCount && (
                        <span
                          className={cn(
                            "text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0",
                            isSelected
                              ? "bg-white/20 text-white"
                              : count > 0
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-400",
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })()}

        <div className="w-[160px] shrink-0">
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="w-full h-10! rounded-xl border-slate-200 bg-white text-xs">
              <SelectValue placeholder={t("search.sort_by")} />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="NEWEST">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  <span>{t("search.sort_newest")}</span>
                </div>
              </SelectItem>
              <SelectItem value="BEST_VALUE">
                <div className="flex items-center gap-2">
                  <span className="text-sm leading-none">💎</span>
                  <span>
                    {language === "en"
                      ? "Best Value (Below Market)"
                      : language === "cn" || language === "zh"
                        ? "最具性价比（低于均价）"
                        : language === "ru"
                          ? "Лучшая цена (Ниже рынка)"
                          : "คุ้มค่าที่สุด (ถูกกว่าตลาด)"}
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="PRICE_ASC">
                <div className="flex items-center gap-2">
                  <ArrowUpNarrowWide className="h-4 w-4 text-emerald-500" />
                  <span>{t("search.sort_price_asc")}</span>
                </div>
              </SelectItem>
              <SelectItem value="PRICE_DESC">
                <div className="flex items-center gap-2">
                  <ArrowDownWideNarrow className="h-4 w-4 text-rose-500" />
                  <span>{t("search.sort_price_desc")}</span>
                </div>
              </SelectItem>
              <SelectItem value="AREA_ASC">
                <div className="flex items-center gap-2">
                  <Minimize2 className="h-4 w-4 text-blue-500" />
                  <span>{t("search.sort_area_asc")}</span>
                </div>
              </SelectItem>
              <SelectItem value="AREA_DESC">
                <div className="flex items-center gap-2">
                  <Maximize2 className="h-4 w-4 text-indigo-500" />
                  <span>{t("search.sort_area_desc")}</span>
                </div>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Row 2: Secondary Filters */}
      <div className="flex items-center gap-1.5 mb-3">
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
          className="w-[144px] shrink-0"
        />

        <AreaSizeSelect
          currentSizeOption={currentSizeOption}
          sizeOptions={sizeOptions}
          sizeCounts={sizeCounts}
          minSize={minSize}
          maxSize={maxSize}
          setMinSize={setMinSize}
          setMaxSize={setMaxSize}
          placeholder={t("search.area_size") || "ขนาดพื้นที่"}
          className="w-[140px] shrink-0"
        />

        {/* Combined 1-slot Bedrooms + Unit Layout Trigger -> ResponsiveDialog with live counts */}
        {(() => {
          const isCnLang = language === "cn" || language === "zh";
          const langKey = isCnLang ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th";
          const hasBed = bedrooms !== "ALL";
          const hasLayout = Boolean(unitLayout && unitLayout !== "ALL");
          const hasDist = Boolean(maxTransitDist && maxTransitDist !== "ALL");
          const hasFloor = Boolean(minFloor && minFloor !== "ALL");
          const isActive = hasBed || hasLayout || hasDist || hasFloor;
          const summaryParts: string[] = [];
          if (hasBed) {
            summaryParts.push(
              language === "en"
                ? `${bedrooms} Bed`
                : isCnLang
                  ? `${bedrooms}卧`
                  : language === "ru"
                    ? `${bedrooms} сп.`
                    : `${bedrooms} นอน`,
            );
          }
          if (hasLayout) {
            summaryParts.push(unitLayoutLabel(unitLayout, langKey));
          }
          if (hasDist) {
            summaryParts.push(
              language === "en"
                ? `≤${maxTransitDist}m`
                : isCnLang
                  ? `≤${maxTransitDist}米`
                  : language === "ru"
                    ? `≤${maxTransitDist}м`
                    : `≤${maxTransitDist}ม.`,
            );
          }
          if (hasFloor) {
            summaryParts.push(
              language === "en"
                ? `Fl.${minFloor}+`
                : isCnLang
                  ? `${minFloor}层+`
                  : language === "ru"
                    ? `Эт.${minFloor}+`
                    : `ชั้น ${minFloor}+`,
            );
          }
          const triggerLabel =
            summaryParts.length > 0
              ? summaryParts.join(" • ")
              : language === "en"
                ? "Rooms / Layout"
                : isCnLang
                  ? "卧室 / 户型"
                  : language === "ru"
                    ? "Комнаты / Тип"
                    : "ห้องนอน / รูปแบบ";

          return (
            <ResponsiveDialog
              open={isRoomDialogOpen}
              onOpenChange={setIsRoomDialogOpen}
              title={
                <span className="flex items-center gap-2">
                  <BedDouble className="w-5 h-5 text-indigo-600" />
                  <span>
                    {language === "en"
                      ? "Bedrooms & Unit Layout"
                      : language === "zh"
                        ? "卧室数量与户型"
                        : "จำนวนห้องนอน & ประเภทห้อง"}
                  </span>
                </span>
              }
              description={
                language === "en"
                  ? "Select bedrooms and preferred unit layout"
                  : language === "zh"
                    ? "选择卧室数量与偏好户型"
                    : "เลือกจำนวนห้องนอนและรูปแบบยูนิตที่ต้องการ"
              }
              trigger={
                <button
                  type="button"
                  className={cn(
                    "flex items-center justify-between gap-2 h-10 px-3 rounded-xl border shadow-sm text-xs font-medium transition-all cursor-pointer whitespace-nowrap",
                    isActive
                      ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                      : "bg-white border-slate-200 text-slate-700 hover:border-indigo-200 hover:bg-slate-50",
                  )}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <BedDouble className={cn("w-3.5 h-3.5 shrink-0", isActive ? "text-indigo-600" : "text-blue-600")} />
                    <span className="truncate max-w-[140px]">{triggerLabel}</span>
                  </span>
                  <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 opacity-60", isActive ? "text-indigo-600" : "text-slate-400")} />
                </button>
              }
              footer={
                <div className="flex items-center justify-between gap-2 w-full">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setBedrooms("ALL");
                      setUnitLayout?.("ALL");
                      setMaxTransitDist?.("ALL");
                      setMinFloor?.("ALL");
                    }}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    {language === "en" ? "Reset" : language === "zh" ? "重置" : "ล้างค่า"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setIsRoomDialogOpen(false)}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 rounded-xl"
                  >
                    {language === "en" ? "Apply" : language === "zh" ? "确定" : "ตกลง"}
                  </Button>
                </div>
              }
            >
              <div className="space-y-5 py-2">
                {/* Section 1: Bedrooms with counts */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t("search.bedrooms")}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {["ALL", "1", "2", "3", "4+"].map((bed) => {
                      const count = availableBedrooms[bed] || 0;
                      const isSelected = bedrooms === bed;
                      const isDisabled = !isSelected && count === 0 && bed !== "ALL";
                      return (
                        <button
                          key={bed}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => setBedrooms(isSelected && bed !== "ALL" ? "ALL" : bed)}
                          className={cn(
                            "h-10 px-3.5 rounded-xl border text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer",
                            isSelected
                              ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                              : isDisabled
                                ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed opacity-60"
                                : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40",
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
                                "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                isSelected
                                  ? "bg-white/20 text-white"
                                  : "bg-slate-100 text-slate-600",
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

                {/* Section 2: Unit Layout with counts */}
                {setUnitLayout && (
                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      {language === "en"
                        ? "Unit Layout / Room Type"
                        : language === "zh"
                          ? "户型类别"
                          : "ประเภทห้อง / รูปแบบยูนิต"}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setUnitLayout("ALL")}
                        className={cn(
                          "h-10 px-3.5 rounded-xl border text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer",
                          unitLayout === "ALL"
                            ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                            : "bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:bg-purple-50/40",
                        )}
                      >
                        <span>{t("common.all")}</span>
                        {(availableUnitLayouts.ALL || 0) > 0 && (
                          <span
                            className={cn(
                              "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                              unitLayout === "ALL"
                                ? "bg-white/20 text-white"
                                : "bg-slate-100 text-slate-600",
                            )}
                          >
                            {availableUnitLayouts.ALL}
                          </span>
                        )}
                      </button>
                      {UNIT_LAYOUT_ENUM.map((key) => {
                        const count = availableUnitLayouts[key] || 0;
                        const isSelected = unitLayout === key;
                        const isDisabled = !isSelected && count === 0;
                        const lbl = UNIT_LAYOUT_CONFIG[key].label[langKey];
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setUnitLayout(isSelected ? "ALL" : key)}
                            className={cn(
                              "h-10 px-3.5 rounded-xl border text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer",
                              isSelected
                                ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                                : isDisabled
                                  ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed opacity-60"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:bg-purple-50/40",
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

                {/* Section 3: Walking Distance to BTS/MRT (RAM-filtered, 0 egress) */}
                {setMaxTransitDist && (
                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      {language === "en"
                        ? "Walking Distance to BTS / MRT"
                        : language === "cn" || language === "zh"
                          ? "步行至轻轨 / 地铁距离"
                          : language === "ru"
                            ? "Расстояние пешком до метро"
                            : "ระยะเดินถึงรถไฟฟ้า BTS / MRT"}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {["ALL", "300", "500", "800"].map((dist) => {
                        const count = dist === "ALL" ? 0 : availableTransitDistances[dist] || 0;
                        const isSelected = maxTransitDist === dist;
                        const isDisabled = !isSelected && dist !== "ALL" && count === 0;
                        const lbl =
                          dist === "ALL"
                            ? t("common.all")
                            : language === "en"
                              ? `≤ ${dist}m`
                              : language === "cn" || language === "zh"
                                ? `≤ ${dist}米`
                                : language === "ru"
                                  ? `≤ ${dist} м`
                                  : `≤ ${dist} ม.`;
                        return (
                          <button
                            key={dist}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setMaxTransitDist(isSelected && dist !== "ALL" ? "ALL" : dist)}
                            className={cn(
                              "h-9 px-3 rounded-xl border text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer",
                              isSelected
                                ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                                : isDisabled
                                  ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed opacity-60"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-sky-300 hover:bg-sky-50/40",
                            )}
                          >
                            <span>{lbl}</span>
                            {dist !== "ALL" && (
                              <span
                                className={cn(
                                  "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                  isSelected ? "bg-white/20 text-white" : "bg-sky-50 text-sky-700",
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

                {/* Section 4: High Floor Filter (RAM-filtered, 0 egress) */}
                {setMinFloor && (
                  <div className="space-y-2.5 pt-3 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      {language === "en"
                        ? "Floor Level (High Floor)"
                        : language === "cn" || language === "zh"
                          ? "楼层高度（高楼层）"
                          : language === "ru"
                            ? "Этаж (Высокий этаж)"
                            : "ระดับชั้น (ชั้นสูง / วิวโล่ง)"}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {["ALL", "10", "15", "20"].map((fl) => {
                        const count = fl === "ALL" ? 0 : availableMinFloors[fl] || 0;
                        const isSelected = minFloor === fl;
                        const isDisabled = !isSelected && fl !== "ALL" && count === 0;
                        const lbl =
                          fl === "ALL"
                            ? t("common.all")
                            : language === "en"
                              ? `Floor ${fl}+`
                              : language === "cn" || language === "zh"
                                ? `${fl}层以上`
                                : language === "ru"
                                  ? `От ${fl} этажа`
                                  : `ชั้น ${fl}+`;
                        return (
                          <button
                            key={fl}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setMinFloor(isSelected && fl !== "ALL" ? "ALL" : fl)}
                            className={cn(
                              "h-9 px-3 rounded-xl border text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer",
                              isSelected
                                ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                                : isDisabled
                                  ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed opacity-60"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50/40",
                            )}
                          >
                            <span>{lbl}</span>
                            {fl !== "ALL" && (
                              <span
                                className={cn(
                                  "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                                  isSelected ? "bg-white/20 text-white" : "bg-amber-50 text-amber-700",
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
            </ResponsiveDialog>
          );
        })()}

        <StationSearchSelect
          transitStation={transitStation}
          setTransitStation={setTransitStation}
          availableStations={availableStations}
          allStations={allStations}
          t={t}
          language={language}
          getLocaleValue={getLocaleValue}
          className="w-[160px] shrink-0"
        />

        {/* Minimum Contract / Short-Term Lease Filter (contextual: hidden when SALE-only) */}
        {setMaxContract && listingType !== "SALE" && (() => {
          const langKey = language === "cn" || language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th";
          const isContractActive = Boolean(maxContract && maxContract !== "ALL");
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
              ? "1+ Year (Main Search)"
              : langKey === "cn"
                ? "1年以上（返回主搜索）"
                : langKey === "ru"
                  ? "От 1 года (Главный поиск)"
                  : "1 ปีขึ้นไป · กลับหน้าค้นหาหลัก";
          const longTermCount = availableContractTerms["12"] || 0;
          const isAllShortTermSelected = isShortTermPage && (maxContract === "6" || maxContract === "ALL");
          const triggerShortTermLabel =
            langKey === "en"
              ? "All Short-Term"
              : langKey === "cn"
                ? "全部短租"
                : langKey === "ru"
                  ? "Вся краткосрочная"
                  : "ทุกสัญญาระยะสั้น";
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex items-center justify-between gap-2 h-10 px-3 rounded-xl border shadow-sm text-xs font-medium transition-all cursor-pointer whitespace-nowrap",
                    isContractActive
                      ? "bg-teal-50 border-teal-300 text-teal-700"
                      : "bg-white border-slate-200 text-slate-700 hover:border-teal-200 hover:bg-slate-50",
                  )}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <CalendarClock className={cn("w-3.5 h-3.5 shrink-0", isContractActive ? "text-teal-600" : "text-blue-600")} />
                    <span className={cn("truncate", isShortTermPage ? "max-w-[140px]" : "max-w-[115px]")}>
                      {isAllShortTermSelected
                        ? triggerShortTermLabel
                        : isContractActive
                          ? maxContractLabel(maxContract, langKey)
                          : t("search.contract_term")}
                    </span>
                  </span>
                  <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 opacity-60", isContractActive ? "text-teal-600" : "text-slate-400")} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56 p-1.5 rounded-xl">
                <DropdownMenuLabel className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-2 py-1">
                  {t("search.contract_term")}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {isShortTermPage ? (
                  <DropdownMenuItem
                    onClick={() => setMaxContract("6")}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer",
                      isAllShortTermSelected && "bg-teal-600 text-white focus:bg-teal-600 focus:text-white font-semibold",
                    )}
                  >
                    <span>{allShortTermLabel}</span>
                    {(availableContractTerms["6"] || 0) > 0 && (
                      <span
                        className={cn(
                          "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                          isAllShortTermSelected
                            ? "bg-white/20 text-white"
                            : "bg-teal-50 text-teal-700",
                        )}
                      >
                        {availableContractTerms["6"]}
                      </span>
                    )}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onClick={() => setMaxContract("ALL")}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer",
                      maxContract === "ALL" && "bg-teal-50 text-teal-700 font-semibold",
                    )}
                  >
                    <span>{t("search.all_contracts")}</span>
                    {(availableContractTerms.ALL || 0) > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {availableContractTerms.ALL}
                      </span>
                    )}
                  </DropdownMenuItem>
                )}
                {contractOptionsToShow.map((opt) => {
                  const count = availableContractTerms[opt] || 0;
                  const isSelected = isShortTermPage
                    ? opt !== "6" && maxContract === opt
                    : maxContract === opt;
                  if (!isSelected && count === 0) return null;
                  return (
                    <DropdownMenuItem
                      key={opt}
                      onClick={() =>
                        setMaxContract(
                          isSelected ? (isShortTermPage ? "6" : "ALL") : opt,
                        )
                      }
                      className={cn(
                        "flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer",
                        isSelected && "bg-teal-600 text-white focus:bg-teal-600 focus:text-white font-semibold",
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
                    </DropdownMenuItem>
                  );
                })}
                {isShortTermPage && (
                  <>
                    <DropdownMenuSeparator className="my-1" />
                    <DropdownMenuItem asChild className="p-0">
                      <Link
                        href={`${localePrefix}/properties?listing_type=RENT&max_contract=12`}
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-blue-600 hover:text-blue-700 hover:bg-blue-50 cursor-pointer w-full"
                      >
                        <span className="inline-flex items-center gap-1 min-w-0 truncate">
                          <span className="truncate">{longTermRedirectLabel}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                        </span>
                        {longTermCount > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600 shrink-0">
                            {longTermCount}
                          </span>
                        )}
                      </Link>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })()}

        <QuickFeatureFilters
          nearTrain={nearTrain}
          setNearTrain={setNearTrain}
          petFriendly={petFriendly}
          setPetFriendly={setPetFriendly}
          fullyFurnished={fullyFurnished}
          setFullyFurnished={setFullyFurnished}
          isForeigner={isForeigner}
          setIsForeigner={setIsForeigner}
          companyRegistered={companyRegistered}
          setCompanyRegistered={setCompanyRegistered}
          isHotDeal={isHotDeal}
          setIsHotDeal={setIsHotDeal}
          newListing={newListing}
          setNewListing={setNewListing}
          allowAirbnb={allowAirbnb}
          setAllowAirbnb={setAllowAirbnb}
          shortTerm={maxContract === "1" || maxContract === "3" || maxContract === "6"}
          setShortTerm={
            setMaxContract && listingType !== "SALE"
              ? (next) => setMaxContract(next ? "6" : "ALL")
              : undefined
          }
          lockedQuickFilters={lockedQuickFilters}
          cbd={cbd}
          setCbd={setCbd}
          availableQuickFilters={availableQuickFilters}
          t={t}
        />

        {/* Toggle Button for Bottom Panel (Active Filters & Popular Areas) */}
        <button
          onClick={() => setShowBottomPanel(!showBottomPanel)}
          className={cn(
            "ml-auto h-10 px-3 flex items-center gap-1.5 text-xs font-bold rounded-xl border transition-all duration-250 shadow-xs cursor-pointer whitespace-nowrap shrink-0",
            showBottomPanel
              ? "bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border-slate-200"
              : activeFilterCount > 0
                ? "bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-sm"
                : "bg-blue-50 hover:bg-blue-100/80 text-blue-600 border-blue-200"
          )}
          title={
            showBottomPanel
              ? EXTRA_PANEL_STRINGS.hide_extras[language] || EXTRA_PANEL_STRINGS.hide_extras.th
              : EXTRA_PANEL_STRINGS.show_extras[language] || EXTRA_PANEL_STRINGS.show_extras.th
          }
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>
            {showBottomPanel
              ? EXTRA_PANEL_STRINGS.hide_extras[language] || EXTRA_PANEL_STRINGS.hide_extras.th
              : EXTRA_PANEL_STRINGS.show_extras[language] || EXTRA_PANEL_STRINGS.show_extras.th}
          </span>
          {activeFilterCount > 0 && (
            <span
              className={cn(
                "inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-extrabold leading-none shrink-0 transition-colors shadow-2xs",
                showBottomPanel
                  ? "bg-blue-600 text-white"
                  : "bg-white text-blue-600"
              )}
            >
              {activeFilterCount}
            </span>
          )}
          {showBottomPanel ? (
            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          )}
        </button>
      </div>

      {/* Animated Bottom Panel (Active Filters & Popular Areas) */}
      <AnimatePresence initial={false}>
        {showBottomPanel && (hasActiveFilters || sortedAvailableAreas.length > 0) && (
          <m.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.04, 0.62, 0.23, 0.98] }}
            className="overflow-hidden"
          >
            <div className="pt-3">
              {/* Unified Active Filters Bar */}
              {hasActiveFilters && (
                <div className="flex items-start justify-between gap-4 mb-4 p-3 bg-slate-50/50 rounded-xl border border-slate-100 animate-in fade-in slide-in-from-left-2">
                  <div className="flex items-start gap-3 flex-1 flex-wrap">
                    <div className="h-[30px] flex items-center">
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap">
                        {t("search.active_filters")}:
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {keyword && keyword.trim() !== "" && (
                        <Badge
                          label={`"${keyword}"`}
                          onClear={() => setKeyword("")}
                          variant="blue"
                          icon={<Search className="w-3 h-3 text-blue-500" />}
                        />
                      )}
                      {listingType !== "ALL" && (
                        <Badge
                          label={t(`search.listing_${listingType.toLowerCase()}`)}
                          onClear={() => setListingType("ALL")}
                          variant="blue"
                        />
                      )}
                      {type !== "ALL" && (
                        <Badge
                          label={
                            PROPERTY_TYPES.find((pt) => pt.value === type)?.label ||
                            type
                          }
                          onClear={() => setType("ALL")}
                          variant="blue"
                        />
                      )}
                      {province !== "ALL" && (
                        <Badge
                          label={getProvinceName(province, language)}
                          onClear={() => setProvince("ALL")}
                          variant="slate"
                        />
                      )}
                      {area !== "ALL" && (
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
                            <Badge
                              key={selectedAreaName}
                              label={label}
                              onClear={() => {
                                const remaining = selectedAreaList.filter((s) => s !== selectedAreaName);
                                setArea(remaining.length > 0 ? remaining.join(",") : "ALL");
                              }}
                              variant="slate"
                            />
                          );
                        })
                      )}
                      {transitStation &&
                        transitStation
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .map((stationVal) => {
                            const found = (allStations || availableStations).find(
                              (s) => s.name === stationVal,
                            );
                            const label = (() => {
                              if (!found) return stationVal.split("|")[0].replace(/_/g, " ");
                              const localized = getLocaleValue(
                                {
                                  name: found.name.split("|")[0],
                                  name_en: found.name_en,
                                  name_cn: found.name_cn,
                                  name_ru: found.name_ru,
                                },
                                "name",
                                language,
                              ).replace(/_/g, " ");
                              return found.type ? formatStationLabel(found.type, localized, language) : localized;
                            })();
                            const variant = (() => {
                              if (!found) return "blue" as const;
                              const t = found.type.toUpperCase();
                              if (t === "BTS") return "emerald" as const;
                              if (t === "GOLD") return "slate" as const;
                              if (t === "MRT_PURPLE") return "purple" as const;
                              if (t === "MRT_YELLOW") return "slate" as const;
                              if (t === "MRT_PINK" || t === "ARL") return "rose" as const;
                              if (t === "SRT" || t === "SRT_RED") return "red" as const;
                              if (t === "BRT") return "teal" as const;
                              return "blue" as const;
                            })();
                            const icon = (() => {
                              if (!found) return <TrainIcon className="w-3 h-3 text-blue-500" />;
                              const logoPath = LOGO_PATHS[found.type.toUpperCase()];
                              return logoPath ? (
                                <div className="w-4.5 h-4.5 shrink-0 flex items-center justify-center bg-white rounded-md p-0.5 border border-slate-200/50 mr-0.5">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={logoPath} alt="Logo" className="w-full h-full object-contain" />
                                </div>
                              ) : (
                                <TrainIcon className="w-3 h-3 text-blue-500" />
                              );
                            })();
                            return (
                              <Badge
                                key={stationVal}
                                label={label}
                                onClear={() => {
                                  const remaining = transitStation
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter((s) => s && s !== stationVal);
                                  setTransitStation(remaining.join(","));
                                }}
                                variant={variant}
                                icon={icon}
                              />
                            );
                          })}
                      {bedrooms !== "ALL" && (
                        <Badge
                          label={`${bedrooms} ${t("search.bedrooms")}`}
                          onClear={() => setBedrooms("ALL")}
                          variant="slate"
                        />
                      )}
                      {unitLayout && unitLayout !== "ALL" && setUnitLayout && (
                        <Badge
                          label={unitLayoutLabel(unitLayout, language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th")}
                          onClear={() => setUnitLayout("ALL")}
                          variant="purple"
                        />
                      )}
                      {maxContract && maxContract !== "ALL" && setMaxContract && (
                        <Badge
                          label={maxContractLabel(maxContract, language === "cn" || language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th")}
                          onClear={() => setMaxContract("ALL")}
                          variant="teal"
                          icon={<CalendarClock className="w-3 h-3" />}
                        />
                      )}
                      {maxTransitDist && maxTransitDist !== "ALL" && setMaxTransitDist && (
                        <Badge
                          label={language === "en" ? `≤ ${maxTransitDist}m to BTS/MRT` : language === "cn" || language === "zh" ? `≤ ${maxTransitDist}米到地铁` : language === "ru" ? `≤ ${maxTransitDist} м до метро` : `เดินถึงรถไฟฟ้า ≤ ${maxTransitDist} ม.`}
                          onClear={() => setMaxTransitDist("ALL")}
                          variant="blue"
                        />
                      )}
                      {minFloor && minFloor !== "ALL" && setMinFloor && (
                        <Badge
                          label={language === "en" ? `Floor ${minFloor}+` : language === "cn" || language === "zh" ? `${minFloor}层以上` : language === "ru" ? `От ${minFloor} этажа` : `ชั้น ${minFloor}+`}
                          onClear={() => setMinFloor("ALL")}
                          variant="slate"
                        />
                      )}
                      {maxAge && maxAge !== "ALL" && setMaxAge && (
                        <Badge
                          label={
                            language === "en"
                              ? `Updated ≤ ${maxAge}d`
                              : language === "cn" || language === "zh"
                                ? `近${maxAge}天更新`
                                : language === "ru"
                                  ? `За ${maxAge} дн.`
                                  : `อัปเดตไม่เกิน ${maxAge} วัน`
                          }
                          onClear={() => setMaxAge("ALL")}
                          variant="emerald"
                        />
                      )}
                      {/* Price Badge */}
                      {((minPrice && minPrice !== "0") ||
                        (maxPrice && maxPrice !== "0")) && (
                        <Badge
                          label={
                            minPrice && minPrice !== "0" && maxPrice && maxPrice !== "0"
                              ? `${formatPrice(minPrice)} - ${formatPrice(maxPrice)}`
                              : minPrice && minPrice !== "0"
                                ? `> ${formatPrice(minPrice)}`
                                : `< ${formatPrice(maxPrice)}`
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

                      {/* Size Badge */}
                      {((minSize && minSize !== "0") ||
                        (maxSize && maxSize !== "0")) && (
                        <Badge
                          label={
                            minSize && minSize !== "0" && maxSize && maxSize !== "0"
                              ? `${minSize} - ${maxSize} sqm`
                              : minSize && minSize !== "0"
                                ? `> ${minSize} sqm`
                                : `< ${maxSize} sqm`
                          }
                          onClear={() => {
                            setMinSize("");
                            setMaxSize("");
                          }}
                          variant="emerald"
                          icon={<Maximize className="w-3 h-3" />}
                        />
                      )}
                      {petFriendly && (
                        <Badge
                          label={t("search.pet_allowed")}
                          onClear={() => setPetFriendly(false)}
                          variant="purple"
                        />
                      )}
                      {cbd && (
                        <Badge
                          label={t("search.cbd_location") || "ย่าน CBD"}
                          onClear={() => setCbd?.(false)}
                          variant="emerald"
                          icon={<CityIcon className="w-3 h-3" />}
                        />
                      )}
                      {fullyFurnished && (
                        <Badge
                          label={t("search.fully_furnished")}
                          onClear={() => setFullyFurnished(false)}
                          variant="purple"
                        />
                      )}
                      {isForeigner && (
                        <Badge
                          label={t("search.foreigner")}
                          onClear={() => setIsForeigner(false)}
                          variant="purple"
                        />
                      )}
                      {companyRegistered && (
                        <Badge
                          label={t("search.company_registered")}
                          onClear={() => setCompanyRegistered(false)}
                          variant="purple"
                        />
                      )}
                      {isHotDeal && (
                        <Badge
                          label={t("search.hot_deal")}
                          onClear={() => setIsHotDeal(false)}
                          variant="rose"
                          icon={<FireIcon className="w-3 h-3" />}
                        />
                      )}
                      {newListing && setNewListing && (
                        <Badge
                          label={t("search.new_listing")}
                          onClear={() => setNewListing(false)}
                          variant="emerald"
                          icon={<Sparkles className="w-3 h-3" />}
                        />
                      )}
                      {allowAirbnb && (
                        <Badge
                          label={t("search.allow_airbnb")}
                          onClear={() => setAllowAirbnb(false)}
                          variant="rose"
                        />
                      )}
                    </div>
                  </div>

                  <button
                    onClick={clearFilters}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                  >
                    <svg
                      className="w-3.5 h-3.5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                    {t("search.clear_all")}
                  </button>
                </div>
              )}

              {/* Row 3: Popular Areas */}
{sortedAvailableAreas.length > 0 && (
  <div className="flex items-start gap-3 border-t border-slate-100 py-3">
    {/* ปุ่มกดเปิด-ปิด สลับสถานะซ่อน/แสดงทำเลทั้งหมด */}
    <button
      onClick={() => setShowAreaSection(!showAreaSection)}
      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-xs font-semibold hover:bg-slate-100 transition-all shrink-0"
    >
      {t("search.popular_locations")}
      {showAreaSection ? (
        <ChevronUp className="w-3 h-3" />
      ) : (
        <ChevronDown className="w-3 h-3" />
      )}
    </button>

    {/* กล่องบรรจุรายการทำเลทั้งหมด: จะทำงานและแสดงผลก็ต่อเมื่อ showAreaSection เป็น true เท่านั้น */}
    {showAreaSection && (
      <div className="relative flex-1 overflow-hidden px-8 animate-in ease-in-out duration-500">
        {/* กล่องโครงสร้าง 3 แถว เลื่อนซ้าย-ขวา แบบอิสระ (ความกว้างของใครของมัน ไม่ยืด) */}
        <div
          ref={scrollRef}
          className="overflow-x-auto flex flex-col gap-1.5 py-1 scroll-smooth [&::-webkit-scrollbar]:hidden"
          style={{ scrollbarWidth: "none" }}
        >
          {/* แถวที่ 1 */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setArea("ALL")}
              className={`h-[30px] text-xs transition-colors shrink-0 px-3 py-1 flex items-center rounded-lg whitespace-nowrap ${
                area === "ALL" || selectedAreaList.length === 0
                  ? "font-semibold text-blue-600 bg-blue-50/70"
                  : "text-slate-400 hover:text-blue-600 bg-slate-50 hover:bg-blue-50/50"
              }`}
            >
              {t("search.all_locations")}
            </button>
            {row1Areas.map(renderAreaChip)}
          </div>

          {/* แถวที่ 2 */}
          {row2Areas.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              {row2Areas.map(renderAreaChip)}
            </div>
          )}

          {/* แถวที่ 3 */}
          {row3Areas.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              {row3Areas.map(renderAreaChip)}
            </div>
          )}
        </div>

        {/* แถบ Gradient จางๆ ด้านซ้าย */}
        {showLeftArrow && (
          <div className="absolute left-8 top-0 bottom-0 w-12 bg-gradient-to-l from-transparent to-white pointer-events-none z-10 animate-in fade-in duration-200" />
        )}
        
        {/* แถบ Gradient จางๆ ด้านขวา */}
        {showRightArrow && (
          <div className="absolute right-8 top-0 bottom-0 w-12 bg-gradient-to-r from-transparent to-white pointer-events-none z-10 animate-in fade-in duration-200" />
        )}

        {/* ปุ่มลูกศรเลื่อนไปทางซ้าย */}
        {showLeftArrow && (
          <button
            onClick={() => handleScroll("left")}
            className="absolute left-0 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-all z-20 hover:scale-105 active:scale-95 duration-150"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {/* ปุ่มลูกศรเลื่อนไปทางขวา */}
        {showRightArrow && (
          <button
            onClick={() => handleScroll("right")}
            className="absolute right-0 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-all z-20 hover:scale-105 active:scale-95 duration-150"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
    )}
  </div>
)}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
