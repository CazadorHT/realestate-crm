"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useEffect, useTransition, useRef } from "react";
import { QuickSearch } from "./filters/QuickSearch";
import { QuickSort } from "./filters/QuickSort";
import { QuickStatus } from "./filters/QuickStatus";
import { QuickType } from "./filters/QuickType";
import { AdvancedFilters } from "./filters/AdvancedFilters";
import { TrashButton } from "./filters/TrashButton";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Loader2, Download, Clock, SlidersHorizontal } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FaUser } from "react-icons/fa";
import { exportPropertiesAction } from "@/features/properties/export-action";
import { downloadBase64File, MIME_TYPES } from "@/lib/download-utils";
import { startProcess, finishProcess } from "@/lib/process-monitor";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPropertiesFilterMetadataAction } from "@/features/properties/actions/filter-metadata";
import type { PropertyAgeCounts } from "@/features/properties/queries/table";

type Filters = {
  q: string;
  projectId: string;
  status: string;
  type: string;
  listing: string;
  bedrooms: string;
  bathrooms: string;
  province: string;
  district: string;
  popular_area: string;
  minPrice: string;
  maxPrice: string;
  sort: string;
  sortBy: string;
  sortOrder: string;
  ageDays: string;
  nearTransit: string;
  petFriendly: string;
  fullyFurnished: string;
  allBranches: string;
  needsAiReview: string;
  assignedToMe: string;
};

const DEFAULT_FILTERS: Filters = {
  q: "",
  projectId: "",
  status: "ALL",
  type: "ALL",
  listing: "ALL",
  bedrooms: "",
  bathrooms: "",
  province: "",
  district: "",
  popular_area: "",
  minPrice: "",
  maxPrice: "",
  sort: "",
  sortBy: "created_at",
  sortOrder: "desc",
  ageDays: "",
  nearTransit: "",
  petFriendly: "",
  fullyFurnished: "",
  allBranches: "",
  needsAiReview: "",
  assignedToMe: "",
};

interface PropertyFiltersProps {
  totalCount: number;
  filterMetadata?: any[];
  isMultiTenant?: boolean;
  initialStatusCounts?: Record<string, number>;
  initialTypeCounts?: Record<string, number>;
  initialAgeCounts?: PropertyAgeCounts;
  allBranches?: string;
}

