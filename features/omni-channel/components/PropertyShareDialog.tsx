"use client";

import React, { useState, useEffect, useRef } from "react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Building2, 
  Search, 
  Send, 
  Loader2, 
  MapPin, 
  Tag, 
  Key,
  Repeat,
  Home,
  Map as MapIcon,
  Briefcase,
  Store,
  CheckCircle2,
  Filter,
  X,
  Sparkles,
  SlidersHorizontal,
  Train,
  PawPrint,
  Armchair,
  Globe,
  ShoppingBag,
  Flame,
  Building,
  ChevronDown,
  Check,
  CalendarClock,
  LayoutGrid,
  Compass,
  Clock,
  BedDouble,
} from "lucide-react";
import { searchPropertiesAction } from "@/features/leads/actions";
import { sendPropertyCardAction } from "../actions";
import { toast } from "sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { StationSearchSelect } from "@/components/public/search/StationSearchSelect";
import { PriceRangeSelect } from "@/components/public/search/PriceRangeSelect";
import { AreaSizeSelect } from "@/components/public/search/AreaSizeSelect";
import { MagicAiSearch } from "@/components/public/search/MagicAiSearch";
import { getLocaleValue } from "@/lib/utils/locale-utils";
import { translateLocation } from "@/lib/utils/provinces";
import { m, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";

interface FilterDropdownOption {
  id: string;
  label: string;
  count?: number;
  badgeClass?: string;
  group?: string;
}

interface FilterDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: FilterDropdownOption[];
  placeholder: string;
  allLabel?: string;
  allCount?: number;
  className?: string;
  align?: "left" | "right";
  buttonHeight?: string;
}

