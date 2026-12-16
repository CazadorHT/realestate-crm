"use client";

import { useState, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import {
  Check,
  BedDouble,
  Sparkles,
  MapPin,
  Layers,
  X,
  Wallet,
  SlidersHorizontal,
  Loader2,
  Bot,
  Flame,
  RotateCcw,
} from "lucide-react";
import { MdManageSearch, MdOutlinePets as PetIcon } from "react-icons/md";
import { FaTrainSubway as TrainIcon } from "react-icons/fa6";
import { RiArmchairFill as ArmchairIcon } from "react-icons/ri";
import {
  LISTING_TYPE_ORDER,
  LISTING_TYPE_LABELS,
  PROPERTY_STATUS_ORDER,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_ORDER,
  PROPERTY_TYPE_LABELS,
  PROPERTY_TYPE_ICONS,
  PropertyType,
} from "@/features/properties/labels";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getProvinceName, getDistrictName } from "@/lib/utils/provinces";

interface Filters {
  q: string;
  listing: string;
  bedrooms: string;
  bathrooms: string;
  minPrice: string;
  maxPrice: string;
  province: string;
  district: string;
  popular_area: string;
  status: string;
  type: string;
  sortBy: string;
  sortOrder: string;
  nearTransit: string;
  petFriendly: string;
  fullyFurnished: string;
  needsAiReview: string;
}

interface AdvancedFiltersProps {
  id?: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  filters: Filters;
  setFilters: (filters: any) => void;
  applyFilters: () => void;
  clearFilters: () => void;
  activeFilterCount: number;
  totalCount: number;
  filterMetadata?: any[];
  isLoadingMetadata?: boolean;
}

type TabId = "budget" | "location" | "rooms" | "special" | "manage";