export function PropertyFilters({
  totalCount,
  filterMetadata = [],
  isMultiTenant = false,
  initialStatusCounts,
  initialTypeCounts,
  initialAgeCounts,
  allBranches,
}: PropertyFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const isEn = language === "en";
  const [open, setOpen] = useState(false);
  const [metadata, setMetadata] = useState<any[]>(filterMetadata);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const isInitialMount = useRef(true);
  const prevBranchRef = useRef(allBranches);

  // Sync / reset metadata only when allBranches toggle changes
  useEffect(() => {
    if (prevBranchRef.current !== allBranches) {
      prevBranchRef.current = allBranches;
      setMetadata([]);
    }
  }, [allBranches]);

  const readFiltersFromSearchParams = (): Filters => ({
    q: searchParams.get("q") || "",
    projectId: searchParams.get("projectId") || "",
    status: searchParams.get("status") || "ALL",
    type: searchParams.get("type") || "ALL",
    listing: searchParams.get("listing") || "ALL",
    bedrooms: searchParams.get("bedrooms") || "",
    bathrooms: searchParams.get("bathrooms") || "",
    province: searchParams.get("province") || "",
    district: searchParams.get("district") || "",
    popular_area: searchParams.get("popular_area") || "",
    minPrice: searchParams.get("minPrice") || "",
    maxPrice: searchParams.get("maxPrice") || "",
    sort: searchParams.get("sort") || DEFAULT_FILTERS.sort,
    sortBy: searchParams.get("sortBy") || DEFAULT_FILTERS.sortBy,
    sortOrder: searchParams.get("sortOrder") || DEFAULT_FILTERS.sortOrder,
    ageDays: searchParams.get("ageDays") || DEFAULT_FILTERS.ageDays,
    nearTransit: searchParams.get("nearTransit") || DEFAULT_FILTERS.nearTransit,
    petFriendly: searchParams.get("petFriendly") || DEFAULT_FILTERS.petFriendly,
    fullyFurnished: searchParams.get("fullyFurnished") || DEFAULT_FILTERS.fullyFurnished,
    allBranches: searchParams.get("allBranches") || DEFAULT_FILTERS.allBranches,
    needsAiReview: searchParams.get("needsAiReview") || DEFAULT_FILTERS.needsAiReview,
    assignedToMe: searchParams.get("assignedToMe") || DEFAULT_FILTERS.assignedToMe,
  });

  // ⚡ Lazy load metadata only when user explicitly opens the Advanced Filters modal
  // When user dismisses modal (X / Escape / backdrop) without applying, revert uncommitted draft filters to URL state
  const handleOpenFilterChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setFilters(readFiltersFromSearchParams());
      return;
    }
    if (metadata.length === 0 && !isLoadingMetadata) {
      setIsLoadingMetadata(true);
      getPropertiesFilterMetadataAction(allBranches)
        .then((data) => {
          if (Array.isArray(data)) setMetadata(data);
        })
        .catch((err) => console.error("Failed to load filter metadata:", err))
        .finally(() => setIsLoadingMetadata(false));
    }
  };

  const handleExportAllWithFilters = async () => {
    const processId = startProcess(isEn ? "Exporting to Excel..." : "กำลังส่งออกข้อมูล Excel", { type: "EXPORT" });
    setIsExporting(true);
    try {
      const result = await exportPropertiesAction(undefined, filters);
      if (result.success && result.data && result.filename) {
        const downloaded = downloadBase64File(
          result.data,
          result.filename,
          MIME_TYPES.EXCEL,
        );
        if (downloaded) {
          finishProcess(processId, "SUCCESS", isEn ? `Successfully exported ${result.count} listings` : `Export ทั้งหมด ${result.count} รายการสำเร็จ`);
        } else {
          finishProcess(processId, "ERROR", isEn ? "File download failed" : "ดาวน์โหลดไฟล์ไม่สำเร็จ");
        }
      } else {
        finishProcess(processId, "ERROR", result.message || (isEn ? "Export failed" : "Export ไม่สำเร็จ"));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? "An error occurred during export" : "เกิดข้อผิดพลาดในการ Export");
      finishProcess(processId, "ERROR", msg);
    } finally {
      setIsExporting(false);
    }
  };

  const [filters, setFilters] = useState<Filters>({
    q: searchParams.get("q") || "",
    projectId: searchParams.get("projectId") || "",
    status: searchParams.get("status") || "ALL",
    type: searchParams.get("type") || "ALL",
    listing: searchParams.get("listing") || "ALL",
    bedrooms: searchParams.get("bedrooms") || "",
    bathrooms: searchParams.get("bathrooms") || "",
    province: searchParams.get("province") || "",
    district: searchParams.get("district") || "",
    popular_area: searchParams.get("popular_area") || "",
    minPrice: searchParams.get("minPrice") || "",
    maxPrice: searchParams.get("maxPrice") || "",
    sort: searchParams.get("sort") || "",
    sortBy: searchParams.get("sortBy") || "created_at",
    sortOrder: searchParams.get("sortOrder") || "desc",
    ageDays: searchParams.get("ageDays") || "",
    nearTransit: searchParams.get("nearTransit") || "",
    petFriendly: searchParams.get("petFriendly") || "",
    fullyFurnished: searchParams.get("fullyFurnished") || "",
    allBranches: searchParams.get("allBranches") || "",
    needsAiReview: searchParams.get("needsAiReview") || "",
    assignedToMe: searchParams.get("assignedToMe") || "",
  });

  const applyFilters = useMemo(() => {
    return (overrides?: Partial<Filters>) => {
      // Guard against accidental React SyntheticEvent / MouseEvent passed via onClick={applyFilters}
      const safeOverrides =
        overrides &&
        typeof overrides === "object" &&
        !("nativeEvent" in overrides) &&
        typeof (overrides as any).preventDefault !== "function"
          ? overrides
          : undefined;
      const nextFilters = safeOverrides ? { ...filters, ...safeOverrides } : filters;
      const params = new URLSearchParams();

      (Object.entries(nextFilters) as [keyof Filters, string][]).forEach(
        ([key, value]) => {
          const v = String(value ?? "").trim();
          if (!v) return;
          if (v === "ALL") return;
          params.set(String(key), v);
        },
      );

      const qs = params.toString();
      const url = qs
        ? `/protected/properties?${qs}#table`
        : "/protected/properties#table";
      startTransition(() => {
        router.push(url, { scroll: false });
      });
      setOpen(false);
    };
  }, [filters, router]);

  const clearFilters = () => {
    const keepAllBranches = filters.allBranches === "true" ? "true" : "";
    setFilters({ ...DEFAULT_FILTERS, allBranches: keepAllBranches });
    const targetUrl = keepAllBranches
      ? "/protected/properties?allBranches=true#table"
      : "/protected/properties#table";
    startTransition(() => {
      router.push(targetUrl, { scroll: false });
    });
    setOpen(false);
  };

  const activeFilterCount = useMemo(() => {
    return Object.entries(filters).filter(([k, v]) => {
      const val = String(v ?? "").trim();
      if (!val) return false;

      if (k === "sort") return false;
      if (k === "sortBy" && val === DEFAULT_FILTERS.sortBy) return false;
      if (k === "sortOrder" && val === DEFAULT_FILTERS.sortOrder) return false;
      if (k === "allBranches") return false; // Exclude allBranches as it is separate UI
      if (k === "projectId" && filters.q.trim()) return false; // Avoid double-counting with q
      if (val === "ALL") return false;

      return true;
    }).length;
  }, [filters]);

  const { statusCounts, typeCounts } = useMemo(() => {
    if (metadata && metadata.length > 0) {
      const statusCounts: Record<string, number> = {};
      const typeCounts: Record<string, number> = {};

      metadata.forEach((p: any) => {
        const pType = (p.property_type || p.type) as string;
        if (pType) {
          typeCounts[pType] = (typeCounts[pType] || 0) + 1;
        }

        if (p.status) {
          statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
        }
      });

      return { statusCounts, typeCounts };
    }

    return {
      statusCounts: initialStatusCounts || {},
      typeCounts: initialTypeCounts || {},
    };
  }, [metadata, initialStatusCounts, initialTypeCounts]);

  const resolvedTotalCount =
    metadata && metadata.length > 0
      ? metadata.length
      : totalCount;

  useEffect(() => {
    const table = document.getElementById("table");
    if (table) {
      if (isPending) {
        table.classList.add(
          "opacity-50",
          "pointer-events-none",
          "transition-opacity",
          "duration-300",
        );
      } else {
        table.classList.remove("opacity-50", "pointer-events-none");

        // [AUTO-FOCUS RESULTS] Scroll to table smoothly when search finishes
        // Only trigger if we actually had a search value or filters changed
        const hasQuery = searchParams.get("q");
        if (hasQuery && !isInitialMount.current) {
          table.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    }

    if (isInitialMount.current) {
      isInitialMount.current = false;
    }
  }, [isPending, searchParams]);

  useEffect(() => {
    setFilters((prev) => ({
      ...prev,
      q: searchParams.get("q") || "",
      projectId: searchParams.get("projectId") || "",
      status: searchParams.get("status") || "ALL",
      type: searchParams.get("type") || "ALL",
      listing: searchParams.get("listing") || "ALL",
      bedrooms: searchParams.get("bedrooms") || "",
      bathrooms: searchParams.get("bathrooms") || "",
      province: searchParams.get("province") || "",
      district: searchParams.get("district") || "",
      popular_area: searchParams.get("popular_area") || "",
      minPrice: searchParams.get("minPrice") || "",
      maxPrice: searchParams.get("maxPrice") || "",
      sort: searchParams.get("sort") || DEFAULT_FILTERS.sort,
      sortBy: searchParams.get("sortBy") || DEFAULT_FILTERS.sortBy,
      sortOrder: searchParams.get("sortOrder") || DEFAULT_FILTERS.sortOrder,
      ageDays: searchParams.get("ageDays") || DEFAULT_FILTERS.ageDays,
      nearTransit:
        searchParams.get("nearTransit") || DEFAULT_FILTERS.nearTransit,
      petFriendly:
        searchParams.get("petFriendly") || DEFAULT_FILTERS.petFriendly,
      fullyFurnished:
        searchParams.get("fullyFurnished") || DEFAULT_FILTERS.fullyFurnished,
      allBranches:
        searchParams.get("allBranches") || DEFAULT_FILTERS.allBranches,
      needsAiReview:
        searchParams.get("needsAiReview") || DEFAULT_FILTERS.needsAiReview,
      assignedToMe:
        searchParams.get("assignedToMe") || DEFAULT_FILTERS.assignedToMe,
    }));
  }, [searchParams]);

  return (
    <div className="space-y-3 w-full">
      {/* 🌟 Row 1: Status Tabs (Left) + Export Button (Right) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 w-full">
        <div className="flex items-center gap-1 p-1 bg-slate-100/80 rounded-2xl w-full lg:w-auto max-w-full border border-slate-200/60 shadow-inner overflow-x-auto scrollbar-none">
          {[
            {
              id: "ALL",
              label: isEn ? "🌐 All" : "🌐 ทั้งหมด (All)",
              activeClass: "bg-white text-slate-800 shadow-sm font-bold",
            },
            {
              id: "ACTIVE",
              label: isEn ? "🟢 Active" : "🟢 ใช้งาน (Active)",
              activeClass:
                "bg-emerald-500 text-white shadow-md shadow-emerald-100 font-bold",
            },
            {
              id: "DRAFT",
              label: isEn ? "⚠️ Draft" : "⚠️ แบบร่าง (Draft)",
              activeClass:
                "bg-amber-500 text-white shadow-md shadow-amber-100 font-bold",
            },
            {
              id: "ARCHIVED",
              label: isEn ? "📦 Archived" : "📦 เก็บถาวร (Archived)",
              activeClass:
                "bg-slate-700 text-white shadow-md shadow-slate-200 font-bold",
            },
            {
              id: "SOLD",
              label: isEn ? "🤝 Sold" : "🤝 ปิดการขาย (Sold)",
              activeClass:
                "bg-blue-600 text-white shadow-md shadow-blue-100 font-bold",
            },
          ].map((tab) => {
            const isActive = filters.status === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilters({ ...filters, status: tab.id });
                  const params = new URLSearchParams(searchParams.toString());
                  if (tab.id === "ALL") params.delete("status");
                  else params.set("status", tab.id);
                  params.delete("page");
                  startTransition(() => {
                    router.push(
                      `/protected/properties?${params.toString()}#table`,
                      { scroll: false },
                    );
                  });
                }}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-medium transition-all duration-300 shrink-0 flex items-center gap-2 cursor-pointer",
                  isActive
                    ? tab.activeClass
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/50",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 📥 Export Button (Anchored Right on Desktop) */}
        <Button
          variant="outline"
          size="sm"
          onClick={handleExportAllWithFilters}
          disabled={isExporting}
          className="h-9 px-3.5 text-xs font-bold border-emerald-200 bg-emerald-50/50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 transition-all rounded-xl shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer self-start lg:self-auto"
        >
          {isExporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span className="whitespace-nowrap">
            {isEn ? "Export Filtered (Excel/CSV)" : "Export ตามฟิลเตอร์ (Excel/CSV)"}
          </span>
        </Button>
      </div>

      {/* 🏷️ Row 2: Quick Filter Strip (Listing Type + Age Dropdown + AI Review + My Listings) */}
      <div className="flex flex-wrap items-center gap-2 w-full">
        {/* 🏷️ 1-Click Rent / Sale / Sale & Rent Quick Filter */}
          <div className="inline-flex items-center p-0.5 bg-slate-100/90 rounded-full border border-slate-200/80 h-9">
            {[
              { id: "ALL", label: isEn ? "All" : "ทั้งหมด", activeClass: "bg-white text-slate-800 shadow-xs" },
              { id: "RENT", label: isEn ? "Rent" : "เช่า", activeClass: "bg-emerald-600 text-white shadow-xs" },
              { id: "SALE", label: isEn ? "Sale" : "ขาย", activeClass: "bg-orange-600 text-white shadow-xs" },
              { id: "SALE_AND_RENT", label: isEn ? "Sale & Rent" : "ขายและเช่า", activeClass: "bg-indigo-600 text-white shadow-xs" },
            ].map((opt) => {
              const isActive = filters.listing === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setFilters((prev) => ({ ...prev, listing: opt.id }));
                    const params = new URLSearchParams(searchParams.toString());
                    if (opt.id === "ALL") params.delete("listing");
                    else params.set("listing", opt.id);
                    params.delete("page");
                    startTransition(() => {
                      router.push(
                        `/protected/properties?${params.toString()}#table`,
                        { scroll: false },
                      );
                    });
                  }}
                  className={cn(
                    "px-3 h-full rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap",
                    isActive
                      ? opt.activeClass
                      : "text-slate-500 hover:text-slate-800",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* ⏱️ Compact Listing Age Dropdown (7, 14, 30, 60, 90, 90+ days — responsive on mobile & desktop) */}
          <Select
            value={filters.ageDays || "ALL"}
            onValueChange={(val) => {
              const nextAge = val === "ALL" ? "" : val;
              setFilters((prev) => ({ ...prev, ageDays: nextAge }));
              const params = new URLSearchParams(searchParams.toString());
              if (!nextAge) params.delete("ageDays");
              else params.set("ageDays", nextAge);
              params.delete("page");
              startTransition(() => {
                router.push(
                  `/protected/properties?${params.toString()}#table`,
                  { scroll: false },
                );
              });
            }}
          >
            <SelectTrigger
              className={cn(
                "h-9 w-auto min-w-[132px] sm:min-w-[144px] rounded-full px-3 text-xs font-semibold gap-1.5 cursor-pointer transition-all",
                filters.ageDays
                  ? "bg-sky-50 border-sky-300 text-sky-700 ring-1 ring-sky-200"
                  : "bg-slate-100/90 border-slate-200/80 text-slate-600 hover:bg-slate-100",
              )}
              aria-label={isEn ? "Filter by listing age" : "กรองตามอายุทรัพย์"}
            >
              <Clock className={cn("h-3.5 w-3.5 shrink-0", filters.ageDays ? "text-sky-600" : "text-slate-400")} />
              <SelectValue placeholder={isEn ? "Age: All" : "อายุ: ทั้งหมด"} />
            </SelectTrigger>
            <SelectContent className="bg-white rounded-xl shadow-lg border-slate-200 min-w-[215px]">
              {(
                [
                  { id: "ALL", label: isEn ? "Age: All" : "อายุ: ทั้งหมด" },
                  { id: "7", label: isEn ? "Within 7 days" : "ไม่เกิน 7 วัน" },
                  { id: "14", label: isEn ? "Within 14 days" : "ไม่เกิน 14 วัน" },
                  { id: "30", label: isEn ? "Within 30 days" : "ไม่เกิน 30 วัน" },
                  { id: "60", label: isEn ? "Within 60 days" : "ไม่เกิน 60 วัน" },
                  { id: "90", label: isEn ? "Within 90 days" : "ไม่เกิน 90 วัน" },
                  { id: "90+", label: isEn ? "Over 90 days (90+)" : "มากกว่า 90 วัน (90+)" },
                ] as const
              ).map((opt) => {
                const optCount = initialAgeCounts?.[opt.id];
                const isActive = (filters.ageDays || "ALL") === opt.id;
                const isDisabled = opt.id !== "ALL" && optCount === 0 && !isActive;

                return (
                  <SelectItem
                    key={opt.id}
                    value={opt.id}
                    disabled={isDisabled}
                    className={cn(
                      isDisabled &&
                        "text-slate-400 bg-slate-50/50 cursor-not-allowed opacity-50 select-none",
                    )}
                  >
                    <span className="flex items-center justify-between w-full gap-2">
                      <span>{opt.label}</span>
                      {typeof optCount === "number" && (
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0 ml-1.5",
                            opt.id === "90+" && optCount > 0
                              ? "bg-rose-50 text-rose-700"
                              : isDisabled
                                ? "bg-slate-200/60 text-slate-400"
                                : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {optCount}
                        </span>
                      )}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>

          {/* ✨ Sentinel Quick Filter Chip */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="tour-property-ai-filter"
                variant="outline"
                size="sm"
                onClick={() => {
                  const nextVal =
                    filters.needsAiReview === "true" ? "" : "true";
                  setFilters({ ...filters, needsAiReview: nextVal });
                  const params = new URLSearchParams(searchParams.toString());
                  if (nextVal === "true") params.set("needsAiReview", "true");
                  else params.delete("needsAiReview");
                  params.delete("page");
                  startTransition(() => {
                    router.push(
                      `/protected/properties?${params.toString()}#table`,
                      { scroll: false },
                    );
                  });
                }}
                className={cn(
                  "h-9 rounded-full px-4 border-dashed transition-all duration-300 cursor-pointer",
                  filters.needsAiReview === "true"
                    ? "bg-indigo-50 border-indigo-400 text-indigo-700 shadow-sm ring-1 ring-indigo-200"
                    : "bg-white text-slate-500 hover:border-indigo-300 hover:bg-slate-50 hover:text-indigo-600",
                )}
              >
                <span
                  className={cn(
                    "mr-1.5 flex h-2 w-2 rounded-full transition-colors",
                    filters.needsAiReview === "true"
                      ? "bg-indigo-600 animate-pulse"
                      : "bg-slate-300",
                  )}
                />
                {isEn ? "✨ AI Review Drafts" : "✨ ตรวจร่าง AI"}
              </Button>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              className="bg-slate-900 border-slate-800 text-white font-medium"
            >
              {isEn ? "Show only listings auto-drafted by AI awaiting your review" : "แสดงเฉพาะรายการที่ AI ร่างข้อมูลให้ (รอคุณตรวจสอบ)"}
            </TooltipContent>
          </Tooltip>

          {/* 👤 Own Properties Chip */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="tour-property-my-filter"
                variant="outline"
                size="sm"
                onClick={() => {
                  const nextVal = filters.assignedToMe === "true" ? "" : "true";
                  setFilters({ ...filters, assignedToMe: nextVal });
                  const params = new URLSearchParams(searchParams.toString());
                  if (nextVal === "true") params.set("assignedToMe", "true");
                  else params.delete("assignedToMe");
                  params.delete("page");
                  startTransition(() => {
                    router.push(
                      `/protected/properties?${params.toString()}#table`,
                      { scroll: false },
                    );
                  });
                }}
                className={cn(
                  "h-9 rounded-full px-4 border-dashed transition-all duration-300 cursor-pointer",
                  filters.assignedToMe === "true"
                    ? "bg-blue-50/50 border-blue-400 text-blue-700 shadow-sm ring-1 ring-blue-200"
                    : "bg-white text-slate-500 hover:border-blue-300 hover:bg-slate-50 hover:text-blue-600",
                )}
              >
                <span
                  className={cn(
                    "mr-1.5 flex h-2 w-2 rounded-full transition-colors",
                    filters.assignedToMe === "true"
                      ? "bg-blue-600 animate-pulse"
                      : "bg-slate-300",
                  )}
                />
                <FaUser className="w-3 h-3 mr-1.5" /> {isEn ? "My Listings" : "ทรัพย์ของฉัน"}
              </Button>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              className="bg-slate-900 border-slate-800 text-white font-medium"
            >
              {isEn ? "Show only properties assigned to you" : "แสดงเฉพาะรายการทรัพย์สินที่คุณได้รับมอบหมาย"}
            </TooltipContent>
          </Tooltip>
      </div>

      <div className="relative flex flex-col sm:flex-row items-stretch lg:items-center gap-3 w-full">
        {/* 1. ช่องค้นหา: กว้างเต็มพื้นที่บนมือถือ, ยืดตามพื้นที่เหลือบน Desktop */}
        <div id="tour-property-search" className="w-full lg:flex-1">
          <QuickSearch
            value={filters.q}
            onChange={(q) => setFilters((prev) => ({ ...prev, q, projectId: "" }))}
            onSearch={(qOverride, projectIdOverride) => {
              const overrides: Partial<Filters> = {};
              if (typeof qOverride === "string") overrides.q = qOverride;
              if (typeof projectIdOverride === "string") overrides.projectId = projectIdOverride;
              applyFilters(overrides);
            }}
            isPending={isPending}
          />
        </div>

        {/* [LOADING PROGRESS BAR] */}
        {isPending && (
          <div className="absolute top-full left-0 right-0 h-0.5 overflow-hidden rounded-full bg-indigo-50 z-10 mt-2">
            <div className="h-full w-1/3 animate-loading-bar bg-indigo-500 rounded-full shadow-[0_0_8px_rgba(79,70,229,0.5)]" />
          </div>
        )}

        {/* 2. คอนเทนเนอร์รวมปุ่ม Action และ Filter */}
        {/* บนมือถือใช้ flex-col เพื่อแยกชั้นปุ่มหลักกับชิป, บน Desktop ใช้ flex-row ให้อยู่บรรทัดเดียวกัน */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
          {/* 2.1 กลุ่มปุ่มหลัก (ตัวกรอง & ล้างค่า) - แสดงเฉพาะบน Mobile/Tablet */}
          <div className="flex lg:hidden items-center gap-2 w-full sm:w-auto">
            {/* Trigger button only — single shared AdvancedFilters dialog renders below to prevent double Radix portals */}
            <div className="flex-1 sm:flex-initial">
              <Button
                type="button"
                variant={activeFilterCount > 0 ? "default" : "outline"}
                onClick={() => handleOpenFilterChange(true)}
                className="w-full sm:w-auto hover:bg-blue-500! hover:text-white cursor-pointer font-medium"
              >
                <SlidersHorizontal className="h-4 w-4 mr-2" />
                {isEn ? "Filters" : "ตัวกรอง"}
                {activeFilterCount > 0 && (
                  <span className="ml-2 px-1.5 py-0.5 bg-primary-foreground text-primary rounded-full text-[10px] font-bold leading-none min-w-[18px] h-[18px] flex items-center justify-center">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </div>
            <div className="shrink-0">
              <TrashButton />
            </div>
          </div>
        </div>

        {/* 3. กลุ่มตัวกรองบน Desktop - แสดงต่อท้ายช่องค้นหา */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          <QuickSort
            value={`${filters.sortBy}-${filters.sortOrder}`}
            onValueChange={(value) => {
              const [sortBy, sortOrder] = value.split("-");
              setFilters({ ...filters, sort: "", sortBy, sortOrder });

              const params = new URLSearchParams(searchParams.toString());
              params.delete("sort");
              params.set("sortBy", sortBy);
              params.set("sortOrder", sortOrder);
              params.delete("page");
              startTransition(() => {
                router.push(
                  `/protected/properties?${params.toString()}#table`,
                  {
                    scroll: false,
                  },
                );
              });
            }}
          />

          <QuickStatus
            value={filters.status}
            counts={statusCounts}
            totalCount={resolvedTotalCount}
            onValueChange={(status) => {
              setFilters({ ...filters, status });
              const params = new URLSearchParams(searchParams.toString());
              if (status === "ALL") params.delete("status");
              else params.set("status", status);
              params.delete("page");
              startTransition(() => {
                router.push(
                  `/protected/properties?${params.toString()}#table`,
                  {
                    scroll: false,
                  },
                );
              });
            }}
          />

          <QuickType
            value={filters.type}
            counts={typeCounts}
            totalCount={resolvedTotalCount}
            onValueChange={(type) => {
              setFilters({ ...filters, type });
              const params = new URLSearchParams(searchParams.toString());
              if (type === "ALL") params.delete("type");
              else params.set("type", type);
              params.delete("page");
              startTransition(() => {
                router.push(
                  `/protected/properties?${params.toString()}#table`,
                  {
                    scroll: false,
                  },
                );
              });
            }}
          />

          <Button
            id="tour-property-advanced-filters"
            type="button"
            variant={activeFilterCount > 0 ? "default" : "outline"}
            onClick={() => handleOpenFilterChange(true)}
            className="hover:bg-blue-500! hover:text-white cursor-pointer font-medium"
          >
            <SlidersHorizontal className="h-4 w-4 mr-2" />
            {isEn ? "Filters" : "ตัวกรอง"}
            {activeFilterCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 bg-primary-foreground text-primary rounded-full text-[10px] font-bold leading-none min-w-[18px] h-[18px] flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </Button>
          {isMultiTenant && (
            <div
              id="tour-property-all-branches"
              className={cn(
                "flex items-center gap-2 px-3 h-9 py-1.5 bg-blue-50/50 border border-blue-200 rounded-lg transition-all duration-200 shadow-xs select-none",
                isPending
                  ? "opacity-70 pointer-events-none"
                  : "hover:bg-blue-50 cursor-pointer",
              )}
            >
              {isPending && (
                <Loader2 className="h-3.5 w-3.5 text-blue-700 animate-spin" />
              )}
              <Switch
                id="all-branches-switch"
                checked={filters.allBranches === "true"}
                disabled={isPending}
                onCheckedChange={(checked) => {
                  const nextVal = checked ? "true" : "";
                  setFilters({ ...filters, allBranches: nextVal });

                  const params = new URLSearchParams(searchParams.toString());
                  if (nextVal === "true") params.set("allBranches", "true");
                  else params.delete("allBranches");
                  params.delete("page");

                  startTransition(() => {
                    router.push(
                      `/protected/properties?${params.toString()}#table`,
                      {
                        scroll: false,
                      },
                    );
                  });
                }}
              />
              <Label
                htmlFor="all-branches-switch"
                className="text-xs font-semibold text-blue-700 cursor-pointer"
              >
                {isEn ? "Search All Branches" : "ค้นหาทุกสาขา"}
              </Label>
            </div>
          )}
          <TrashButton />
        </div>
      </div>

      {/* Single shared AdvancedFilters dialog instance (prevents duplicate Radix portals) */}
      <AdvancedFilters
        open={open}
        setOpen={handleOpenFilterChange}
        filters={filters}
        setFilters={setFilters}
        applyFilters={() => applyFilters()}
        clearFilters={clearFilters}
        activeFilterCount={activeFilterCount}
        totalCount={resolvedTotalCount}
        filterMetadata={metadata}
        isLoadingMetadata={isLoadingMetadata}
      />
    </div>
  );
}