function FilterDropdown({
  value,
  onChange,
  options,
  placeholder,
  allLabel,
  allCount,
  className,
  align = "left",
  buttonHeight = "h-10",
}: FilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isOpen]);

  const selectedOpt = options.find((o) => o.id === value);
  const displayText = value === "ALL" ? (allLabel || placeholder) : (selectedOpt?.label || placeholder);

  return (
    <div ref={containerRef} className={cn("relative inline-block", isOpen ? "z-50" : "z-0", className)}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "w-full px-3 rounded-xl bg-white border border-slate-200 text-xs font-medium flex items-center justify-between gap-2 shadow-2xs hover:border-slate-300 transition-all cursor-pointer text-slate-700 select-none",
          buttonHeight,
          isOpen && "border-blue-500 ring-2 ring-blue-500/20"
        )}
      >
        <span className="truncate">{displayText}</span>
        <ChevronDown className={cn("w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200", isOpen && "rotate-180")} />
      </button>

      {isOpen && (
        <div
          className={cn(
            "absolute top-full mt-1.5 w-56 max-h-64 overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-2xl py-1 z-[9999] animate-in fade-in-0 zoom-in-95",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          {allLabel && (
            <button
              type="button"
              onClick={() => {
                onChange("ALL");
                setIsOpen(false);
              }}
              className={cn(
                "w-full px-3 py-2 text-xs flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer",
                value === "ALL" ? "bg-blue-50/70 text-blue-700 font-bold" : "text-slate-700"
              )}
            >
              <span>{allLabel}</span>
              {allCount !== undefined && allCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600">
                  {allCount}
                </span>
              )}
            </button>
          )}

          {options.map((opt, idx) => {
            const isSelected = value === opt.id;
            const showGroupHeader = opt.group && (idx === 0 || options[idx - 1].group !== opt.group);

            return (
              <React.Fragment key={opt.id}>
                {showGroupHeader && (
                  <div className="px-3 pt-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 border-t border-slate-100 mt-1 flex items-center gap-1.5 bg-slate-50/50 select-none">
                    <span>{opt.group}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.id);
                    setIsOpen(false);
                  }}
                  className={cn(
                    "w-full px-3 py-2 text-xs flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer",
                    isSelected ? "bg-blue-50/70 text-blue-700 font-bold" : "text-slate-700"
                  )}
                >
                  <span>{opt.label}</span>
                  {opt.count !== undefined && opt.count > 0 && (
                    <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-md border", opt.badgeClass || "bg-blue-50 text-blue-600 border-blue-100")}>
                      {opt.count}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface PropertyShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
  onSuccess?: () => void;
}

export function PropertyShareDialog({
  isOpen,
  onClose,
  leadId,
  onSuccess,
}: PropertyShareDialogProps) {
  const { language, t } = useLanguage();
  const isEn = language === "en";

  // Filter States
  const [query, setQuery] = useState("");
  const [selectedLang, setSelectedLang] = useState<"th" | "en" | "cn" | "ru">(isEn ? "en" : "th");
  const [province, setProvince] = useState<string>("ALL");
  const [propertyType, setPropertyType] = useState<string>("ALL");
  const [listingType, setListingType] = useState<string>("ALL");
  const [sort, setSort] = useState<string>("NEWEST");
  
  const [minPrice, setMinPrice] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minSize, setMinSize] = useState<string>("");
  const [maxSize, setMaxSize] = useState<string>("");
  const [bedrooms, setBedrooms] = useState<string>("ALL");
  const [bathrooms, setBathrooms] = useState<string>("ALL");
  const [unitLayout, setUnitLayout] = useState<string>("ALL");
  const [leaseTerm, setLeaseTerm] = useState<string>("ALL");
  const [ageDays, setAgeDays] = useState<string>("ALL");
  const [transitStation, setTransitStation] = useState<string>("ALL");

  // Feature Toggles (All 10 Public Quick Icons)
  const [nearTrain, setNearTrain] = useState(false);
  const [petFriendly, setPetFriendly] = useState(false);
  const [fullyFurnished, setFullyFurnished] = useState(false);
  const [isForeigner, setIsForeigner] = useState(false);
  const [isInvestment, setIsInvestment] = useState(false);
  const [isHotDeal, setIsHotDeal] = useState(false);
  const [allowAirbnb, setAllowAirbnb] = useState(false);
  const [isCbd, setIsCbd] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [allowShortTerm, setAllowShortTerm] = useState(false);

  const [properties, setProperties] = useState<any[]>([]);
  const [totalMatches, setTotalMatches] = useState<number>(0);
  const [counts, setCounts] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [isBatchSending, setIsBatchSending] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ sent: number; total: number } | null>(null);
  const [selectedMap, setSelectedMap] = useState<Map<string, any>>(new Map());
  const [successSummary, setSuccessSummary] = useState<{ count: number; items: any[] } | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const selectedProperties = Array.from(selectedMap.values());

  const toggleSelectProperty = (property: any) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(property.id)) {
        next.delete(property.id);
      } else {
        next.set(property.id, property);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const allVisibleSelected =
      properties.length > 0 && properties.every((p) => selectedMap.has(p.id));
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (allVisibleSelected) {
        properties.forEach((p) => next.delete(p.id));
      } else {
        properties.forEach((p) => next.set(p.id, p));
      }
      return next;
    });
  };

  const fetchProperties = async (overrideQuery?: string) => {
    setLoading(true);
    try {
      const activeQuery = overrideQuery !== undefined ? overrideQuery : query;
      const parsedMinPrice = minPrice ? Number(minPrice) : undefined;
      const parsedMaxPrice = maxPrice ? Number(maxPrice) : undefined;
      const parsedMinSize = minSize ? Number(minSize) : undefined;
      const parsedMaxSize = maxSize ? Number(maxSize) : undefined;

      const res = await searchPropertiesAction({
        q: activeQuery.trim() || undefined,
        listing_type: listingType !== "ALL" ? listingType : undefined,
        property_type: propertyType !== "ALL" ? propertyType : undefined,
        province: province !== "ALL" ? province : undefined,
        bedrooms: bedrooms !== "ALL" ? bedrooms : undefined,
        bathrooms: bathrooms !== "ALL" ? bathrooms : undefined,
        unit_layout: unitLayout !== "ALL" ? unitLayout : undefined,
        lease_term: leaseTerm !== "ALL" ? leaseTerm : undefined,
        age_days: ageDays !== "ALL" ? ageDays : undefined,
        min_price: parsedMinPrice && Number.isFinite(parsedMinPrice) && parsedMinPrice > 0 ? parsedMinPrice : undefined,
        max_price: parsedMaxPrice && Number.isFinite(parsedMaxPrice) && parsedMaxPrice > 0 ? parsedMaxPrice : undefined,
        min_size: parsedMinSize && Number.isFinite(parsedMinSize) && parsedMinSize > 0 ? parsedMinSize : undefined,
        max_size: parsedMaxSize && Number.isFinite(parsedMaxSize) && parsedMaxSize > 0 ? parsedMaxSize : undefined,
        transit_station: transitStation !== "ALL" ? transitStation : undefined,
        near_train: nearTrain || undefined,
        pet_friendly: petFriendly || undefined,
        fully_furnished: fullyFurnished || undefined,
        is_foreigner: isForeigner || undefined,
        is_investment: isInvestment || undefined,
        is_hot_deal: isHotDeal || undefined,
        allow_airbnb: allowAirbnb || undefined,
        is_cbd: isCbd || undefined,
        is_new: isNew || undefined,
        allow_short_term: allowShortTerm || undefined,
        sort: sort,
        pageSize: 24,
        status: ["ACTIVE"],
      });

      if (res.success && res.data) {
        setProperties(res.data.properties || []);
        setTotalMatches(res.data.total ?? (res.data.properties?.length || 0));
        if (res.data.counts) {
          setCounts(res.data.counts);
        }
      }
    } catch (err) {
      console.error("Failed to load properties for sharing:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSelectedLang(isEn ? "en" : "th");
    } else {
      setSelectedMap(new Map());
      setBatchProgress(null);
    }
  }, [isOpen, isEn]);

  useEffect(() => {
    if (isOpen) {
      fetchProperties();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOpen, 
    province, 
    propertyType, 
    listingType, 
    sort, 
    minPrice,
    maxPrice,
    minSize,
    maxSize,
    bedrooms,
    bathrooms,
    unitLayout,
    leaseTerm,
    ageDays,
    transitStation,
    nearTrain,
    petFriendly,
    fullyFurnished,
    isForeigner,
    isInvestment,
    isHotDeal,
    allowAirbnb,
    isCbd,
    isNew,
    allowShortTerm,
  ]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchProperties();
  };

  const buildCardPayload = (property: any) => ({
    id: property.id,
    code: property.id.slice(0, 8).toUpperCase(),
    title: property.title,
    title_en: property.title_en,
    title_cn: property.title_cn,
    title_ru: property.title_ru,
    project_name: property.project_name,
    project_name_en: property.project_name_en,
    project_name_cn: property.project_name_cn,
    project_name_ru: property.project_name_ru,
    listing_type: property.listing_type,
    property_type: property.property_type,
    price: property.price,
    rental_price: property.rental_price,
    bedrooms: property.bedrooms,
    bathrooms: property.bathrooms,
    size_sqm: property.size_sqm,
    land_size_sqwah: property.land_size_sqwah,
    popular_area: property.popular_area,
    popular_area_en: property.popular_area_en,
    district: property.district,
    district_en: property.district_en,
    province: property.province,
    province_en: property.province_en,
    images: property.images || (property.cover_image_url ? [property.cover_image_url] : []),
    imageUrl: property.cover_image_url,
    publicUrl: `/properties/${property.id}`,
  });

  const celebrateSuccess = (items: any[]) => {
    setSuccessSummary({ count: items.length, items });
    setShowSuccessModal(true);
    try {
      confetti({
        particleCount: items.length > 1 ? 75 : 50,
        spread: 65,
        origin: { y: 0.6 },
        colors: ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b"],
      });
    } catch {
      // ignore if canvas not supported
    }
    onSuccess?.();
    setTimeout(() => {
      setShowSuccessModal(false);
      setSuccessSummary(null);
      setSelectedMap(new Map());
      onClose();
    }, 1400);
  };

  const handleShare = async (property: any) => {
    setSendingId(property.id);
    try {
      const res = await sendPropertyCardAction(
        leadId,
        buildCardPayload(property),
        selectedLang,
      );
      if (res.success) {
        toast.success(
          isEn
            ? "Flex Message shared to chat successfully! ✨"
            : "แชร์ Flex Message เข้าแชทเรียบร้อยแล้ว! ✨",
        );
        celebrateSuccess([property]);
      } else {
        throw new Error(res.error);
      }
    } catch (err: any) {
      toast.error((isEn ? "Failed to share property: " : "แชร์ทรัพย์ไม่สำเร็จ: ") + err.message);
    } finally {
      setSendingId(null);
    }
  };

  const handleBatchShare = async () => {
    if (selectedProperties.length === 0 || isBatchSending) return;
    setIsBatchSending(true);
    setBatchProgress({ sent: 0, total: selectedProperties.length });

    const succeeded: any[] = [];
    const failedNames: string[] = [];

    try {
      for (let i = 0; i < selectedProperties.length; i++) {
        const prop = selectedProperties[i];
        setSendingId(prop.id);
        setBatchProgress({ sent: i + 1, total: selectedProperties.length });
        try {
          const res = await sendPropertyCardAction(
            leadId,
            buildCardPayload(prop),
            selectedLang,
          );
          if (res.success) {
            succeeded.push(prop);
          } else {
            failedNames.push(prop.project_name || prop.title || prop.id.slice(0, 8));
          }
        } catch {
          failedNames.push(prop.project_name || prop.title || prop.id.slice(0, 8));
        }
      }

      if (succeeded.length > 0) {
        toast.success(
          isEn
            ? `Sent ${succeeded.length}/${selectedProperties.length} Flex cards to chat! ✨`
            : `ส่งการ์ด Flex สำเร็จ ${succeeded.length}/${selectedProperties.length} รายการเข้าแชทแล้ว! ✨`,
        );
        if (failedNames.length > 0) {
          toast.error(
            isEn
              ? `Failed to send ${failedNames.length} item(s)`
              : `ส่งไม่สำเร็จ ${failedNames.length} รายการ`,
          );
        }
        celebrateSuccess(succeeded);
      } else {
        toast.error(isEn ? "Failed to send selected properties" : "ไม่สามารถส่งการ์ดทรัพย์ที่เลือกได้");
      }
    } finally {
      setSendingId(null);
      setIsBatchSending(false);
      setBatchProgress(null);
    }
  };

  const clearAllFilters = () => {
    setQuery("");
    setProvince("ALL");
    setPropertyType("ALL");
    setListingType("ALL");
    setSort("NEWEST");
    setMinPrice("");
    setMaxPrice("");
    setMinSize("");
    setMaxSize("");
    setBedrooms("ALL");
    setBathrooms("ALL");
    setUnitLayout("ALL");
    setLeaseTerm("ALL");
    setAgeDays("ALL");
    setTransitStation("ALL");
    setNearTrain(false);
    setPetFriendly(false);
    setFullyFurnished(false);
    setIsForeigner(false);
    setIsInvestment(false);
    setIsHotDeal(false);
    setAllowAirbnb(false);
    setIsCbd(false);
    setIsNew(false);
    setAllowShortTerm(false);
  };

  const hasActiveFilters = 
    query || 
    province !== "ALL" || 
    propertyType !== "ALL" || 
    listingType !== "ALL" || 
    Boolean(minPrice) ||
    Boolean(maxPrice) ||
    Boolean(minSize) ||
    Boolean(maxSize) ||
    bedrooms !== "ALL" || 
    bathrooms !== "ALL" ||
    unitLayout !== "ALL" ||
    leaseTerm !== "ALL" ||
    ageDays !== "ALL" ||
    transitStation !== "ALL" ||
    nearTrain ||
    petFriendly ||
    fullyFurnished ||
    isForeigner ||
    isInvestment ||
    isHotDeal ||
    allowAirbnb ||
    isCbd ||
    isNew ||
    allowShortTerm;

  // Counts helpers
  const saleCount = counts?.listing_type?.SALE || 0;
  const rentCount = counts?.listing_type?.RENT || 0;
  const saleRentCount = counts?.listing_type?.SALE_AND_RENT || 0;
  const totalCount = counts?.total || properties.length;

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      title={
        <div className="flex items-center justify-between w-full pr-6">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-lg shadow-blue-200">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isEn ? "Share Property to Chat" : "เลือกและแชร์ทรัพย์สินในแชท"}
              </h2>
              <p className="text-xs text-slate-400">
                {isEn ? "Filter active listings and send rich Flex Message cards to the customer" : "ค้นหาและกรองทรัพย์ พร้อมส่งการ์ด Flex Message ให้ลูกค้าได้หลายภาษา"}
              </p>
            </div>
          </div>

          {/* Target Send Language Selector in Header */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 px-1.5 hidden sm:inline">
              🌐 {isEn ? "Lang:" : "ภาษา:"}
            </span>
            <button
              type="button"
              onClick={() => setSelectedLang("th")}
              className={cn(
                "px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5",
                selectedLang === "th"
                  ? "bg-white text-blue-600 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <span className="fi fi-th h-3 w-4 rounded-xs shadow-2xs shrink-0" />
              <span>{isEn ? "TH" : "ไทย"}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang("en")}
              className={cn(
                "px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5",
                selectedLang === "en"
                  ? "bg-white text-blue-600 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <span className="fi fi-gb h-3 w-4 rounded-xs shadow-2xs shrink-0" />
              <span>EN</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang("cn")}
              className={cn(
                "px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5",
                selectedLang === "cn"
                  ? "bg-white text-blue-600 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <span className="fi fi-cn h-3 w-4 rounded-xs shadow-2xs shrink-0" />
              <span>中文</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang("ru")}
              className={cn(
                "px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5",
                selectedLang === "ru"
                  ? "bg-white text-blue-600 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <span className="fi fi-ru h-3 w-4 rounded-xs shadow-2xs shrink-0" />
              <span>RU</span>
            </button>
          </div>
        </div>
      }
      className="max-w-6xl xl:max-w-[92vw] 2xl:max-w-[1440px]"
    >
      <div className="p-4 space-y-4 relative min-h-[300px]">
        {/* Animated Success Modal Overlay */}
        <AnimatePresence>
          {showSuccessModal && (
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 rounded-2xl"
            >
              <m.div
                initial={{ scale: 0.8, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.85, opacity: 0, y: -20 }}
                transition={{ type: "spring", damping: 18, stiffness: 280 }}
                className="bg-white rounded-3xl p-6 sm:p-8 max-w-sm w-full text-center shadow-2xl border border-slate-100 flex flex-col items-center gap-3 relative overflow-hidden"
              >
                {/* Background ambient glow */}
                <div className="absolute -top-12 -right-12 w-32 h-32 bg-emerald-400/20 rounded-full blur-2xl pointer-events-none" />
                <div className="absolute -bottom-12 -left-12 w-32 h-32 bg-blue-400/20 rounded-full blur-2xl pointer-events-none" />

                {/* Animated Icon */}
                <m.div
                  initial={{ scale: 0, rotate: -45 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", damping: 12, stiffness: 200, delay: 0.05 }}
                  className="w-16 h-16 rounded-2xl bg-linear-to-tr from-emerald-500 to-teal-400 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30"
                >
                  <CheckCircle2 className="w-9 h-9 stroke-[2.5]" />
                </m.div>

                <div>
                  <m.h3
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.15 }}
                    className="text-base font-extrabold text-slate-900"
                  >
                    {isEn ? "Flex Message Sent! ✨" : "แชร์การ์ด Flex สำเร็จ! ✨"}
                  </m.h3>
                  <m.p
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    className="text-xs text-slate-500 mt-1"
                  >
                    {successSummary && successSummary.count > 1
                      ? (isEn
                          ? `Sent ${successSummary.count} property cards to the chat successfully.`
                          : `ส่งการ์ดข้อมูลทรัพย์สินทั้งหมด ${successSummary.count} รายการเข้าห้องแชทเรียบร้อยแล้ว`)
                      : (isEn
                          ? "The property card was shared to the chat successfully."
                          : "ส่งการ์ดข้อมูลทรัพย์สินเข้าห้องแชทเรียบร้อยแล้ว")}
                  </m.p>
                </div>

                {successSummary && successSummary.items.length > 0 && (
                  <m.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.25 }}
                    className="w-full mt-2 space-y-1.5 max-h-36 overflow-y-auto"
                  >
                    {successSummary.items.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="p-2 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-3 text-left"
                      >
                        <div className="w-9 h-9 rounded-xl bg-slate-200 overflow-hidden shrink-0">
                          {item.cover_image_url || item.images?.[0] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.cover_image_url || item.images?.[0]}
                              alt="Cover"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Building2 className="w-4 h-4 text-slate-400 m-auto mt-2.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {item.project_name_en || item.project_name || item.title}
                          </p>
                          <p className="text-[10px] text-emerald-600 font-extrabold">
                            {item.rental_price
                              ? `฿${Number(item.rental_price).toLocaleString()} /mo`
                              : item.price
                                ? `฿${Number(item.price).toLocaleString()}`
                                : "-"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </m.div>
                )}
              </m.div>
            </m.div>
          )}
        </AnimatePresence>
        {/* =========================================================================
            PUBLIC-GRADE 2-ROW FILTER BAR (EXACT PUBLIC LAYOUT + LIVE COUNTS)
           ========================================================================= */}
        <div className="p-3 rounded-2xl bg-white border border-slate-200/90 shadow-xs space-y-2.5">
          {/* ROW 1: Search Input + Province + Property Type + Deal Type Switcher + Freshness/Age + Sort */}
          <div className="flex flex-wrap items-center gap-2 relative z-30">
            {/* Public Smart Autocomplete Search (MagicAiSearch — CDN cached, searches on Enter / Search click / Suggestion click) */}
            <MagicAiSearch
              keyword={query}
              setKeyword={(val) => {
                setQuery(val);
                fetchProperties(val);
              }}
              isLoading={loading}
              className="flex-1 min-w-[240px] 2xl:flex-none 2xl:w-sm"
            />

            {/* Province Dropdown */}
            <FilterDropdown
              value={province}
              onChange={setProvince}
              placeholder={isEn ? "All Provinces" : "ทุกจังหวัด"}
              allLabel={isEn ? "All Provinces" : "ทุกจังหวัด"}
              allCount={counts?.total}
              className="w-[125px] shrink-0"
              buttonHeight="h-9"
              options={[
                { id: "กรุงเทพมหานคร", label: isEn ? "Bangkok" : "กรุงเทพฯ", count: counts?.provinces?.["กรุงเทพมหานคร"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "ภูเก็ต", label: isEn ? "Phuket" : "ภูเก็ต", count: counts?.provinces?.["ภูเก็ต"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "ชลบุรี", label: isEn ? "Chonburi / Pattaya" : "ชลบุรี / พัทยา", count: counts?.provinces?.["ชลบุรี"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "เชียงใหม่", label: isEn ? "Chiang Mai" : "เชียงใหม่", count: counts?.provinces?.["เชียงใหม่"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "นนทบุรี", label: isEn ? "Nonthaburi" : "นนทบุรี", count: counts?.provinces?.["นนทบุรี"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "สมุทรปราการ", label: isEn ? "Samut Prakan" : "สมุทรปราการ", count: counts?.provinces?.["สมุทรปราการ"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "ปทุมธานี", label: isEn ? "Pathum Thani" : "ปทุมธานี", count: counts?.provinces?.["ปทุมธานี"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
              ].filter((p) => p.count > 0 || p.id === province)}
            />

            {/* Property Types Dropdown */}
            <FilterDropdown
              value={propertyType}
              onChange={setPropertyType}
              placeholder={isEn ? "Property Type" : "ทุกประเภททรัพย์"}
              allLabel={isEn ? "All Types" : "ทุกประเภททรัพย์"}
              allCount={counts?.total}
              className="w-[140px] shrink-0"
              buttonHeight="h-9"
              options={[
                { id: "CONDO", label: isEn ? "Condo" : "คอนโดมิเนียม", count: counts?.property_type?.["CONDO"] || 0, badgeClass: "bg-indigo-50 text-indigo-600 border-indigo-100" },
                { id: "HOUSE", label: isEn ? "Single House" : "บ้านเดี่ยว", count: counts?.property_type?.["HOUSE"] || 0, badgeClass: "bg-emerald-50 text-emerald-600 border-emerald-100" },
                { id: "TOWNHOME", label: isEn ? "Townhome" : "ทาวน์โฮม", count: counts?.property_type?.["TOWNHOME"] || 0, badgeClass: "bg-teal-50 text-teal-600 border-teal-100" },
                { id: "VILLA", label: isEn ? "Villa" : "วิลล่า", count: counts?.property_type?.["VILLA"] || 0, badgeClass: "bg-purple-50 text-purple-600 border-purple-100" },
                { id: "POOL_VILLA", label: isEn ? "Pool Villa" : "พูลวิลล่า", count: counts?.property_type?.["POOL_VILLA"] || 0, badgeClass: "bg-cyan-50 text-cyan-600 border-cyan-100" },
                { id: "LAND", label: isEn ? "Land" : "ที่ดิน", count: counts?.property_type?.["LAND"] || 0, badgeClass: "bg-amber-50 text-amber-700 border-amber-200" },
                { id: "OFFICE_BUILDING", label: isEn ? "Office" : "ออฟฟิศ", count: counts?.property_type?.["OFFICE_BUILDING"] || 0, badgeClass: "bg-blue-50 text-blue-600 border-blue-100" },
                { id: "HOME_OFFICE", label: isEn ? "Home Office" : "โฮมออฟฟิศ", count: counts?.property_type?.["HOME_OFFICE"] || 0, badgeClass: "bg-indigo-50 text-indigo-600 border-indigo-100" },
                { id: "COMMERCIAL_BUILDING", label: isEn ? "Commercial" : "อาคารพาณิชย์", count: counts?.property_type?.["COMMERCIAL_BUILDING"] || 0, badgeClass: "bg-rose-50 text-rose-600 border-rose-100" },
                { id: "WAREHOUSE", label: isEn ? "Warehouse" : "โกดัง", count: counts?.property_type?.["WAREHOUSE"] || 0, badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
              ].filter((pt) => pt.count > 0 || pt.id === propertyType)}
            />

            {/* Deal Type Segmented Switcher (Exact Public Style) */}
            <div className="flex items-center bg-slate-100/90 p-0.5 rounded-xl border border-slate-200 h-9 shrink-0">
              {[
                { id: "ALL", label: isEn ? "All" : "ทั้งหมด", count: counts?.total },
                { id: "SALE", label: isEn ? "Buy" : "ซื้อ", count: saleCount },
                { id: "RENT", label: isEn ? "Rent" : "เช่า", count: rentCount },
                { id: "SALE_AND_RENT", label: isEn ? "Rent/Buy" : "เช่า/ซื้อ", count: saleRentCount },
              ].map((tab) => {
                const active = listingType === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setListingType(tab.id)}
                    className={cn(
                      "px-2.5 h-full rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap",
                      active
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span
                        className={cn(
                          "text-[9.5px] font-extrabold px-1 rounded-full",
                          active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-600",
                        )}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Freshness / Age Dropdown (ไม่เกิน 7, 14, 30, 60, 90, 90+ วัน) */}
            <FilterDropdown
              value={ageDays}
              onChange={setAgeDays}
              placeholder={isEn ? "Freshness" : "ความใหม่"}
              allLabel={isEn ? "Any Freshness" : "ความใหม่ทั้งหมด"}
              allCount={counts?.total}
              className="w-[132px] shrink-0"
              buttonHeight="h-9"
              options={[
                { id: "7", label: isEn ? "≤ 7 days" : "ไม่เกิน 7 วัน", count: counts?.age_days?.["7"] || 0, badgeClass: "bg-emerald-50 text-emerald-700" },
                { id: "14", label: isEn ? "≤ 14 days" : "ไม่เกิน 14 วัน", count: counts?.age_days?.["14"] || 0, badgeClass: "bg-emerald-50 text-emerald-700" },
                { id: "30", label: isEn ? "≤ 30 days" : "ไม่เกิน 30 วัน", count: counts?.age_days?.["30"] || 0, badgeClass: "bg-blue-50 text-blue-700" },
                { id: "60", label: isEn ? "≤ 60 days" : "ไม่เกิน 60 วัน", count: counts?.age_days?.["60"] || 0, badgeClass: "bg-amber-50 text-amber-700" },
                { id: "90", label: isEn ? "≤ 90 days" : "ไม่เกิน 90 วัน", count: counts?.age_days?.["90"] || 0, badgeClass: "bg-orange-50 text-orange-700" },
                { id: "90+", label: isEn ? "Over 90 days" : "มากกว่า 90 วัน", count: counts?.age_days?.["90+"] || 0, badgeClass: "bg-rose-50 text-rose-700" },
              ].filter((o) => o.count > 0 || o.id === ageDays)}
            />

            {/* Sort Dropdown */}
            <FilterDropdown
              value={sort}
              onChange={setSort}
              placeholder={isEn ? "✨ Newest" : "✨ มาใหม่ล่าสุด"}
              className="w-[140px] shrink-0"
              align="right"
              buttonHeight="h-9"
              options={[
                { id: "NEWEST", label: isEn ? "✨ Newest" : "✨ มาใหม่ล่าสุด" },
                { id: "PRICE_ASC", label: isEn ? "💰 Price: Low → High" : "💰 ราคา: ต่ำ → สูง" },
                { id: "PRICE_DESC", label: isEn ? "💎 Price: High → Low" : "💎 ราคา: สูง → ต่ำ" },
                { id: "SIZE_DESC", label: isEn ? "📐 Size: Largest" : "📐 พื้นที่: มาก → น้อย" },
              ]}
            />
          </div>

          {/* ROW 2: Price + Area Size + Bedrooms/Layout + Transit Station + Lease Term + All 10 Public Quick Icons + Reset */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 relative z-20">
            {/* Public Price Range Select (Popover z-200 so it opens ABOVE Dialog!) */}
            <PriceRangeSelect
              minPrice={minPrice}
              maxPrice={maxPrice}
              setMinPrice={setMinPrice}
              setMaxPrice={setMaxPrice}
              listingType={listingType}
              className="h-9 min-w-[125px] rounded-xl text-xs"
            />

            {/* Public Area Size Select (Popover z-200 so it opens ABOVE Dialog!) */}
            <AreaSizeSelect
              minSize={minSize}
              maxSize={maxSize}
              setMinSize={setMinSize}
              setMaxSize={setMaxSize}
              className="h-9 min-w-[120px] rounded-xl text-xs"
            />

            {/* Combined Bedrooms / Unit Layout Dropdown (Exact Public Style) */}
            <FilterDropdown
              value={unitLayout !== "ALL" ? `LAYOUT:${unitLayout}` : bedrooms}
              onChange={(val) => {
                if (val === "ALL") {
                  setBedrooms("ALL");
                  setUnitLayout("ALL");
                } else if (val.startsWith("LAYOUT:")) {
                  setUnitLayout(val.replace("LAYOUT:", ""));
                  setBedrooms("ALL");
                } else {
                  setBedrooms(val);
                  setUnitLayout("ALL");
                }
              }}
              placeholder={isEn ? "Beds / Layout" : "ห้องนอน / รูปแบบ"}
              allLabel={isEn ? "All Beds & Layouts" : "ทุกห้องนอน / รูปแบบ"}
              allCount={counts?.total}
              className="w-[145px] shrink-0"
              buttonHeight="h-9"
              options={[
                { id: "STUDIO", label: "Studio", count: counts?.bedrooms?.["STUDIO"] || 0, badgeClass: "bg-indigo-50 text-indigo-700", group: isEn ? "🛏️ Bedrooms" : "🛏️ จำนวนห้องนอน" },
                { id: "1", label: isEn ? "1 Bedroom" : "1 ห้องนอน", count: counts?.bedrooms?.["1"] || 0, badgeClass: "bg-indigo-50 text-indigo-700", group: isEn ? "🛏️ Bedrooms" : "🛏️ จำนวนห้องนอน" },
                { id: "2", label: isEn ? "2 Bedrooms" : "2 ห้องนอน", count: counts?.bedrooms?.["2"] || 0, badgeClass: "bg-indigo-50 text-indigo-700", group: isEn ? "🛏️ Bedrooms" : "🛏️ จำนวนห้องนอน" },
                { id: "3", label: isEn ? "3 Bedrooms" : "3 ห้องนอน", count: counts?.bedrooms?.["3"] || 0, badgeClass: "bg-indigo-50 text-indigo-700", group: isEn ? "🛏️ Bedrooms" : "🛏️ จำนวนห้องนอน" },
                { id: "4+", label: isEn ? "4+ Bedrooms" : "4+ ห้องนอน", count: counts?.bedrooms?.["4+"] || 0, badgeClass: "bg-indigo-50 text-indigo-700", group: isEn ? "🛏️ Bedrooms" : "🛏️ จำนวนห้องนอน" },
                { id: "LAYOUT:SIMPLEX", label: "Simplex", count: counts?.unit_layouts?.["SIMPLEX"] || 0, badgeClass: "bg-sky-50 text-sky-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
                { id: "LAYOUT:ONE_BED_PLUS", label: "1 Bed Plus", count: counts?.unit_layouts?.["ONE_BED_PLUS"] || 0, badgeClass: "bg-sky-50 text-sky-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
                { id: "LAYOUT:DUPLEX", label: "Duplex", count: counts?.unit_layouts?.["DUPLEX"] || 0, badgeClass: "bg-purple-50 text-purple-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
                { id: "LAYOUT:LOFT", label: "Loft", count: counts?.unit_layouts?.["LOFT"] || 0, badgeClass: "bg-violet-50 text-violet-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
                { id: "LAYOUT:PENTHOUSE", label: "Penthouse", count: counts?.unit_layouts?.["PENTHOUSE"] || 0, badgeClass: "bg-amber-50 text-amber-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
                { id: "LAYOUT:COMBINE", label: "Combine", count: counts?.unit_layouts?.["COMBINE"] || 0, badgeClass: "bg-teal-50 text-teal-700", group: isEn ? "📐 Unit Layout" : "📐 รูปแบบห้อง" },
              ].filter((o) => o.count > 0 || o.id === bedrooms || o.id === `LAYOUT:${unitLayout}`)}
            />

            {/* Dynamic Searchable Transit Stations Selector */}
            <StationSearchSelect
              transitStation={transitStation === "ALL" ? "" : transitStation}
              setTransitStation={(v) => setTransitStation(v || "ALL")}
              availableStations={counts?.availableStations || []}
              t={t}
              language={selectedLang || (isEn ? "en" : "th")}
              getLocaleValue={getLocaleValue}
              align="start"
              className="w-[150px] h-9"
            />

            {/* Lease Term Dropdown (1, 3, 6 months, 1, 2, 3 years) */}
            <FilterDropdown
              value={leaseTerm}
              onChange={setLeaseTerm}
              placeholder={isEn ? "Lease Term" : "สัญญาเช่า"}
              allLabel={isEn ? "Any Lease" : "ทุกสัญญาเช่า"}
              className="w-[125px] shrink-0"
              buttonHeight="h-9"
              options={[
                { id: "1", label: isEn ? "1 Month" : "1 เดือน", count: counts?.lease_terms?.["1"] || 0, badgeClass: "bg-teal-50 text-teal-700" },
                { id: "3", label: isEn ? "3 Months" : "3 เดือน", count: counts?.lease_terms?.["3"] || 0, badgeClass: "bg-teal-50 text-teal-700" },
                { id: "6", label: isEn ? "6 Months" : "6 เดือน", count: counts?.lease_terms?.["6"] || 0, badgeClass: "bg-sky-50 text-sky-700" },
                { id: "12", label: isEn ? "1 Year" : "1 ปี", count: counts?.lease_terms?.["12"] || 0, badgeClass: "bg-blue-50 text-blue-700" },
                { id: "24", label: isEn ? "2 Years" : "2 ปี", count: counts?.lease_terms?.["24"] || 0, badgeClass: "bg-indigo-50 text-indigo-700" },
                { id: "36", label: isEn ? "3 Years" : "3 ปี", count: counts?.lease_terms?.["36"] || 0, badgeClass: "bg-violet-50 text-violet-700" },
              ].filter((o) => o.count > 0 || o.id === leaseTerm)}
            />

            {/* All 10 Public Quick Feature Icon Buttons (with live green count badges; dimmed when 0) */}
            <div className="flex items-center gap-1 shrink-0">
              {[
                { key: "nearTrain", active: nearTrain, toggle: () => setNearTrain(!nearTrain), count: counts?.quick?.nearTrain || 0, icon: Train, activeCls: "bg-blue-600 border-blue-600 text-white", idleCls: "text-blue-600 hover:bg-blue-50", title: isEn ? "Near Transit" : "ใกล้รถไฟฟ้า" },
                { key: "petFriendly", active: petFriendly, toggle: () => setPetFriendly(!petFriendly), count: counts?.quick?.petFriendly || 0, icon: PawPrint, activeCls: "bg-orange-500 border-orange-500 text-white", idleCls: "text-orange-600 hover:bg-orange-50", title: isEn ? "Pet Friendly" : "เลี้ยงสัตว์ได้" },
                { key: "isCbd", active: isCbd, toggle: () => setIsCbd(!isCbd), count: counts?.quick?.isCbd || 0, icon: Compass, activeCls: "bg-teal-600 border-teal-600 text-white", idleCls: "text-teal-600 hover:bg-teal-50", title: isEn ? "Prime CBD" : "ทำเลใจกลางเมือง (Prime CBD)" },
                { key: "fullyFurnished", active: fullyFurnished, toggle: () => setFullyFurnished(!fullyFurnished), count: counts?.quick?.fullyFurnished || 0, icon: Armchair, activeCls: "bg-emerald-600 border-emerald-600 text-white", idleCls: "text-emerald-600 hover:bg-emerald-50", title: isEn ? "Fully Furnished" : "แต่งครบพร้อมอยู่" },
                { key: "isForeigner", active: isForeigner, toggle: () => setIsForeigner(!isForeigner), count: counts?.quick?.isForeigner || 0, icon: Globe, activeCls: "bg-purple-600 border-purple-600 text-white", idleCls: "text-purple-600 hover:bg-purple-50", title: isEn ? "Foreigner Quota" : "โควต้าต่างชาติ" },
                { key: "isInvestment", active: isInvestment, toggle: () => setIsInvestment(!isInvestment), count: counts?.quick?.isInvestment || 0, icon: ShoppingBag, activeCls: "bg-indigo-600 border-indigo-600 text-white", idleCls: "text-indigo-600 hover:bg-indigo-50", title: isEn ? "Company Reg / Investment" : "จดบริษัทได้ / เพื่อการลงทุน" },
                { key: "isHotDeal", active: isHotDeal, toggle: () => setIsHotDeal(!isHotDeal), count: counts?.quick?.isHotDeal || 0, icon: Flame, activeCls: "bg-rose-600 border-rose-600 text-white", idleCls: "text-rose-600 hover:bg-rose-50", title: isEn ? "Hot Deal" : "ราคาพิเศษ / Hot Deal" },
                { key: "isNew", active: isNew, toggle: () => setIsNew(!isNew), count: counts?.quick?.isNew || 0, icon: Sparkles, activeCls: "bg-emerald-500 border-emerald-500 text-white", idleCls: "text-emerald-600 hover:bg-emerald-50", title: isEn ? "New Listing (≤14d)" : "ทรัพย์มาใหม่ (ไม่เกิน 14 วัน)" },
                { key: "allowAirbnb", active: allowAirbnb, toggle: () => setAllowAirbnb(!allowAirbnb), count: counts?.quick?.allowAirbnb || 0, icon: Building, activeCls: "bg-rose-500 border-rose-500 text-white", idleCls: "text-rose-500 hover:bg-rose-50", title: isEn ? "Airbnb Friendly" : "ปล่อยเช่ารายวัน / Airbnb" },
                { key: "allowShortTerm", active: allowShortTerm, toggle: () => setAllowShortTerm(!allowShortTerm), count: counts?.quick?.allowShortTerm || 0, icon: CalendarClock, activeCls: "bg-cyan-600 border-cyan-600 text-white", idleCls: "text-cyan-600 hover:bg-cyan-50", title: isEn ? "Short-term Rent" : "เช่าระยะสั้นได้" },
              ].map((feat) => {
                const IconComp = feat.icon;
                const isZero = feat.count === 0 && !feat.active;
                return (
                  <button
                    key={feat.key}
                    type="button"
                    disabled={isZero}
                    onClick={feat.toggle}
                    className={cn(
                      "p-2 rounded-xl border transition-all relative shadow-2xs",
                      feat.active
                        ? feat.activeCls + " cursor-pointer"
                        : isZero
                          ? "bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed opacity-55"
                          : "bg-white border-slate-200 cursor-pointer " + feat.idleCls,
                    )}
                    title={feat.title}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    {feat.count > 0 && !feat.active && (
                      <span className="absolute -top-1 -right-1 text-[8.5px] font-extrabold bg-emerald-500 text-white px-1 h-3.5 min-w-[14px] rounded-full shadow-xs flex items-center justify-center">
                        {feat.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Reset Filters Button */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-auto text-xs text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-100 hover:bg-rose-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>{isEn ? "Reset Filters" : "ล้างตัวกรอง"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Results Count & Multi-Select Helper */}
        <div className="pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-slate-500 font-medium">
            <div className="flex items-center gap-2">
              <span>
                {isEn
                  ? `Found ${totalMatches} active listings${totalMatches > properties.length ? ` (showing ${properties.length})` : ""}`
                  : `พบทั้งหมด ${totalMatches} รายการที่ตรงกับเงื่อนไข${totalMatches > properties.length ? ` (แสดง ${properties.length})` : ""}`}
              </span>
              <span className="text-[11px] text-blue-600 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full font-semibold">
                {isEn ? "Tip: Click cards to multi-select" : "💡 คลิกที่การ์ดเพื่อเลือกหลายทรัพย์แล้วส่งทีเดียวได้"}
              </span>
            </div>

            {properties.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                >
                  {properties.every((p) => selectedMap.has(p.id))
                    ? (isEn ? "Deselect all visible" : "ยกเลิกเลือกหน้านี้ทั้งหมด")
                    : (isEn ? `Select all (${properties.length})` : `เลือกทั้งหมดในหน้านี้ (${properties.length})`)}
                </button>
              </div>
            )}
          </div>

          <div className={cn("overflow-y-auto pr-1", selectedProperties.length > 0 ? "max-h-[42vh] 2xl:max-h-[50vh]" : "max-h-[50vh] 2xl:max-h-[58vh]")}>
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center text-slate-400 space-y-2">
                <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                <p className="text-xs font-semibold uppercase tracking-wider">{isEn ? "Searching listings..." : "กำลังค้นหาทรัพย์สิน..."}</p>
              </div>
            ) : properties.length === 0 ? (
              <div className="py-20 text-center text-slate-400 space-y-2">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-300">
                  <Building2 className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-600">{isEn ? "No properties match your filters" : "ไม่พบทรัพย์สินที่ตรงกับตัวกรอง"}</p>
                <p className="text-xs">{isEn ? "Try changing deal type, price or keywords" : "ลองเปลี่ยนตัวกรองประเภทดีล หรือคำค้นหาอื่น"}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
                {properties.map((p) => {
                  const cardLang = selectedLang || (isEn ? "en" : "th");
                  const isSaleRent = p.listing_type === "SALE_RENT" || p.listing_type === "SALE_AND_RENT";
                  const isRent = p.listing_type === "RENT";
                  const isSale = p.listing_type === "SALE";

                  const propTypeEmojiMap: Record<string, string> = {
                    HOUSE: "🏡",
                    CONDO: "🏢",
                    TOWNHOME: "🏘️",
                    VILLA: "🏰",
                    POOL_VILLA: "🏊",
                    LAND: "🏞️",
                    OFFICE_BUILDING: "🏬",
                    HOME_OFFICE: "🏢",
                    COMMERCIAL_BUILDING: "🏪",
                    WAREHOUSE: "🏭",
                  };
                  const propEmoji = propTypeEmojiMap[p.property_type] || "🏠";

                  // Bilingual project name: EN prominent on line 1, (TH) secondary on line 2
                  let displayHeadline = "";
                  let displaySubHeadline: string | null = null;
                  const thProject = p.project_name?.trim();
                  const enProject = p.project_name_en?.trim();
                  const thTitle = p.title?.trim();
                  const enTitle = p.title_en?.trim();

                  if (cardLang === "th") {
                    if (enProject) {
                      displayHeadline = enProject;
                      if (thProject && thProject.toLowerCase() !== enProject.toLowerCase()) {
                        displaySubHeadline = `(${thProject})`;
                      }
                    } else if (thProject) {
                      displayHeadline = thProject;
                    } else if (thTitle) {
                      displayHeadline = thTitle;
                      if (enTitle && enTitle.toLowerCase() !== thTitle.toLowerCase()) {
                        displaySubHeadline = `(${enTitle})`;
                      }
                    } else {
                      displayHeadline = enTitle || "-";
                    }
                  } else if (cardLang === "en") {
                    displayHeadline = enProject || enTitle || thProject || thTitle || "-";
                  } else if (cardLang === "cn") {
                    displayHeadline = p.project_name_cn || p.title_cn || enProject || thProject || "-";
                  } else {
                    displayHeadline = p.project_name_ru || p.title_ru || enProject || thProject || "-";
                  }

                  const rawArea = (cardLang === "en" ? (p.popular_area_en || p.popular_area) : p.popular_area) || "";
                  const rawProv = (cardLang === "en" ? (p.province_en || p.province) : p.province) || "";

                  const area = translateLocation(rawArea, cardLang);
                  const prov = translateLocation(rawProv, cardLang);
                  const locationText = [area, prov].filter(Boolean).join(", ");

                  const propTypeMap: Record<string, Record<string, string>> = {
                    HOUSE: { th: "บ้านเดี่ยว", en: "Single House", cn: "独栋别墅", ru: "Дом" },
                    CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Кондо" },
                    TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
                    VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
                    POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "泳池别墅", ru: "Вилла с бассейном" },
                    LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
                    OFFICE_BUILDING: { th: "ออฟฟิศ", en: "Office", cn: "写字楼", ru: "Офис" },
                    HOME_OFFICE: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
                    COMMERCIAL_BUILDING: { th: "อาคารพาณิชย์", en: "Commercial", cn: "商铺", ru: "Коммерческая недвижимость" },
                    WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
                  };
                  const propTypeLabel = propTypeMap[p.property_type]?.[cardLang] || propTypeMap[p.property_type]?.th || p.property_type;

                  const dealTypeBadge = isRent
                    ? (cardLang === "th" ? "เช่า" : cardLang === "cn" ? "出租" : cardLang === "ru" ? "АРЕНДА" : "RENT")
                    : isSale
                      ? (cardLang === "th" ? "ขาย" : cardLang === "cn" ? "出售" : cardLang === "ru" ? "ПРОДАЖА" : "SALE")
                      : (cardLang === "th" ? "ขาย/เช่า" : cardLang === "cn" ? "租售" : cardLang === "ru" ? "ПРОДАЖА/АРЕНДА" : "SALE/RENT");

                  const rentSuffix = cardLang === "th" ? "/ด." : cardLang === "cn" ? "/月" : cardLang === "ru" ? "/мес." : "/mo";
                  const contactPriceText = cardLang === "th" ? "สอบถามราคา" : cardLang === "cn" ? "欢迎垂询价格" : cardLang === "ru" ? "Цена по запросу" : "Contact for price";
                  const shareButtonText = isEn ? "Send Flex Card" : "ส่งการ์ด Flex";

                  const isSelected = selectedMap.has(p.id);
                  const selectedOrder = isSelected
                    ? selectedProperties.findIndex((item) => item.id === p.id) + 1
                    : null;

                  return (
                    <div
                      key={p.id}
                      onClick={() => toggleSelectProperty(p)}
                      className={cn(
                        "p-3.5 rounded-2xl border bg-white transition-all flex flex-col justify-between gap-3 group cursor-pointer relative",
                        isSelected
                          ? "border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/20 shadow-md"
                          : "border-slate-200/80 hover:border-blue-300 hover:shadow-md",
                      )}
                    >
                      {/* Multi-select Checkbox Badge (Top-Right) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectProperty(p);
                        }}
                        aria-label={isSelected ? "Deselect property" : "Select property"}
                        className={cn(
                          "absolute top-3 right-3 z-10 h-6 min-w-6 px-1.5 rounded-lg border flex items-center justify-center gap-1 text-[11px] font-extrabold transition-all cursor-pointer",
                          isSelected
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm"
                            : "bg-white/95 border-slate-300 text-slate-400 hover:border-blue-400 hover:text-blue-600",
                        )}
                      >
                        <Check className={cn("w-3.5 h-3.5", isSelected ? "opacity-100" : "opacity-40")} />
                        {selectedOrder !== null && <span>{selectedOrder}</span>}
                      </button>
                      <div className="flex gap-3.5 min-w-0">
                        {/* Property Image (2x2 preview if available) */}
                        <div className="w-28 h-28 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-100 relative">
                          {p.images && p.images.length >= 4 ? (
                            <div className="grid grid-cols-2 h-full w-full gap-0.5">
                              {p.images.slice(0, 4).map((imgUrl: string, imgIdx: number) => (
                                <div key={imgIdx} className="h-full w-full bg-slate-200 overflow-hidden">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={imgUrl} alt="Thumbnail" className="w-full h-full object-cover" />
                                </div>
                              ))}
                            </div>
                          ) : p.cover_image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.cover_image_url}
                              alt={p.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300">
                              <Building2 className="w-8 h-8" />
                            </div>
                          )}
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white uppercase tracking-wider">
                            {p.id.slice(0, 8).toUpperCase()}
                          </span>
                        </div>

                        {/* Property Info */}
                        <div className="min-w-0 flex-1 flex flex-col justify-between">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span className={cn(
                                "text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-md",
                                isRent ? "bg-blue-100 text-blue-700" :
                                isSale ? "bg-emerald-100 text-emerald-700" :
                                "bg-amber-100 text-amber-700"
                              )}>
                                {dealTypeBadge}
                              </span>
                              {propTypeLabel && (
                                <span className="text-[10px] font-bold text-slate-400 uppercase">
                                  • {propTypeLabel}
                                </span>
                              )}
                            </div>

                            {/* Main Headline: Prominent EN Project Name + Secondary (TH) line below */}
                            <h4 className="font-extrabold text-sm text-blue-900 group-hover:text-blue-600 line-clamp-1 leading-snug transition-colors pr-8">
                              {`${propEmoji} ${displayHeadline}`}
                            </h4>
                            {displaySubHeadline && (
                              <p className="text-[11px] font-medium text-slate-400 line-clamp-1 leading-tight mt-0.5 pr-8">
                                {displaySubHeadline}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1 mt-1">
                            {locationText && (
                              <p className="text-[11px] text-slate-500 font-medium truncate flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{locationText}</span>
                              </p>
                            )}

                            {(p.bedrooms || p.bathrooms || p.size_sqm) && (
                              <p className="text-[10px] text-slate-400 font-semibold flex items-center gap-2">
                                {p.bedrooms && (
                                  <span>
                                    🛏️ {p.bedrooms} {cardLang === "th" ? "ห้องนอน" : cardLang === "cn" ? "卧" : cardLang === "ru" ? "спальн." : "Bed" + (p.bedrooms > 1 ? "s" : "")}
                                  </span>
                                )}
                                {p.bathrooms && (
                                  <span>
                                    🚿 {p.bathrooms} {cardLang === "th" ? "ห้องน้ำ" : cardLang === "cn" ? "卫" : cardLang === "ru" ? "сануз." : "Bath" + (p.bathrooms > 1 ? "s" : "")}
                                  </span>
                                )}
                                {p.size_sqm && (
                                  <span>
                                    📐 {p.size_sqm} {cardLang === "th" ? "ตร.ม." : cardLang === "cn" ? "平方米" : cardLang === "ru" ? "кв.м." : "sq.m."}
                                  </span>
                                )}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Card Footer: Price + Send Button */}
                      <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 mt-1">
                        <div>
                          {isSaleRent ? (
                            <div className="flex flex-col text-left">
                              {p.price && <span className="text-xs font-extrabold text-emerald-600">฿{Number(p.price).toLocaleString()}</span>}
                              {p.rental_price && <span className="text-[11px] font-extrabold text-blue-600">฿{Number(p.rental_price).toLocaleString()}{rentSuffix}</span>}
                            </div>
                          ) : isRent && p.rental_price ? (
                            <span className="text-sm font-extrabold text-blue-600">
                              ฿{Number(p.rental_price).toLocaleString()} <span className="text-[10px] font-normal text-slate-400">{rentSuffix}</span>
                            </span>
                          ) : isSale && p.price ? (
                            <span className="text-sm font-extrabold text-emerald-600">
                              ฿{Number(p.price).toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 italic">{contactPriceText}</span>
                          )}
                        </div>

                        <Button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleShare(p);
                          }}
                          disabled={sendingId === p.id || isBatchSending}
                          size="sm"
                          className="h-8.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold gap-1.5 px-4 shadow-xs active:scale-95 cursor-pointer"
                        >
                          {sendingId === p.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {selectedProperties.length > 0
                            ? (isEn ? "Send Now" : "ส่งเลย")
                            : shareButtonText}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Bottom Batch Send Bar */}
        {selectedProperties.length > 0 && (
          <div className="sticky bottom-0 z-30 mt-3 p-3 rounded-2xl bg-slate-900 text-white shadow-xl border border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex -space-x-2 shrink-0">
                {selectedProperties.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className="w-9 h-9 rounded-xl border-2 border-slate-900 bg-slate-700 overflow-hidden shrink-0"
                  >
                    {item.cover_image_url || item.images?.[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.cover_image_url || item.images?.[0]}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Building2 className="w-4 h-4 text-slate-400 m-auto mt-2" />
                    )}
                  </div>
                ))}
                {selectedProperties.length > 4 && (
                  <div className="w-9 h-9 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">
                    +{selectedProperties.length - 4}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white truncate">
                  {isEn
                    ? `${selectedProperties.length} properties selected`
                    : `เลือกไว้แล้ว ${selectedProperties.length} ทรัพย์`}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {isEn
                    ? `Ready to send in ${selectedLang.toUpperCase()} as Flex Cards`
                    : `พร้อมส่งการ์ด Flex ภาษา ${selectedLang.toUpperCase()} ทีเดียวทั้งหมด`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBatchSending}
                onClick={() => setSelectedMap(new Map())}
                className="h-9 px-3 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 text-xs font-bold cursor-pointer"
              >
                {isEn ? "Clear" : "ล้างที่เลือก"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isBatchSending}
                onClick={handleBatchShare}
                className="h-9 px-4 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-xs font-extrabold gap-2 shadow-lg shadow-blue-500/30 cursor-pointer flex-1 sm:flex-initial"
              >
                {isBatchSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      {batchProgress
                        ? (isEn
                            ? `Sending ${batchProgress.sent}/${batchProgress.total}...`
                            : `กำลังส่ง ${batchProgress.sent}/${batchProgress.total}...`)
                        : (isEn ? "Sending..." : "กำลังส่ง...")}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {isEn
                        ? `Send All ${selectedProperties.length} Flex Cards`
                        : `ส่งทั้งหมด ${selectedProperties.length} การ์ด Flex`}
                    </span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </ResponsiveDialog>
  );
}