export function AdvancedFilters({
  open,
  setOpen,
  filters,
  setFilters,
  applyFilters,
  clearFilters,
  totalCount,
  filterMetadata = [],
  isLoadingMetadata = false,
}: AdvancedFiltersProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const [activeTab, setActiveTab] = useState<TabId>("budget");
  const [showAllProvinces, setShowAllProvinces] = useState(false);
  const [showAllAreas, setShowAllAreas] = useState(false);
  const [priceMode, setPriceMode] = useState<"SALE" | "RENT">(
    filters.listing === "RENT" ? "RENT" : "SALE",
  );
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const ITEMS_LIMIT = 8;

  const effectivePriceMode: "SALE" | "RENT" =
    filters.listing === "RENT"
      ? "RENT"
      : filters.listing === "SALE"
        ? "SALE"
        : priceMode;

  const isRentMode = effectivePriceMode === "RENT";
  const SLIDER_MAX = isRentMode ? 120000 : 30000000;
  const SLIDER_STEP = isRentMode ? 1000 : 500000;

  const sliderValues = useMemo(() => {
    const minVal = filters.minPrice
      ? Math.min(Math.max(0, parseInt(filters.minPrice, 10) || 0), SLIDER_MAX)
      : 0;
    const maxVal = filters.maxPrice
      ? Math.min(Math.max(minVal, parseInt(filters.maxPrice, 10) || SLIDER_MAX), SLIDER_MAX)
      : SLIDER_MAX;
    return [minVal, maxVal];
  }, [filters.minPrice, filters.maxPrice, SLIDER_MAX]);

  const handleSliderChange = (vals: number[]) => {
    const [minV, maxV] = vals;
    const nextMin = minV > 0 ? String(minV) : "";
    const nextMax = maxV < SLIDER_MAX ? String(maxV) : "";
    setFilters((prev: any) => ({
      ...prev,
      listing:
        (nextMin || nextMax) && prev.listing === "ALL"
          ? isRentMode
            ? "RENT"
            : "SALE"
          : prev.listing,
      minPrice: nextMin,
      maxPrice: nextMax,
    }));
  };

  const handleSelectTab = (tabId: TabId) => {
    setActiveTab(tabId);
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  };

  // Metadata Extraction & Pre-aggregations
  const {
    typeCounts,
    statusCounts,
    listingCounts,
    availableProvinces,
    availableAreas,
    salePriceCounts,
    rentPriceCounts,
    bedroomCounts,
    bathroomCounts,
    amenityCounts,
  } = useMemo(() => {
    const typeCounts: Record<string, number> = {};
    const statusCounts: Record<string, number> = {};
    const listingCounts: Record<string, number> = {
      SALE: 0,
      RENT: 0,
      SALE_AND_RENT: 0,
    };
    const provincesMap = new Map<string, number>();
    const areasMap = new Map<string, number>();

    const salePriceCounts = [0, 0, 0, 0];
    const rentPriceCounts = [0, 0, 0, 0, 0, 0, 0];
    const bedroomCounts: Record<string, number> = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
    };
    const bathroomCounts: Record<string, number> = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
    };
    const amenityCounts = {
      nearTransit: 0,
      petFriendly: 0,
      fullyFurnished: 0,
      needsAiReview: 0,
    };

    filterMetadata.forEach((p: any) => {
      const pType = (p.property_type || p.type) as string;
      if (pType) {
        typeCounts[pType] = (typeCounts[pType] || 0) + 1;
      }

      if (p.status) {
        statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
      }

      if (p.listing_type && listingCounts[p.listing_type] !== undefined) {
        listingCounts[p.listing_type]++;
      }

      if (p.province) {
        provincesMap.set(p.province, (provincesMap.get(p.province) || 0) + 1);
      }

      if (p.popular_area && p.popular_area.trim() !== "") {
        if (!filters.province || p.province === filters.province) {
          const cleanArea = p.popular_area.trim();
          areasMap.set(cleanArea, (areasMap.get(cleanArea) || 0) + 1);
        }
      }

      const sPrice = Number(p.price || p.original_price || 0);
      if (sPrice > 0) {
        if (sPrice <= 3000000) salePriceCounts[0]++;
        else if (sPrice <= 7000000) salePriceCounts[1]++;
        else if (sPrice <= 15000000) salePriceCounts[2]++;
        else salePriceCounts[3]++;
      }

      const rPrice = Number(p.rental_price || p.original_rental_price || 0);
      if (rPrice > 0) {
        if (rPrice <= 15000) rentPriceCounts[0]++;
        else if (rPrice <= 20000) rentPriceCounts[1]++;
        else if (rPrice <= 30000) rentPriceCounts[2]++;
        else if (rPrice <= 45000) rentPriceCounts[3]++;
        else if (rPrice <= 70000) rentPriceCounts[4]++;
        else if (rPrice <= 100000) rentPriceCounts[5]++;
        else rentPriceCounts[6]++;
      }

      if (p.bedrooms) {
        const b = Number(p.bedrooms);
        if (b >= 4) bedroomCounts["4"]++;
        else if (b > 0) bedroomCounts[String(b)] = (bedroomCounts[String(b)] || 0) + 1;
      }

      if (p.bathrooms) {
        const b = Number(p.bathrooms);
        if (b >= 4) bathroomCounts["4"]++;
        else if (b > 0) bathroomCounts[String(b)] = (bathroomCounts[String(b)] || 0) + 1;
      }

      if (p.is_pet_friendly) amenityCounts.petFriendly++;
      if (p.is_fully_furnished) amenityCounts.fullyFurnished++;
      if (p.near_transit || p.transit_station_name) amenityCounts.nearTransit++;
      if (p.requires_ai_review || p.needs_ai_review) amenityCounts.needsAiReview++;
    });

    return {
      typeCounts,
      statusCounts,
      listingCounts,
      availableProvinces: Array.from(provincesMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => {
          const nameA = getProvinceName(a.name, isEn ? "en" : "th");
          const nameB = getProvinceName(b.name, isEn ? "en" : "th");
          return nameA.localeCompare(nameB, isEn ? "en" : "th", { sensitivity: "base" });
        }),
      availableAreas: Array.from(areasMap.entries())
        .filter(([name]) => Boolean(name && name.trim() !== ""))
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => {
          const nameA = getDistrictName(a.name, isEn ? "en" : "th");
          const nameB = getDistrictName(b.name, isEn ? "en" : "th");
          return nameA.localeCompare(nameB, isEn ? "en" : "th", { sensitivity: "base" });
        }),
      salePriceCounts,
      rentPriceCounts,
      bedroomCounts,
      bathroomCounts,
      amenityCounts,
    };
  }, [filterMetadata, isEn, filters.province]);

  // Live filter count calculation mirroring actual server query logic
  const liveFilteredCount = useMemo(() => {
    if (!filterMetadata || filterMetadata.length === 0) return totalCount;
    return filterMetadata.filter((p: any) => {
      if (filters.status !== "ALL" && p.status !== filters.status) return false;

      const pType = (p.property_type || p.type) as string;
      if (filters.type !== "ALL" && pType !== filters.type) return false;

      if (filters.listing !== "ALL") {
        if (
          filters.listing === "SALE" &&
          p.listing_type !== "SALE" &&
          p.listing_type !== "SALE_AND_RENT"
        )
          return false;
        if (
          filters.listing === "RENT" &&
          p.listing_type !== "RENT" &&
          p.listing_type !== "SALE_AND_RENT"
        )
          return false;
        if (
          filters.listing === "SALE_AND_RENT" &&
          p.listing_type !== "SALE_AND_RENT"
        )
          return false;
      }

      if (filters.province && p.province !== filters.province) return false;
      if (filters.district && p.district !== filters.district) return false;
      if (filters.popular_area && p.popular_area !== filters.popular_area)
        return false;

      if (filters.bedrooms) {
        const b = Number(p.bedrooms || 0);
        if (filters.bedrooms === "4+" && b < 4) return false;
        else if (filters.bedrooms !== "4+" && b !== Number(filters.bedrooms))
          return false;
      }

      if (filters.bathrooms) {
        const b = Number(p.bathrooms || 0);
        if (filters.bathrooms === "4+" && b < 4) return false;
        else if (filters.bathrooms !== "4+" && b !== Number(filters.bathrooms))
          return false;
      }

      if (filters.petFriendly === "true" && !p.is_pet_friendly) return false;
      if (filters.fullyFurnished === "true" && !p.is_fully_furnished)
        return false;
      if (
        filters.nearTransit === "true" &&
        !p.near_transit &&
        !p.transit_station_name
      )
        return false;
      if (
        filters.needsAiReview === "true" &&
        !p.requires_ai_review &&
        !p.needs_ai_review
      )
        return false;

      const checkPrice =
        effectivePriceMode === "RENT"
          ? Number(p.rental_price || p.original_rental_price || 0)
          : Number(p.price || p.original_price || 0);

      if (filters.minPrice) {
        const min = Number(filters.minPrice);
        if (!checkPrice || checkPrice < min) return false;
      }
      if (filters.maxPrice) {
        const max = Number(filters.maxPrice);
        if (!checkPrice || checkPrice > max) return false;
      }

      return true;
    }).length;
  }, [filterMetadata, filters, totalCount, effectivePriceMode]);

  const hasActivePrice = Boolean(filters.minPrice || filters.maxPrice);
  const isCustomSort =
    filters.sortBy !== "created_at" || filters.sortOrder !== "desc";

  const tabs = useMemo(
    () => [
      {
        id: "budget" as TabId,
        label: isEn ? "Budget & Type" : "งบ & ประเภท",
        shortLabel: isEn ? "Budget" : "งบ/ประเภท",
        icon: Wallet,
        accent: "bg-blue-600",
        count:
          (filters.listing !== "ALL" ? 1 : 0) +
          (filters.type !== "ALL" ? 1 : 0) +
          (hasActivePrice ? 1 : 0),
      },
      {
        id: "location" as TabId,
        label: isEn ? "Location" : "จังหวัด & ทำเล",
        shortLabel: isEn ? "Location" : "ทำเล",
        icon: MapPin,
        accent: "bg-sky-600",
        count:
          (filters.province ? 1 : 0) +
          (filters.popular_area ? 1 : 0) +
          (filters.district ? 1 : 0),
      },
      {
        id: "rooms" as TabId,
        label: isEn ? "Unit Specs" : "สเปกห้อง",
        shortLabel: isEn ? "Rooms" : "สเปกห้อง",
        icon: BedDouble,
        accent: "bg-purple-600",
        count: (filters.bedrooms ? 1 : 0) + (filters.bathrooms ? 1 : 0),
      },
      {
        id: "special" as TabId,
        label: isEn ? "Special Features" : "คุณสมบัติพิเศษ",
        shortLabel: isEn ? "Features" : "พิเศษ",
        icon: Sparkles,
        accent: "bg-emerald-500",
        count:
          (filters.nearTransit === "true" ? 1 : 0) +
          (filters.petFriendly === "true" ? 1 : 0) +
          (filters.fullyFurnished === "true" ? 1 : 0) +
          (filters.needsAiReview === "true" ? 1 : 0),
      },
      {
        id: "manage" as TabId,
        label: isEn ? "Status & Sort" : "สถานะ & เรียง",
        shortLabel: isEn ? "Status" : "สถานะ/เรียง",
        icon: SlidersHorizontal,
        accent: "bg-amber-500",
        count: (filters.status !== "ALL" ? 1 : 0) + (isCustomSort ? 1 : 0),
      },
    ],
    [filters, hasActivePrice, isCustomSort, isEn],
  );

  // Active chips summary for quick removal from any tab
  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; onClear: () => void }[] = [];

    if (filters.listing !== "ALL") {
      const lbl = LISTING_TYPE_LABELS[filters.listing as keyof typeof LISTING_TYPE_LABELS];
      chips.push({
        key: "listing",
        label: lbl ? (isEn ? lbl.en : lbl.th) : filters.listing,
        onClear: () =>
          setFilters((prev: any) => ({ ...prev, listing: "ALL", minPrice: "", maxPrice: "" })),
      });
    }
    if (filters.type !== "ALL") {
      const lbl = PROPERTY_TYPE_LABELS[filters.type as PropertyType];
      chips.push({
        key: "type",
        label: lbl ? (isEn ? lbl.en : lbl.th) : filters.type,
        onClear: () => setFilters((prev: any) => ({ ...prev, type: "ALL" })),
      });
    }
    if (hasActivePrice) {
      const min = filters.minPrice ? Number(filters.minPrice).toLocaleString() : "";
      const max = filters.maxPrice ? Number(filters.maxPrice).toLocaleString() : "";
      const label = min && max ? `฿${min} - ฿${max}` : min ? `≥ ฿${min}` : `≤ ฿${max}`;
      chips.push({
        key: "price",
        label,
        onClear: () => setFilters((prev: any) => ({ ...prev, minPrice: "", maxPrice: "" })),
      });
    }
    if (filters.province) {
      chips.push({
        key: "province",
        label: getProvinceName(filters.province, isEn ? "en" : "th"),
        onClear: () =>
          setFilters((prev: any) => ({ ...prev, province: "", popular_area: "" })),
      });
    }
    if (filters.popular_area) {
      chips.push({
        key: "popular_area",
        label: getDistrictName(filters.popular_area, isEn ? "en" : "th"),
        onClear: () => setFilters((prev: any) => ({ ...prev, popular_area: "" })),
      });
    }
    if (filters.bedrooms) {
      chips.push({
        key: "bedrooms",
        label: isEn ? `${filters.bedrooms} Bed` : `${filters.bedrooms} ห้องนอน`,
        onClear: () => setFilters((prev: any) => ({ ...prev, bedrooms: "" })),
      });
    }
    if (filters.bathrooms) {
      chips.push({
        key: "bathrooms",
        label: isEn ? `${filters.bathrooms} Bath` : `${filters.bathrooms} ห้องน้ำ`,
        onClear: () => setFilters((prev: any) => ({ ...prev, bathrooms: "" })),
      });
    }
    if (filters.nearTransit === "true") {
      chips.push({
        key: "nearTransit",
        label: isEn ? "Near BTS/MRT" : "ใกล้รถไฟฟ้า",
        onClear: () => setFilters((prev: any) => ({ ...prev, nearTransit: "" })),
      });
    }
    if (filters.petFriendly === "true") {
      chips.push({
        key: "petFriendly",
        label: isEn ? "Pet Friendly" : "เลี้ยงสัตว์ได้",
        onClear: () => setFilters((prev: any) => ({ ...prev, petFriendly: "" })),
      });
    }
    if (filters.fullyFurnished === "true") {
      chips.push({
        key: "fullyFurnished",
        label: isEn ? "Fully Furnished" : "ตกแต่งครบ",
        onClear: () => setFilters((prev: any) => ({ ...prev, fullyFurnished: "" })),
      });
    }
    if (filters.needsAiReview === "true") {
      chips.push({
        key: "needsAiReview",
        label: isEn ? "AI Review" : "ตรวจร่าง AI",
        onClear: () => setFilters((prev: any) => ({ ...prev, needsAiReview: "" })),
      });
    }
    if (filters.status !== "ALL") {
      const lbl = PROPERTY_STATUS_LABELS[filters.status as keyof typeof PROPERTY_STATUS_LABELS];
      chips.push({
        key: "status",
        label: lbl ? (isEn ? lbl.en : lbl.th) : filters.status,
        onClear: () => setFilters((prev: any) => ({ ...prev, status: "ALL" })),
      });
    }

    return chips;
  }, [filters, hasActivePrice, isEn, setFilters]);

  const isPriceRangeInvalid = Boolean(
    filters.minPrice &&
      filters.maxPrice &&
      Number(filters.minPrice) > Number(filters.maxPrice),
  );

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      scrollable={false}
      confirmOnClose={false}
      className="sm:max-w-3xl"
      title={
        <div className="flex items-center justify-between gap-2 w-full pr-7">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-blue-50 rounded-xl shrink-0">
              <MdManageSearch className="h-5 w-5 text-blue-600" />
            </div>
            <span className="text-lg sm:text-xl font-semibold text-slate-900">
              {isEn ? "Advanced Filters" : "ตัวกรองขั้นสูง"}
            </span>
            {(activeChips.length > 0 || isCustomSort) && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                {activeChips.length + (isCustomSort ? 1 : 0)}
              </span>
            )}
            {isLoadingMetadata && (
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            )}
          </div>
          {(activeChips.length > 0 || isCustomSort) && (
            <button
              type="button"
              onClick={() => clearFilters()}
              className="text-xs font-semibold text-rose-500 hover:text-rose-600 px-2.5 py-1.5 rounded-lg bg-rose-50/80 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
            >
              {isEn ? "Clear All" : "ล้างทั้งหมด"}
            </button>
          )}
        </div>
      }
      description={
        isEn
          ? "Select a category on the left to filter properties quickly"
          : "เลือกหมวดหมู่ด้านซ้ายเพื่อกรองทรัพย์ได้อย่างรวดเร็ว"
      }
      footer={
        <div className="w-full space-y-2.5">
          {activeChips.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {activeChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    onClick={chip.onClear}
                    className="p-0.5 rounded-full hover:bg-blue-200/60 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <Button
            type="button"
            disabled={isPriceRangeInvalid}
            className="w-full h-12 text-base font-bold rounded-xl bg-linear-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white shadow-lg shadow-blue-200/50 cursor-pointer disabled:opacity-50"
            onClick={() => applyFilters()}
          >
            <Check className="h-4 w-4 mr-1.5" />
            {isEn
              ? `Show ${liveFilteredCount} Listings`
              : `ดูผลลัพธ์ (${liveFilteredCount} รายการ)`}
          </Button>
        </div>
      }
    >
      {/* Master-Detail Split View */}
      <div className="flex h-[58vh] sm:h-[520px] max-h-[65vh] border border-slate-200/80 rounded-2xl overflow-hidden bg-slate-50/50">
        {/* Left Vertical Navigation Rail */}
        <nav
          aria-label={isEn ? "Filter categories" : "หมวดหมู่ตัวกรอง"}
          className="w-[88px] sm:w-[172px] shrink-0 bg-slate-100/80 border-r border-slate-200/80 overflow-y-auto py-2 space-y-1 no-scrollbar"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  "w-full relative flex flex-col sm:flex-row items-center sm:justify-between gap-1 sm:gap-2 px-1.5 sm:px-3.5 py-3 text-center sm:text-left transition-all cursor-pointer",
                  isActive
                    ? "bg-white text-blue-600 font-bold shadow-2xs"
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
                      "w-4 h-4 shrink-0",
                      isActive ? "text-blue-600" : "text-slate-400",
                    )}
                  />
                  <span className="text-[11px] sm:text-xs leading-tight truncate max-w-full">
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

        {/* Right Content Pane */}
        <div
          ref={contentScrollRef}
          className="flex-1 overflow-y-auto p-3.5 sm:p-5 bg-white space-y-6"
        >
          {/* TAB 1: BUDGET & PROPERTY TYPE */}
          {activeTab === "budget" && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Listing Type */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-blue-600 rounded-full" />
                  <span>{isEn ? "Listing Type" : "รูปแบบรายการ"}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, listing: "ALL" }))
                    }
                    className={cn(
                      "flex flex-col items-start justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                      filters.listing === "ALL"
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <span className="text-xs mb-1">
                      {isEn ? "All Listings" : "ทั้งหมด"}
                    </span>
                    <span
                      className={cn(
                        "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                        filters.listing === "ALL"
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {filterMetadata.length > 0 ? filterMetadata.length : totalCount}
                    </span>
                  </button>
                  {LISTING_TYPE_ORDER.map((t) => {
                    const count =
                      t === "SALE"
                        ? listingCounts.SALE + listingCounts.SALE_AND_RENT
                        : t === "RENT"
                          ? listingCounts.RENT + listingCounts.SALE_AND_RENT
                          : listingCounts[t];
                    const isActive = filters.listing === t;
                    const isDisabled = count === 0 && !isActive && filterMetadata.length > 0;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => {
                          if (isDisabled) return;
                          if (t === "RENT") setPriceMode("RENT");
                          else if (t === "SALE") setPriceMode("SALE");
                          setFilters((prev: any) => ({
                            ...prev,
                            listing: isActive ? "ALL" : t,
                            minPrice: "",
                            maxPrice: "",
                          }));
                        }}
                        className={cn(
                          "flex flex-col items-start justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs",
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                            : isDisabled
                              ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                        )}
                      >
                        <span className="text-xs mb-1">
                          {isEn ? LISTING_TYPE_LABELS[t].en : LISTING_TYPE_LABELS[t].th}
                        </span>
                        <div className="flex items-center gap-1">
                          {count > 0 && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          )}
                          <span
                            className={cn(
                              "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                              isActive
                                ? "bg-white/20 text-white"
                                : isDisabled
                                  ? "bg-slate-200/60 text-slate-400"
                                  : "bg-slate-100 text-slate-600",
                            )}
                          >
                            {count}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Price Range (Matched to Public PriceRangeSelect UI) */}
              <div id="tour-filter-price" className="space-y-3.5 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                    <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                    <span>{isEn ? "Price Range" : "ช่วงราคา"}</span>
                  </div>
                  {hasActivePrice && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev: any) => ({ ...prev, minPrice: "", maxPrice: "" }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{isEn ? "Reset" : "ล้างค่า"}</span>
                    </button>
                  )}
                </div>

                {/* Full-width Rent / Sale Toggle (matching Public PriceRangeSelect) */}
                {(filters.listing === "ALL" || filters.listing === "SALE_AND_RENT") && (
                  <div className="flex p-1 bg-slate-100 rounded-xl w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setPriceMode("RENT");
                        setFilters((prev: any) => ({ ...prev, minPrice: "", maxPrice: "" }));
                      }}
                      className={cn(
                        "flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all text-center cursor-pointer",
                        isRentMode
                          ? "bg-white text-slate-900 border border-blue-600 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800",
                      )}
                    >
                      {isEn ? "Rent Price" : "ราคาเช่า"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPriceMode("SALE");
                        setFilters((prev: any) => ({ ...prev, minPrice: "", maxPrice: "" }));
                      }}
                      className={cn(
                        "flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all text-center cursor-pointer",
                        !isRentMode
                          ? "bg-white text-slate-900 border border-blue-600 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800",
                      )}
                    >
                      {isEn ? "Sale Price" : "ราคาขาย"}
                    </button>
                  </div>
                )}

                {/* Min & Max Formatted Inputs */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>{isEn ? "Custom Budget" : "กำหนดงบประมาณเอง"}</span>
                    <span className="text-[11px] text-slate-400">
                      {isRentMode
                        ? isEn ? "฿/mo" : "บาท/เดือน"
                        : isEn ? "฿" : "บาท"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                        ฿
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder={isEn ? "From ฿0" : "เริ่มต้น 0"}
                        value={
                          filters.minPrice
                            ? Number(filters.minPrice.replace(/[^0-9]/g, "")).toLocaleString()
                            : ""
                        }
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9]/g, "");
                          setFilters((prev: any) => ({
                            ...prev,
                            listing:
                              raw && prev.listing === "ALL"
                                ? isRentMode
                                  ? "RENT"
                                  : "SALE"
                                : prev.listing,
                            minPrice: raw,
                          }));
                        }}
                        className="w-full h-9 pl-6 pr-2.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-hidden transition-all text-slate-900"
                      />
                    </div>

                    <span className="text-slate-300 font-semibold text-xs">-</span>

                    <div className="flex-1 relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                        ฿
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder={isEn ? "Any" : "ไม่จำกัด"}
                        value={
                          filters.maxPrice
                            ? Number(filters.maxPrice.replace(/[^0-9]/g, "")).toLocaleString()
                            : ""
                        }
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9]/g, "");
                          setFilters((prev: any) => ({
                            ...prev,
                            listing:
                              raw && prev.listing === "ALL"
                                ? isRentMode
                                  ? "RENT"
                                  : "SALE"
                                : prev.listing,
                            maxPrice: raw,
                          }));
                        }}
                        className="w-full h-9 pl-6 pr-2.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-hidden transition-all text-slate-900"
                      />
                    </div>
                  </div>
                  {isPriceRangeInvalid && (
                    <p className="text-[11px] font-semibold text-rose-600">
                      {isEn
                        ? "Min price cannot be greater than max price"
                        : "ราคาต่ำสุดต้องไม่มากกว่าราคาสูงสุด"}
                    </p>
                  )}
                </div>

                {/* Dual-Thumb Range Slider */}
                <div className="pt-1 px-1">
                  <Slider
                    value={sliderValues}
                    min={0}
                    max={SLIDER_MAX}
                    step={SLIDER_STEP}
                    onValueChange={handleSliderChange}
                    className="my-2.5"
                  />
                  <div className="flex justify-between items-center text-[10px] text-slate-400 font-medium">
                    <span>฿0</span>
                    <span>
                      {isRentMode
                        ? isEn ? "฿30k" : "3 หมื่น"
                        : isEn ? "฿10M" : "10 ล้าน"}
                    </span>
                    <span>
                      {isRentMode
                        ? isEn ? "฿60k" : "6 หมื่น"
                        : isEn ? "฿20M" : "20 ล้าน"}
                    </span>
                    <span>{isRentMode ? "฿120k+" : "฿30M+"}</span>
                  </div>
                </div>

                {/* Popular Ranges Presets (Compact Chips + Flame Sweet-Spot) */}
                {(() => {
                  const presets = isRentMode
                    ? [
                        { min: "0", max: "15000", label: "< 15,000", count: rentPriceCounts[0] || 0 },
                        { min: "15000", max: "20000", label: "15,000 - 20,000", count: rentPriceCounts[1] || 0 },
                        { min: "20000", max: "30000", label: "20,000 - 30,000", count: rentPriceCounts[2] || 0 },
                        { min: "30000", max: "45000", label: "30,000 - 45,000", count: rentPriceCounts[3] || 0 },
                        { min: "45000", max: "70000", label: "45,000 - 70,000", count: rentPriceCounts[4] || 0 },
                        { min: "70000", max: "100000", label: "70,000 - 100,000", count: rentPriceCounts[5] || 0 },
                        { min: "100000", max: "", label: "> 100,000", count: rentPriceCounts[6] || 0 },
                      ]
                    : [
                        { min: "0", max: "3000000", label: isEn ? "< 3M" : "< 3 ล้าน", count: salePriceCounts[0] || 0 },
                        { min: "3000000", max: "7000000", label: isEn ? "3 - 7M" : "3 - 7 ล้าน", count: salePriceCounts[1] || 0 },
                        { min: "7000000", max: "15000000", label: isEn ? "7 - 15M" : "7 - 15 ล้าน", count: salePriceCounts[2] || 0 },
                        { min: "15000000", max: "", label: isEn ? "> 15M" : "> 15 ล้าน", count: salePriceCounts[3] || 0 },
                      ];

                  const visiblePresets = presets.filter((preset) => {
                    const isActive =
                      filters.minPrice === preset.min &&
                      filters.maxPrice === preset.max;
                    return preset.count > 0 || isActive || filterMetadata.length === 0;
                  });

                  const maxCount = Math.max(0, ...visiblePresets.map((p) => p.count));
                  const sweetSpotLabel =
                    maxCount > 0 ? visiblePresets.find((p) => p.count === maxCount)?.label : null;

                  return (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <span className="text-xs font-semibold text-slate-700 block">
                        {isEn ? "Popular Ranges" : "ช่วงราคายอดนิยม"}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {visiblePresets.map((preset) => {
                          const isActive =
                            filters.minPrice === preset.min &&
                            filters.maxPrice === preset.max;
                          const isDisabled =
                            preset.count === 0 && !isActive && filterMetadata.length > 0;
                          const isSweetSpot = preset.label === sweetSpotLabel;

                          return (
                            <button
                              key={preset.label}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => {
                                if (isDisabled) return;
                                if (isActive) {
                                  setFilters((prev: any) => ({
                                    ...prev,
                                    minPrice: "",
                                    maxPrice: "",
                                  }));
                                } else {
                                  setFilters((prev: any) => ({
                                    ...prev,
                                    listing:
                                      prev.listing === "ALL"
                                        ? isRentMode
                                          ? "RENT"
                                          : "SALE"
                                        : prev.listing,
                                    minPrice: preset.min,
                                    maxPrice: preset.max,
                                  }));
                                }
                              }}
                              className={cn(
                                "px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all flex items-center gap-1.5",
                                isActive
                                  ? "bg-blue-600 text-white border-blue-600 shadow-xs cursor-pointer"
                                  : isDisabled
                                    ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed opacity-60"
                                    : isSweetSpot
                                      ? "bg-amber-50/70 border-amber-200 text-amber-900 hover:border-amber-400 hover:bg-amber-100/70 cursor-pointer"
                                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                              )}
                            >
                              {isSweetSpot && !isDisabled && (
                                <Flame
                                  className={cn(
                                    "h-3 w-3 shrink-0",
                                    isActive ? "text-white" : "text-amber-500 fill-amber-500",
                                  )}
                                />
                              )}
                              <span>{preset.label}</span>
                              {preset.count > 0 && (
                                <span
                                  className={cn(
                                    "text-[10px] px-1.5 py-0.5 rounded-full font-semibold",
                                    isActive
                                      ? "bg-white/20 text-white"
                                      : "bg-blue-50 text-blue-600 border border-blue-200/60",
                                  )}
                                >
                                  {preset.count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Property Type */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-indigo-500 rounded-full" />
                  <span>{isEn ? "Property Type" : "ประเภททรัพย์"}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, type: "ALL" }))
                    }
                    className={cn(
                      "flex items-center justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                      filters.type === "ALL"
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{isEn ? "All Types" : "ทุกประเภท"}</span>
                    </div>
                    <span
                      className={cn(
                        "text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0",
                        filters.type === "ALL"
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {filterMetadata.length > 0 ? filterMetadata.length : totalCount}
                    </span>
                  </button>
                  {PROPERTY_TYPE_ORDER.map((t) => {
                    const Icon = PROPERTY_TYPE_ICONS[t as PropertyType];
                    const count = typeCounts[t] || 0;
                    const isActive = filters.type === t;
                    const isDisabled = count === 0 && !isActive && filterMetadata.length > 0;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isDisabled}
                        onClick={() =>
                          !isDisabled &&
                          setFilters((prev: any) => ({
                            ...prev,
                            type: isActive ? "ALL" : t,
                          }))
                        }
                        className={cn(
                          "flex items-center justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs",
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                            : isDisabled
                              ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                        )}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                          <span className="truncate">
                            {isEn ? PROPERTY_TYPE_LABELS[t].en : PROPERTY_TYPE_LABELS[t].th}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0 ml-1",
                            isActive
                              ? "bg-white/20 text-white"
                              : isDisabled
                                ? "bg-slate-200/60 text-slate-400"
                                : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LOCATION */}
          {activeTab === "location" && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Provinces */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-blue-600 rounded-full" />
                  <span>{isEn ? "Province" : "จังหวัด"}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({
                        ...prev,
                        province: "",
                        popular_area: "",
                      }))
                    }
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-bold border-2 transition-all cursor-pointer",
                      !filters.province
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    {isEn ? "All Provinces" : "ทุกจังหวัด"}
                  </button>
                  {availableProvinces
                    .slice(0, showAllProvinces ? undefined : ITEMS_LIMIT)
                    .map((p) => {
                      const isActive = filters.province === p.name;
                      const isDisabled = p.count === 0 && !isActive;
                      return (
                        <button
                          key={p.name}
                          type="button"
                          disabled={isDisabled}
                          onClick={() =>
                            !isDisabled &&
                            setFilters((prev: any) => ({
                              ...prev,
                              province: isActive ? "" : p.name,
                              popular_area: "",
                            }))
                          }
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border-2 transition-all",
                            isActive
                              ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                              : isDisabled
                                ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                                : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                          )}
                        >
                          <span>{getProvinceName(p.name, isEn ? "en" : "th")}</span>
                          <span
                            className={cn(
                              "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-slate-100 text-slate-600",
                            )}
                          >
                            {p.count}
                          </span>
                        </button>
                      );
                    })}
                  {availableProvinces.length > ITEMS_LIMIT && (
                    <button
                      type="button"
                      onClick={() => setShowAllProvinces(!showAllProvinces)}
                      className="px-3 py-2 rounded-xl text-xs font-bold border-2 border-dashed border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-700 transition-all cursor-pointer"
                    >
                      {showAllProvinces
                        ? isEn ? "Show Less" : "แสดงน้อยลง"
                        : isEn
                          ? `+${availableProvinces.length - ITEMS_LIMIT} More`
                          : `+${availableProvinces.length - ITEMS_LIMIT} เพิ่มเติม`}
                    </button>
                  )}
                </div>
              </div>

              {/* Popular Areas */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-sky-500 rounded-full" />
                  <span>{isEn ? "Popular Area / Zone" : "ย่าน / ทำเลยอดนิยม"}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, popular_area: "" }))
                    }
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-bold border-2 transition-all cursor-pointer",
                      !filters.popular_area
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    {isEn ? "All Areas" : "ทุกย่านทำเล"}
                  </button>
                  {availableAreas
                    .slice(0, showAllAreas ? undefined : ITEMS_LIMIT)
                    .map((a) => {
                      const isActive = filters.popular_area === a.name;
                      const isDisabled = a.count === 0 && !isActive;
                      return (
                        <button
                          key={a.name}
                          type="button"
                          disabled={isDisabled}
                          onClick={() =>
                            !isDisabled &&
                            setFilters((prev: any) => ({
                              ...prev,
                              popular_area: isActive ? "" : a.name,
                            }))
                          }
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border-2 transition-all",
                            isActive
                              ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                              : isDisabled
                                ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                                : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                          )}
                        >
                          <span>{getDistrictName(a.name, isEn ? "en" : "th")}</span>
                          <span
                            className={cn(
                              "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-slate-100 text-slate-600",
                            )}
                          >
                            {a.count}
                          </span>
                        </button>
                      );
                    })}
                  {availableAreas.length > ITEMS_LIMIT && (
                    <button
                      type="button"
                      onClick={() => setShowAllAreas(!showAllAreas)}
                      className="px-3 py-2 rounded-xl text-xs font-bold border-2 border-dashed border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-700 transition-all cursor-pointer"
                    >
                      {showAllAreas
                        ? isEn ? "Show Less" : "แสดงน้อยลง"
                        : isEn
                          ? `+${availableAreas.length - ITEMS_LIMIT} More`
                          : `+${availableAreas.length - ITEMS_LIMIT} เพิ่มเติม`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: UNIT SPECS (BEDROOMS & BATHROOMS) */}
          {activeTab === "rooms" && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Bedrooms */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-indigo-600 rounded-full" />
                  <span>{isEn ? "Bedrooms" : "จำนวนห้องนอน"}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, bedrooms: "" }))
                    }
                    className={cn(
                      "h-10 min-w-20 px-3.5 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                      !filters.bedrooms
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    {isEn ? "All" : "ทั้งหมด"}
                  </button>
                  {["1", "2", "3", "4+"].map((val) => {
                    const countKey = val === "4+" ? "4" : val;
                    const count = bedroomCounts[countKey] || 0;
                    const isActive = filters.bedrooms === val;
                    const isDisabled = count === 0 && !isActive && filterMetadata.length > 0;
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={isDisabled}
                        onClick={() =>
                          !isDisabled &&
                          setFilters((prev: any) => ({
                            ...prev,
                            bedrooms: isActive ? "" : val,
                          }))
                        }
                        className={cn(
                          "flex items-center justify-center gap-1.5 h-10 min-w-16 px-3.5 rounded-xl border-2 transition-all font-bold text-xs",
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                            : isDisabled
                              ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                        )}
                      >
                        <span>{val}</span>
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                            isActive
                              ? "bg-white/20 text-white"
                              : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bathrooms */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-sky-500 rounded-full" />
                  <span>{isEn ? "Bathrooms" : "จำนวนห้องน้ำ"}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, bathrooms: "" }))
                    }
                    className={cn(
                      "h-10 min-w-20 px-3.5 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                      !filters.bathrooms
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    {isEn ? "All" : "ทั้งหมด"}
                  </button>
                  {["1", "2", "3", "4+"].map((val) => {
                    const countKey = val === "4+" ? "4" : val;
                    const count = bathroomCounts[countKey] || 0;
                    const isActive = filters.bathrooms === val;
                    const isDisabled = count === 0 && !isActive && filterMetadata.length > 0;
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={isDisabled}
                        onClick={() =>
                          !isDisabled &&
                          setFilters((prev: any) => ({
                            ...prev,
                            bathrooms: isActive ? "" : val,
                          }))
                        }
                        className={cn(
                          "flex items-center justify-center gap-1.5 h-10 min-w-16 px-3.5 rounded-xl border-2 transition-all font-bold text-xs",
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                            : isDisabled
                              ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                        )}
                      >
                        <span>{val}</span>
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                            isActive
                              ? "bg-white/20 text-white"
                              : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SPECIAL FEATURES */}
          {activeTab === "special" && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                <span className="w-1.5 h-5 bg-emerald-500 rounded-full" />
                <span>{isEn ? "Special Features" : "คุณสมบัติพิเศษ"}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  {
                    id: "nearTransit",
                    label: isEn ? "Near BTS / MRT" : "ใกล้รถไฟฟ้า",
                    icon: TrainIcon,
                    activeBg: "bg-blue-600 border-blue-600 shadow-blue-500/20",
                    iconColor: "text-blue-500",
                    count: amenityCounts.nearTransit,
                  },
                  {
                    id: "petFriendly",
                    label: isEn ? "Pet Friendly" : "เลี้ยงสัตว์ได้",
                    icon: PetIcon,
                    activeBg: "bg-orange-600 border-orange-600 shadow-orange-500/20",
                    iconColor: "text-orange-500",
                    count: amenityCounts.petFriendly,
                  },
                  {
                    id: "fullyFurnished",
                    label: isEn ? "Fully Furnished" : "ตกแต่งครบ",
                    icon: ArmchairIcon,
                    activeBg: "bg-emerald-600 border-emerald-600 shadow-emerald-500/20",
                    iconColor: "text-emerald-500",
                    count: amenityCounts.fullyFurnished,
                  },
                  {
                    id: "needsAiReview",
                    label: isEn ? "AI Review Drafts" : "ตรวจร่าง AI",
                    icon: Bot,
                    activeBg: "bg-purple-600 border-purple-600 shadow-purple-500/20",
                    iconColor: "text-purple-500",
                    count: amenityCounts.needsAiReview,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  const isActive = filters[item.id as keyof Filters] === "true";
                  const isDisabled = item.count === 0 && !isActive && filterMetadata.length > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() =>
                        !isDisabled &&
                        setFilters((prev: any) => ({
                          ...prev,
                          [item.id]: isActive ? "" : "true",
                        }))
                      }
                      className={cn(
                        "flex flex-col items-center justify-center gap-2 px-2 py-4 rounded-2xl border-2 transition-colors duration-200 relative",
                        isActive
                          ? `${item.activeBg} text-white shadow-md cursor-pointer`
                          : isDisabled
                            ? "bg-slate-100 border-transparent text-slate-300 cursor-not-allowed"
                            : "bg-slate-50 border-slate-100 text-slate-700 hover:border-slate-300 cursor-pointer",
                      )}
                    >
                      {item.count > 0 && (
                        <span
                          className={cn(
                            "absolute -top-1.5 -right-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow-2xs z-10",
                            isActive
                              ? "bg-white text-blue-600"
                              : "bg-emerald-500 text-white",
                          )}
                        >
                          {item.count}
                        </span>
                      )}
                      <Icon
                        className={cn(
                          "h-5 w-5",
                          isActive
                            ? "text-white"
                            : isDisabled
                              ? "text-slate-300"
                              : item.iconColor,
                        )}
                      />
                      <span className="text-[11px] font-medium text-center leading-tight">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: STATUS & SORT */}
          {activeTab === "manage" && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Listing Status */}
              <div id="tour-filter-status" className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-amber-500 rounded-full" />
                  <span>{isEn ? "Listing Status" : "สถานะประกาศ"}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev: any) => ({ ...prev, status: "ALL" }))
                    }
                    className={cn(
                      "flex items-center justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                      filters.status === "ALL"
                        ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <span>{isEn ? "All Statuses" : "ทุกสถานะ"}</span>
                    <span
                      className={cn(
                        "text-[10px] px-1.5 py-0.5 rounded-md font-semibold",
                        filters.status === "ALL"
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {filterMetadata.length > 0 ? filterMetadata.length : totalCount}
                    </span>
                  </button>
                  {PROPERTY_STATUS_ORDER.map((s) => {
                    const count = statusCounts[s] || 0;
                    const isActive = filters.status === s;
                    const isDisabled = count === 0 && !isActive && filterMetadata.length > 0;
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={isDisabled}
                        onClick={() =>
                          !isDisabled &&
                          setFilters((prev: any) => ({
                            ...prev,
                            status: isActive ? "ALL" : s,
                          }))
                        }
                        className={cn(
                          "flex items-center justify-between p-2.5 rounded-xl border-2 transition-all font-bold text-xs",
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm cursor-pointer"
                            : isDisabled
                              ? "bg-slate-100/70 border-slate-200/60 text-slate-400 cursor-not-allowed opacity-50"
                              : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer",
                        )}
                      >
                        <span className="truncate mr-1">
                          {isEn ? PROPERTY_STATUS_LABELS[s].en : PROPERTY_STATUS_LABELS[s].th}
                        </span>
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0",
                            isActive
                              ? "bg-white/20 text-white"
                              : isDisabled
                                ? "bg-slate-200/60 text-slate-400"
                                : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sort Order */}
              <div id="tour-filter-sort" className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <span className="w-1.5 h-5 bg-blue-600 rounded-full" />
                  <span>{isEn ? "Sort By" : "เรียงตาม"}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "created_at-desc", label: isEn ? "Newest First" : "ใหม่ล่าสุด" },
                    { id: "created_at-asc", label: isEn ? "Oldest First" : "เก่าสุด" },
                    { id: "price-desc", label: isEn ? "Price: High to Low" : "ราคาสูงสุด" },
                    { id: "price-asc", label: isEn ? "Price: Low to High" : "ราคาต่ำสุด" },
                  ].map((opt) => {
                    const isActive = `${filters.sortBy}-${filters.sortOrder}` === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const [sortBy, sortOrder] = opt.id.split("-");
                          setFilters((prev: any) => ({
                            ...prev,
                            sortBy,
                            sortOrder,
                          }));
                        }}
                        className={cn(
                          "flex items-center justify-center p-3 rounded-xl border-2 transition-all font-bold text-xs cursor-pointer",
                          isActive
                            ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                            : "bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ResponsiveDialog>
  );
}
