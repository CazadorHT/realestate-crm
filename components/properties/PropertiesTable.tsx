"use client";

import React, { useMemo, useState, useEffect, useTransition } from "react";
import Image from "next/image";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  Eye,
  Edit3,
  MapPin,
  Facebook,
  Instagram,
  MessageCircle,
  Music2,
  Copy,
  Clock,
  Users,
  ImageIcon,
  AlertTriangle,
  Building2,
  Loader2,
  CheckCircle2,
  Sparkles,
  TrendingDown,
  Timer,
  BedDouble,
  Bath,
  Maximize2,
  Filter,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { format } from "date-fns";
import { PropertyStatusBadge } from "./PropertyStatusBadge";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
} from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { PropertyTypeBadge } from "./PropertyTypeBadge";
import { PropertyRowActions } from "./PropertyRowActions";
import { formatDistanceToNowThai } from "@/lib/utils";
import { getProvinceName, getDistrictName } from "@/lib/utils/provinces";
import Link from "next/link";
import { PropertyPrice } from "./PropertyPrice";
import { PropertiesEmptyState } from "./PropertiesEmptyState";
import { PropertyStatusSelect } from "./PropertyStatusDropdown";
import { SocialStatusBadges } from "./SocialStatusBadges";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { useTableSelection } from "@/hooks/useTableSelection";
import { BulkActionToolbar } from "@/components/ui/bulk-action-toolbar";
import { PaginationControls } from "@/components/ui/pagination-controls";
import {
  bulkDeletePropertiesAction,
  bulkMovePropertiesToTenantAction,
  bulkApproveAiReviewAction,
  getAllPropertyIdsAction,
  bulkUpdateStatusAction,
} from "@/features/properties/bulk-actions";
import { exportPropertiesAction } from "@/features/properties/export-action";
import { toast } from "sonner";
import { startProcess, finishProcess } from "@/lib/process-monitor";
import { Button } from "@/components/ui/button";
import { DuplicatePropertyButton } from "./DuplicatePropertyButton";
import { BulkPropertyStatusDropdown } from "./BulkPropertyStatusDropdown";
import { BulkSocialShareDropdown } from "./BulkSocialShareDropdown";
import type {
  PropertyStatus,
  PropertyType,
  ListingType,
  PropertyTableData,
} from "@/features/properties/types";
import { cn } from "@/lib/utils";
import {
  parseSortParams,
  serializeSortParams,
  toggleMultiSortCriterion,
  type SortCriterion,
} from "@/features/properties/table-sort";
import { FaLine, FaTiktok, FaFacebook } from "react-icons/fa";
import { RiInstagramFill } from "react-icons/ri";
import { downloadBase64File, MIME_TYPES } from "@/lib/download-utils";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { parseBilingualProjectName } from "@/lib/utils/project-name-utils";
import { getThumbnailUrl } from "@/features/properties/image-utils";

interface PropertiesTableProps {
  data: PropertyTableData[];
  isAdmin?: boolean;
  isAdminOrManager?: boolean;
  isMultiTenant?: boolean;
  currentTenantId?: string | null;
  currentTenantName?: string | null;
  showBranch?: boolean;
  totalCount: number;
  filters?: any;
  currentUserEmail?: string;
  currentUserId?: string;
}

/** 🏷️ Listing Age Warning — Badge for stale ACTIVE listings */
function getListingAgeBadge(status: string, createdAt: string) {
  if (status !== "ACTIVE") return null;
  const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24));
  if (days >= 90) return { label: `${days}d`, color: "bg-red-100 text-red-700 border-red-200", dot: "bg-red-500" };
  if (days >= 60) return { label: `${days}d`, color: "bg-orange-100 text-orange-700 border-orange-200", dot: "bg-orange-500" };
  if (days >= 30) return { label: `${days}d`, color: "bg-amber-100 text-amber-700 border-amber-200", dot: "bg-amber-500" };
  return null;
}

/** 📊 Price Change Indicator — Discount percentage */
function getPriceChangeInfo(price: number | null, originalPrice: number | null) {
  if (!price || !originalPrice || originalPrice <= price) return null;
  const pct = Math.round(((originalPrice - price) / originalPrice) * 100);
  return { pct, diff: originalPrice - price };
}

/** 🖼️ Optimized Desktop Table Thumbnail — Uses 600px thumb with original fallback */
export function TableThumbnailImage({
  src,
  alt,
  className = "object-cover transition-transform duration-300 group-hover/image:scale-110",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [currentSrc, setCurrentSrc] = useState(() => getThumbnailUrl(src));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setCurrentSrc(getThumbnailUrl(src));
    setFailed(false);
  }, [src]);

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100">
        <ImageIcon className="h-5 w-5 text-slate-300" />
      </div>
    );
  }

  return (
    <Image
      src={currentSrc}
      alt={alt}
      fill
      sizes="80px"
      onError={() => {
        if (currentSrc !== src) {
          // Fallback from missing thumbnail to original image
          setCurrentSrc(src);
        } else {
          // If original also fails (broken image URL)
          setFailed(true);
        }
      }}
      className={className}
    />
  );
}

/** 📱 Optimized Mobile Card Thumbnail — Uses 600px thumb with lazy decode and original fallback */
export function MobileThumbnailImage({
  src,
  alt,
  className = "h-full w-full object-cover transition-transform duration-700 group-hover:scale-110",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [currentSrc, setCurrentSrc] = useState(() => getThumbnailUrl(src));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setCurrentSrc(getThumbnailUrl(src));
    setFailed(false);
  }, [src]);

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100">
        <ImageIcon className="h-10 w-10 text-slate-300" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={currentSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (currentSrc !== src) {
          // Fallback from missing thumbnail to original image
          setCurrentSrc(src);
        } else {
          // If original also fails (broken image URL)
          setFailed(true);
        }
      }}
      className={className}
    />
  );
}

const SORT_FIELD_LABELS: Record<
  string,
  { th: string; en: string; ascTh: string; descTh: string; ascEn: string; descEn: string }
> = {
  created_at: {
    th: "ทรัพย์ (วันสร้าง)",
    en: "Created",
    ascTh: "เก่า → ใหม่",
    descTh: "ใหม่ → เก่า",
    ascEn: "Oldest",
    descEn: "Newest",
  },
  property_type: {
    th: "ชนิดทรัพย์",
    en: "Type",
    ascTh: "ก → ฮ",
    descTh: "ฮ → ก",
    ascEn: "A → Z",
    descEn: "Z → A",
  },
  price: {
    th: "ราคา",
    en: "Price",
    ascTh: "น้อย → มาก",
    descTh: "มาก → น้อย",
    ascEn: "Low → High",
    descEn: "High → Low",
  },
  rental_price: {
    th: "ราคาเช่า",
    en: "Rent",
    ascTh: "น้อย → มาก",
    descTh: "มาก → น้อย",
    ascEn: "Low → High",
    descEn: "High → Low",
  },
  updated_at: {
    th: "Update",
    en: "Updated",
    ascTh: "เก่าสุด → ใหม่สุด",
    descTh: "ใหม่สุด → เก่าสุด",
    ascEn: "Oldest first",
    descEn: "Newest first",
  },
  status: {
    th: "สถานะ",
    en: "Status",
    ascTh: "ก → ฮ",
    descTh: "ฮ → ก",
    ascEn: "A → Z",
    descEn: "Z → A",
  },
};

function applySortCriteriaToUrl(
  router: ReturnType<typeof useRouter>,
  searchParams: ReturnType<typeof useSearchParams>,
  nextCriteria: SortCriterion[],
) {
  const params = new URLSearchParams(searchParams.toString());
  if (nextCriteria.length === 0) {
    params.delete("sort");
    params.delete("sortBy");
    params.delete("sortOrder");
  } else {
    params.set("sort", serializeSortParams(nextCriteria));
    params.set("sortBy", nextCriteria[0].field);
    params.set("sortOrder", nextCriteria[0].dir);
  }
  params.delete("page");
  router.push(`/protected/properties?${params.toString()}#table`, {
    scroll: false,
  });
}

function SortableHead({
  label,
  sortKey,
  className,
}: {
  label: string;
  sortKey: string;
  className?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const isEn = language === "en";

  const isImplicitDefault = !searchParams.get("sort") && !searchParams.get("sortBy");
  const criteria = parseSortParams({
    sort: searchParams.get("sort"),
    sortBy: searchParams.get("sortBy"),
    sortOrder: searchParams.get("sortOrder"),
  });

  const activeIdx = criteria.findIndex((c) => c.field === sortKey);
  const isActive = activeIdx !== -1;
  const activeDir = isActive ? criteria[activeIdx].dir : null;
  const showPriority = !isImplicitDefault && isActive && criteria.length > 1;

  const icon = !isActive ? (
    <ArrowUpDown className="h-3.5 w-3.5 opacity-55" />
  ) : activeDir === "asc" ? (
    <ArrowUp className="h-3.5 w-3.5 text-blue-600" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
  );

  const onClick = () => {
    const nextCriteria = toggleMultiSortCriterion(
      criteria,
      sortKey,
      isImplicitDefault,
    );
    applySortCriteriaToUrl(router, searchParams, nextCriteria);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 text-left font-semibold transition-colors cursor-pointer select-none",
        isActive && !isImplicitDefault
          ? "text-blue-700 hover:text-blue-800"
          : "hover:text-foreground",
        className,
      )}
      aria-label={isEn ? `Sort by ${label}` : `เรียงตาม ${label}`}
      title={
        isEn
          ? `Click to add, flip, or remove "${label}" sort (supports multi-column sort)`
          : `คลิกเพื่อเพิ่ม / สลับทิศทาง / ยกเลิกการเรียง "${label}" (เลือกซ้อนได้หลายคอลัมน์)`
      }
    >
      <span>{label}</span>
      {icon}
      {showPriority && (
        <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold leading-none">
          {activeIdx + 1}
        </span>
      )}
    </button>
  );
}

function ActiveMultiSortBar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const isEn = language === "en";

  const hasExplicitSort = Boolean(searchParams.get("sort"));
  if (!hasExplicitSort) return null;

  const criteria = parseSortParams({
    sort: searchParams.get("sort"),
    sortBy: searchParams.get("sortBy"),
    sortOrder: searchParams.get("sortOrder"),
  });
  if (criteria.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-blue-50/70 border-b border-blue-100 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-blue-800 mr-1">
          {isEn ? "Multi-sort:" : "กำลังเรียงลำดับ:"}
        </span>
        {criteria.map((c, idx) => {
          const meta = SORT_FIELD_LABELS[c.field];
          const fieldLabel = meta ? (isEn ? meta.en : meta.th) : c.field;
          const dirLabel = meta
            ? c.dir === "asc"
              ? isEn
                ? meta.ascEn
                : meta.ascTh
              : isEn
                ? meta.descEn
                : meta.descTh
            : c.dir.toUpperCase();

          const moveCriterion = (fromIdx: number, toIdx: number) => {
            if (toIdx < 0 || toIdx >= criteria.length) return;
            const next = [...criteria];
            const [moved] = next.splice(fromIdx, 1);
            next.splice(toIdx, 0, moved);
            applySortCriteriaToUrl(router, searchParams, next);
          };

          return (
            <span
              key={c.field}
              className="inline-flex items-center gap-0.5 bg-white border border-blue-200 text-blue-900 rounded-full pl-1.5 pr-1 py-0.5 shadow-2xs"
            >
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold shrink-0">
                {idx + 1}
              </span>
              {criteria.length > 1 && (
                <span className="inline-flex items-center ml-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveCriterion(idx, idx - 1)}
                    className="p-0.5 rounded hover:bg-blue-100 text-blue-600 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                    title={isEn ? "Move higher priority" : "เลื่อนลำดับขึ้น"}
                    aria-label={isEn ? `Move ${fieldLabel} left` : `เลื่อน ${fieldLabel} ไปข้างหน้า`}
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === criteria.length - 1}
                    onClick={() => moveCriterion(idx, idx + 1)}
                    className="p-0.5 rounded hover:bg-blue-100 text-blue-600 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                    title={isEn ? "Move lower priority" : "เลื่อนลำดับลง"}
                    aria-label={isEn ? `Move ${fieldLabel} right` : `เลื่อน ${fieldLabel} ไปข้างหลัง`}
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = criteria.map((item, i) =>
                    i === idx
                      ? { ...item, dir: (item.dir === "asc" ? "desc" : "asc") as "asc" | "desc" }
                      : item,
                  );
                  applySortCriteriaToUrl(router, searchParams, next);
                }}
                className="inline-flex items-center gap-1 font-medium hover:text-blue-700 cursor-pointer px-1"
                title={isEn ? "Click to flip direction" : "คลิกเพื่อสลับทิศทาง"}
              >
                <span>{fieldLabel}</span>
                <span className="text-[11px] text-blue-600">({dirLabel})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = criteria.filter((_, i) => i !== idx);
                  applySortCriteriaToUrl(router, searchParams, next);
                }}
                className="p-0.5 rounded-full hover:bg-blue-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label={isEn ? `Remove ${fieldLabel} sort` : `ลบการเรียง ${fieldLabel}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <span className="text-[11px] text-blue-600/80 ml-1">
          {isEn
            ? "Click any table header to add another sort level"
            : "คลิกหัวตารางคอลัมน์อื่นเพื่อเรียงซ้อนเพิ่มได้"}
        </span>
      </div>
      <button
        type="button"
        onClick={() => applySortCriteriaToUrl(router, searchParams, [])}
        className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer shrink-0"
      >
        {isEn ? "Reset sort" : "ล้างการเรียง"}
      </button>
    </div>
  );
}



export function PropertiesTable({
  data,
  isAdmin,
  isAdminOrManager,
  isMultiTenant,
  currentTenantId,
  currentTenantName,
  showBranch,
  totalCount,
  filters = {},
  currentUserEmail,
  currentUserId,
}: PropertiesTableProps): React.ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const isEn = language === "en";
  const currentPage = Number(searchParams.get("page")) || 1;
  const pathname = usePathname();
  const allIds = useMemo(() => data.map((p) => p.id), [data]);
  const {
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    isSelected,
    isAllSelected,
    isPartialSelected,
    selectedCount,
  } = useTableSelection(allIds);

  const [isGlobalLoading, setIsGlobalLoading] = useState(false);
  const [navigatingId, setNavigatingId] = useState<string | null>(null);
  const [isTransitionPending, startTransition] = useTransition();

  const handleSelectAllGlobal = async () => {
    const processId = startProcess(isEn ? "Selecting all properties in system" : "เลือกทรัพย์ทั้งหมดในระบบ", { type: "SELECTION" });
    setIsGlobalLoading(true);
    try {
      const result = await getAllPropertyIdsAction(filters);
      if (result.success && result.ids) {
        toggleSelectAll(result.ids.filter(Boolean) as string[]);
        finishProcess(processId, "SUCCESS", isEn ? `Selected all ${result.ids.length} properties successfully` : `เลือกทั้งหมด ${result.ids.length} รายการเรียบร้อยแล้ว`);
      } else {
        finishProcess(processId, "ERROR", isEn ? "Failed to select all properties" : "ไม่สามารถเลือกทั้งหมดได้");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? "Error selecting all properties" : "เกิดข้อผิดพลาดในการเลือกทั้งหมด");
      finishProcess(processId, "ERROR", msg);
    } finally {
      setIsGlobalLoading(false);
    }
  };

  const blockedCount = useMemo(() => {
    return Array.from(selectedIds).filter((id) => {
      const p = data.find((item) => item.id === id);
      return p?.status === "SOLD" || p?.status === "RENTED";
    }).length;
  }, [selectedIds, data]);

  const pullableCount = useMemo(() => {
    return Array.from(selectedIds).filter((id) => {
      const p = data.find((item) => item.id === id);
      return p?.tenant_id === null || p?.tenant_id === undefined;
    }).length;
  }, [selectedIds, data]);

  const confirmMessage = useMemo(() => {
    const total = selectedCount;
    const canDelete = total - blockedCount;

    if (blockedCount > 0) {
      return (
        <span className="space-y-2 block">
          <span>
            {isEn ? (
              <>You are about to delete <strong className="text-foreground">{total}</strong> listings</>
            ) : (
              <>คุณกำลังจะลบ <strong className="text-foreground">{total}</strong> รายการ</>
            )}
          </span>
          <span className="block text-amber-600 text-sm bg-amber-50 p-2 rounded border border-amber-200">
            {isEn ? (
              <>⚠️ {blockedCount} listings are marked "Sold" or "Rented" and will not be removed from the system.</>
            ) : (
              <>⚠️ มี {blockedCount} รายการที่มีสถานะ "ขายแล้ว" หรือ "เช่าแล้ว" ซึ่งจะไม่ถูกลบออกจากระบบ</>
            )}
          </span>
          {canDelete > 0 && (
            <span className="block text-emerald-600 text-sm font-medium">
              {isEn ? (
                <>✅ Only the remaining {canDelete} listings will be moved to trash.</>
              ) : (
                <>✅ ระบบจะทำการลบเฉพาะ {canDelete} รายการที่เหลือเท่านั้น</>
              )}
            </span>
          )}
        </span>
      );
    }
    return null;
  }, [selectedCount, blockedCount, isEn]);

  const pullConfirmMessage = useMemo(() => {
    const selectedProperties = Array.from(selectedIds)
      .map((id) => data.find((p) => p.id === id))
      .filter((p): p is PropertyTableData => !!p);

    const pullable = selectedProperties.filter(
      (p) => p.tenant_id === null || p.tenant_id === undefined,
    );
    const skipped = selectedProperties.filter(
      (p) => p.tenant_id !== null && p.tenant_id !== undefined,
    );

    const total = selectedCount;
    const canPull = pullable.length;

    if (total === 0) return null;

    // Get unique branch names from skipped properties
    const skippedBranches = Array.from(
      new Set(
        skipped.map((p) => {
          const name = p.tenant_name || (isEn ? "Unassigned Branch" : "ไม่ระบุสาขา");
          if (currentTenantId && p.tenant_id === currentTenantId) {
            return `${name} ${isEn ? "(Your Branch)" : "(สาขาคุณ)"}`;
          }
          return name;
        }),
      ),
    );

    return (
      <span className="space-y-2 block text-left">
        <span>
          {isEn ? (
            <>You are about to assign <strong className="text-foreground">{canPull}</strong> unassigned properties to your branch.</>
          ) : (
            <>คุณกำลังจะดึง <strong className="text-foreground">{canPull}</strong> ทรัพย์สินที่ยังไม่มีสาขา มายังสาขาของคุณ</>
          )}
        </span>
        {skipped.length > 0 && (
          <div className="text-xs text-amber-600 bg-amber-50 p-2 rounded border border-amber-200 mt-2">
            <p className="font-medium mb-1 flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" />
              {isEn ? `⚠️ System will skip ${skipped.length} properties already assigned to other branches:` : `⚠️ ระบบจะข้าม ${skipped.length} รายการที่มีสาขาอยู่แล้ว:`}
            </p>
            <ul className="list-disc list-inside pl-1 space-y-0.5 opacity-80 decoration-amber-300">
              {skippedBranches.map((name, i) => (
                <li key={i}>{name}</li>
              ))}
            </ul>
          </div>
        )}
      </span>
    );
  }, [selectedIds, data, selectedCount, currentTenantId, isEn]);



  const handleSuccessFeedback = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("success", "true");
    router.push(`${pathname}?${params.toString()}`);
    router.refresh();
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    const processId = startProcess(isEn ? `Deleting properties (${ids.length} listings)` : `ลบข้อมูลทรัพย์ (${ids.length} รายการ)`, { 
      type: "BULK_DELETE",
      onRetry: handleBulkDelete 
    });
    
    try {
      const result = await bulkDeletePropertiesAction(ids);
      if (result.success) {
        const successMsg = isEn
          ? `Successfully moved ${result.count || ids.length} properties to trash`
          : (result.message || `ย้ายทรัพย์ลงถังขยะสำเร็จ ${ids.length} รายการ`);
        finishProcess(processId, "SUCCESS", successMsg);
        clearSelection();
        handleSuccessFeedback();
      } else {
        finishProcess(processId, "ERROR", isEn ? (result.message ? "Failed to delete properties" : "Error deleting properties") : (result.message || "เกิดข้อผิดพลาดในการลบ"));
        throw new Error(result.message || (isEn ? "Error occurred" : "เกิดข้อผิดพลาด"));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? "Error deleting properties" : "เกิดข้อผิดพลาดในการลบ");
      finishProcess(processId, "ERROR", msg);
      throw err;
    }
  };

  const handleBulkApproveAiReview = async () => {
    const ids = Array.from(selectedIds);
    const processId = startProcess(isEn ? `Approving AI drafts (${ids.length} listings)` : `ยืนยันข้อมูล AI (${ids.length} รายการ)`, { 
      type: "BULK_AI_APPROVE",
      onRetry: handleBulkApproveAiReview
    });

    try {
      const result = await bulkApproveAiReviewAction(ids);
      if (result.success) {
        const successMsg = isEn
          ? `Successfully approved AI drafts for ${result.count || ids.length} properties`
          : (result.message || `ยืนยันข้อมูล AI สำเร็จ ${ids.length} รายการ`);
        finishProcess(processId, "SUCCESS", successMsg);
        clearSelection();
        handleSuccessFeedback();
      } else {
        finishProcess(processId, "ERROR", isEn ? "Error approving AI data" : (result.message || "เกิดข้อผิดพลาด"));
        throw new Error(result.message || (isEn ? "Error occurred" : "เกิดข้อผิดพลาด"));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? "Error approving AI data" : "เกิดข้อผิดพลาดในการยืนยันข้อมูล");
      finishProcess(processId, "ERROR", msg);
      throw err;
    }
  };

  const handleBulkMove = async () => {
    const ids = Array.from(selectedIds);
    const processId = startProcess(isEn ? `Pulling properties to branch (${ids.length} listings)` : `ดึงทรัพย์มายังสาขา (${ids.length} รายการ)`, { 
      type: "BULK_MOVE",
      onRetry: handleBulkMove
    });

    try {
      const result = await bulkMovePropertiesToTenantAction(ids);
      if (result.success) {
        const successMsg = isEn
          ? `Successfully pulled ${result.count || ids.length} properties to your branch`
          : (result.message || `ดึงทรัพย์มายังสาขาสำเร็จ ${ids.length} รายการ`);
        finishProcess(processId, "SUCCESS", successMsg);
        clearSelection();
        handleSuccessFeedback();
      } else {
        finishProcess(processId, "ERROR", isEn ? "Error pulling properties" : (result.message || "เกิดข้อผิดพลาด"));
        throw new Error(result.message || (isEn ? "Error occurred" : "เกิดข้อผิดพลาด"));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? "Error pulling properties" : "เกิดข้อผิดพลาดในการดึงข้อมูล");
      finishProcess(processId, "ERROR", msg);
      throw err;
    }
  };



  const hasAiReviewItems = useMemo(() => {
    return Array.from(selectedIds).some((id) => {
      const p = data.find((item) => item.id === id);
      return p?.requires_ai_review;
    });
  }, [selectedIds, data]);

  if (data.length === 0) {
    return <PropertiesEmptyState />;
  }

  return (
    <div className="space-y-4">
      {/* Bulk Action Toolbar */}
      <BulkActionToolbar
        selectedCount={selectedCount}
        onClear={clearSelection}
        onDelete={handleBulkDelete}
        onDeleteLabel={isEn ? "Move to Trash" : "ย้ายลงถังขยะ"}
        onExport={() => exportPropertiesAction(Array.from(selectedIds))}
        onPull={
          isMultiTenant &&
          currentTenantId && 
          currentTenantId !== "ALL" && 
          !showBranch 
            ? handleBulkMove 
            : undefined
        }
        onPullLabel={isEn ? "Pull to Branch" : "ดึงมาสาขาตัวเอง"}
        onPullConfirmMessage={pullConfirmMessage}
        onAiApprove={hasAiReviewItems ? handleBulkApproveAiReview : undefined}
        onAiApproveLabel={isEn ? "Approve AI Drafts" : "ยืนยันข้อมูล AI"}
        extraActions={
          <div className="flex items-center gap-2">
            <BulkSocialShareDropdown
              selectedProperties={Array.from(selectedIds).map((id) => {
                const found = data.find((p) => p.id === id);
                return { id, title: found?.title };
              })}
              onComplete={() => {
                clearSelection();
              }}
            />
            <BulkPropertyStatusDropdown
              selectedIds={Array.from(selectedIds)}
              onSuccess={() => {
                clearSelection();
                handleSuccessFeedback();
              }}
            />
          </div>
        }
        entityName={isEn ? "properties" : "ทรัพย์"}
        actionableCount={selectedCount - blockedCount}
        className={isTransitionPending ? "opacity-50 pointer-events-none" : ""}
      />


      {/* Global Selection Indicator */}
      {isAllSelected && selectedCount < totalCount && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between animate-in fade-in slide-in-from-top-4 duration-300 shadow-sm">
          <div className="flex items-center gap-3 text-sm text-blue-800">
            <div className="h-2 w-2 bg-blue-500 rounded-full animate-pulse" />
            <span>{isEn ? `Selected all ${selectedCount} properties on this page` : `เลือกทั้งหมด ${selectedCount} ทรัพย์ในหน้านี้แล้ว`}</span>
          </div>
          <button
            onClick={handleSelectAllGlobal}
            disabled={isGlobalLoading}
            className="text-sm font-bold text-blue-700 hover:text-blue-900 px-4 py-1.5 bg-white rounded-lg border border-blue-200 shadow-xs hover:shadow-md transition-all flex items-center gap-2 cursor-pointer"
          >
            {isGlobalLoading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : null}
            {isEn ? `Select all ${totalCount} properties in system` : `เลือกทั้งหมด ${totalCount} ทรัพย์ในระบบ`}
          </button>
        </div>
      )}

      {selectedCount === totalCount && totalCount > data.length && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between animate-in fade-in duration-300">
          <div className="flex items-center gap-3 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <span>{isEn ? (
              <>You have selected all <strong>{totalCount}</strong> properties in system (all pages)</>
            ) : (
              <>คุณได้เลือกทั้งหมด <strong>{totalCount}</strong> ทรัพย์ในระบบแล้ว (ทุกหน้า)</>
            )}</span>
          </div>
          <button
            onClick={clearSelection}
            className="text-sm font-bold text-emerald-700 hover:text-emerald-900 px-4 py-1.5 bg-white rounded-lg border border-emerald-200 shadow-xs hover:shadow-md transition-all cursor-pointer"
          >
            {isEn ? "Clear selection" : "ยกเลิกการเลือก"}
          </button>
        </div>
      )}

      <div id="tour-property-list-top" className="rounded-md border border-gray-200 shadow-sm bg-card overflow-hidden">
        <ActiveMultiSortBar />
        {/* Desktop Table View */}
        <div className="hidden lg:block overflow-x-auto h-full">
          <Table>
            <TableHeader className="sticky top-0 z-20 bg-card shadow-[0_1px_3px_0_rgba(0,0,0,0.05)]">
              {/* Rest of the table header content ... */}
              <TableRow className="bg-muted/50 hover:bg-muted/50 ">
                <TableHead className="w-[40px] px-2">
                  <div className="p-2 -m-2">
                    <Checkbox
                      checked={isAllSelected}
                      onCheckedChange={() => toggleSelectAll(allIds)}
                      aria-label={isEn ? "Select all" : "เลือกทั้งหมด"}
                      className={
                        isPartialSelected
                          ? "data-[state=checked]:bg-primary/50"
                          : ""
                      }
                    />
                  </div>
                </TableHead>
                <TableHead className="w-[280px] px-2">
                  <SortableHead label={isEn ? "Property" : "ทรัพย์"} sortKey="created_at" />
                </TableHead>
                <TableHead className="w-[90px] px-2 text-[11px]">
                  <SortableHead label={isEn ? "Type" : "ชนิด"} sortKey="property_type" />
                </TableHead>
                <TableHead className="w-[111px] px-2 text-[11px]">
                  <SortableHead label={isEn ? "Price" : "ราคา"} sortKey="price" />
                </TableHead>
                <TableHead className="w-[85px] px-2 text-[11px]">Leads</TableHead>
                <TableHead className="w-[100px] px-2 text-[11px]">
                  <SortableHead label={isEn ? "Updated" : "Update"} sortKey="updated_at" />
                </TableHead>
                <TableHead className="w-[150px] px-2 text-[11px]">
                  {isEn ? "Agent" : "ดูแล"}
                </TableHead>
                <TableHead className="w-[126px] min-w-[126px] px-2 text-[11px]">
                  <SortableHead label={isEn ? "Status" : "สถานะ"} sortKey="status" />
                </TableHead>
                <TableHead className="w-[100px] min-w-[100px] px-3 text-center text-[11px]">Social</TableHead>
                <TableHead className="w-[148px] min-w-[148px] pl-3 pr-4 text-right text-[11px]">
                  {isEn ? "Actions" : "จัดการ"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((property) => {
                const ageBadge = getListingAgeBadge(property.status, property.created_at);
                const salePriceChange = getPriceChangeInfo(property.price, property.original_price ?? null);
                const rentPriceChange = getPriceChangeInfo(property.rental_price, property.original_rental_price ?? null);
                const isSelf = !!(
                  (currentUserId && property.assigned_to === currentUserId) ||
                  (currentUserId && property.created_by === currentUserId) ||
                  (currentUserEmail && property.agent_name && property.agent_name.toLowerCase() === currentUserEmail.toLowerCase())
                );
                const agentDisplayText = (() => {
                  const roleStr = property.agent_role ? `${property.agent_role}, ` : "";
                  const nameOrEmail = property.agent_name || property.agent_email || (isEn ? "Unassigned" : "ไม่มีผู้ดูแล");
                  if (isSelf) {
                    return `${isEn ? "(You) " : "(คุณ) "}${roleStr}${currentUserEmail}`;
                  }
                  return roleStr ? `${roleStr}${nameOrEmail}` : nameOrEmail;
                })();
                const cannotEdit = !isAdminOrManager && !isSelf;
                return (
                <TableRow
                  id={`property-row-${property.id}`}
                  data-property-id={property.id}
                  key={property.id}
                  onClick={(e) => {
                    // 🖱️ Row Click → Navigate (skip interactive elements and portaled elements)
                    const target = e.target as HTMLElement;
                    if (!e.currentTarget.contains(target)) return;
                    if (target.closest('button, a, input, [role="checkbox"], [data-radix-collection-item], [role="menuitem"], [role="combobox"], select')) return;
                    setNavigatingId(property.id);
                    router.push(`/protected/properties/${property.id}`);
                  }}
                  className={cn(
                    "group hover:bg-slate-50/80 cursor-pointer transition-colors border-l-[3px]",
                    isSelected(property.id)
                      ? "bg-blue-50/50 border-l-blue-500"
                      : property.status === "SOLD"
                        ? "bg-emerald-50/30 border-l-emerald-400 opacity-55"
                        : property.status === "RENTED"
                          ? "bg-sky-50/30 border-l-sky-400 opacity-55"
                          : property.status === "DRAFT"
                            ? "bg-amber-50/30 border-l-amber-400"
                            : property.status === "ARCHIVED"
                              ? "bg-slate-50/50 border-l-slate-300 opacity-50"
                              : "border-l-transparent",
                  )}
                >
                  {/* CHECKBOX */}
                  <TableCell className="w-[40px] px-2">
                    <Checkbox
                      checked={isSelected(property.id)}
                      onCheckedChange={() => toggleSelect(property.id)}
                      aria-label={isEn ? `Select ${property.title}` : `เลือก ${property.title}`}
                    />
                  </TableCell>
                  {/* PROPERTY NAME & COVER */}
                  <TableCell className="px-2 whitespace-normal">
                    <div className="flex items-start gap-3">
                      <div className="relative h-[60px] w-[80px] shrink-0 overflow-hidden rounded-lg bg-slate-100 group/image cursor-zoom-in">
                        {property.image_url ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <div className="w-full h-full overflow-hidden relative">
                                <TableThumbnailImage
                                  src={property.image_url}
                                  alt={property.title || "Property"}
                                />
                              </div>
                            </DialogTrigger>
                            <DialogContent className="max-w-2xl border-none bg-transparent shadow-none p-0 flex items-center justify-center">
                              <VisuallyHidden>
                                <DialogTitle>
                                  {property.title || (isEn ? "Property Image" : "รูปภาพทรัพย์")}
                                </DialogTitle>
                              </VisuallyHidden>
                              <div className="relative w-full h-[70vh] flex items-center justify-center bg-transparent">
                                <Image
                                  src={property.image_url}
                                  alt={property.title || "Property Image"}
                                  fill
                                  sizes="100vw"
                                  className="object-contain shadow-2xl rounded-lg"
                                />
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-slate-100">
                            <ImageIcon className="h-5 w-5 text-slate-300" />
                          </div>
                        )}
                        {property.is_new && (
                          <Badge className="absolute top-0.5 left-0.5 h-4 px-1 text-[11px] bg-blue-500 hover:bg-blue-600 border-0 pointer-events-none shadow-sm font-bold">
                            NEW
                          </Badge>
                        )}
                        {property.requires_ai_review && (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="absolute top-1 right-1 h-6 w-6 bg-white/90 backdrop-blur-sm shadow-lg rounded-full flex items-center justify-center border border-amber-200 cursor-help group-hover/image:scale-110 transition-transform duration-300">
                                  <Sparkles className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
                                </div>
                              </TooltipTrigger>
                              <TooltipContent side="right" className="p-3 max-w-[200px] bg-slate-900 text-white border-slate-800 shadow-2xl rounded-xl">
                                <div className="space-y-1.5 text-[11px]">
                                  <p className="font-bold text-amber-400 flex items-center gap-1.5 uppercase tracking-wider">
                                    <Sparkles className="h-3 w-3" /> Sentinel Verification Needed
                                  </p>
                                  <p className="text-slate-300 leading-relaxed font-medium">
                                    {isEn ? "Description or key data drafted by AI and awaiting review by agent/admin" : "คำบรรยายหรือข้อมูลสำคัญถูกสร้างโดย AI และยังไม่ผ่านการตรวจสอบโดยแอดมิน"}
                                  </p>
                                  <div className="pt-1.5 border-t border-white/10 mt-1.5 flex items-center justify-between opacity-80 italic">
                                    <span>Status: Pending Audit</span>
                                    <span>V1.0</span>
                                  </div>
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>
                      <div className="flex flex-col gap-1 min-w-0 ">
                        {(() => {
                          const hasProject = Boolean(property.project_name || property.project_name_en);
                          const { cleanTh, cleanEn } = hasProject
                            ? parseBilingualProjectName(property.project_name, property.project_name_en)
                            : { cleanTh: "", cleanEn: "" };
                          // Always prioritize EN project name as primary, TH as secondary
                          const primaryProjectName =
                            cleanEn || property.project_name_en || cleanTh || property.project_name || "";
                          const secondaryProjectName =
                            cleanTh && primaryProjectName && cleanTh.toLowerCase() !== primaryProjectName.toLowerCase()
                              ? cleanTh
                              : null;

                          return hasProject ? (
                            <>
                              <div className="flex items-center gap-1 max-w-[310px] min-w-0">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div
                                      onClick={() => {
                                        setNavigatingId(property.id);
                                        router.push(`/protected/properties/${property.id}`);
                                      }}
                                      className="flex items-center gap-1.5 text-sm leading-snug min-w-0 overflow-hidden cursor-pointer relative group/proj"
                                    >
                                      {navigatingId === property.id && (
                                        <Loader2 className="h-4 w-4 animate-spin text-blue-600 absolute -left-6 top-1/2 -translate-y-1/2" />
                                      )}
                                      <Building2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                                      <span className="truncate">
                                        <span className="font-bold text-slate-900 group-hover/proj:text-blue-600 transition-colors">
                                          {primaryProjectName}
                                        </span>
                                        {secondaryProjectName && (
                                          <span className="font-normal text-[11.5px] text-slate-400 ml-1.5">
                                            ({secondaryProjectName})
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent
                                    side="top"
                                    className="bg-slate-900 text-white border-slate-800 px-3 py-1.5 text-xs rounded-lg shadow-xl max-w-sm pointer-events-none"
                                  >
                                    <div className="flex flex-col gap-0.5 text-left">
                                      <span className="font-semibold text-white">{primaryProjectName}</span>
                                      {secondaryProjectName && (
                                        <span className="text-[11px] text-slate-300 font-normal">
                                          {secondaryProjectName}
                                        </span>
                                      )}
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                                {property.project_id && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const params = new URLSearchParams(searchParams.toString());
                                          params.set("projectId", property.project_id!);
                                          params.set("q", primaryProjectName);
                                          params.delete("page");
                                          router.push(`/protected/properties?${params.toString()}#table`, { scroll: false });
                                        }}
                                        className="h-5 w-5 rounded-md flex items-center justify-center text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 transition-colors shrink-0 cursor-pointer"
                                        aria-label={isEn ? `Filter by ${primaryProjectName}` : `กรองเฉพาะโครงการ ${primaryProjectName}`}
                                      >
                                        <Filter className="h-3 w-3" />
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 px-2.5 py-1 text-[11px]">
                                      {isEn ? "Show all units in this project" : "ดูห้องทั้งหมดในโครงการนี้"}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                              <div
                                onClick={() => {
                                  setNavigatingId(property.id);
                                  router.push(`/protected/properties/${property.id}`);
                                }}
                                className="text-[11.5px] text-slate-500 hover:text-blue-600 transition-colors line-clamp-1 max-w-[310px] cursor-pointer leading-tight"
                                title={property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                              >
                                {property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                              </div>
                            </>
                          ) : (
                            <div
                              onClick={() => {
                                setNavigatingId(property.id);
                                router.push(`/protected/properties/${property.id}`);
                              }}
                              className="block font-semibold text-slate-900 hover:text-blue-600 transition-colors text-sm leading-snug cursor-pointer relative"
                            >
                              {navigatingId === property.id && (
                                <Loader2 className="h-4 w-4 animate-spin text-blue-600 absolute -left-6 top-1/2 -translate-y-1/2" />
                              )}
                              <span
                                className="line-clamp-1 overflow-hidden w-[310px] text-slate-900 font-semibold"
                                title={property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                              >
                                {property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                              </span>
                            </div>
                          );
                        })()}

                        {/* Compact Location + Specs Row: Location • Bedrooms • Bathrooms • Area • Seats */}
                        {(() => {
                          const areaLabel = getDistrictName(
                            property.popular_area || property.subdistrict || property.district || "",
                            isEn ? "en" : "th",
                          );
                          const hasBeds = property.bedrooms != null && property.bedrooms > 0;
                          const hasBaths = property.bathrooms != null && property.bathrooms > 0;
                          const hasSqm = property.size_sqm != null && property.size_sqm > 0;
                          const hasSqwah = !hasSqm && property.land_size_sqwah != null && property.land_size_sqwah > 0;
                          const hasOfficeCap = property.office_capacity != null && property.office_capacity > 0;
                          const hasSpecs = hasBeds || hasBaths || hasSqm || hasSqwah || hasOfficeCap;

                          if (!areaLabel && !hasSpecs) {
                            return (
                              <span className="text-[11px] text-slate-400 line-clamp-1 leading-tight">
                                {getProvinceName(property.province || "", isEn ? "en" : "th") || property.description || "-"}
                              </span>
                            );
                          }

                          return (
                            <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600 font-medium leading-tight max-w-[330px]">
                              {areaLabel && (
                                <span
                                  className="inline-flex items-center gap-1 text-slate-500 max-w-[130px]"
                                  title={areaLabel}
                                >
                                  <MapPin className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{areaLabel}</span>
                                </span>
                              )}
                              {hasBeds && (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={isEn ? `${property.bedrooms} Bedrooms` : `${property.bedrooms} ห้องนอน`}
                                >
                                  <BedDouble className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span>{property.bedrooms}</span>
                                </span>
                              )}
                              {hasBaths && (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={isEn ? `${property.bathrooms} Bathrooms` : `${property.bathrooms} ห้องน้ำ`}
                                >
                                  <Bath className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span>{property.bathrooms}</span>
                                </span>
                              )}
                              {hasSqm && (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={isEn ? `${property.size_sqm} sqm` : `พื้นที่ ${property.size_sqm} ตร.ม.`}
                                >
                                  <Maximize2 className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span>
                                    {Number(property.size_sqm).toLocaleString()}{" "}
                                    {isEn ? "sqm" : "ตร.ม."}
                                  </span>
                                </span>
                              )}
                              {hasSqwah && (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={isEn ? `${property.land_size_sqwah} sq.wah` : `ที่ดิน ${property.land_size_sqwah} ตร.ว.`}
                                >
                                  <Maximize2 className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span>
                                    {Number(property.land_size_sqwah).toLocaleString()}{" "}
                                    {isEn ? "sq.wah" : "ตร.ว."}
                                  </span>
                                </span>
                              )}
                              {hasOfficeCap && (
                                <span className="inline-flex items-center gap-1 text-blue-600 font-semibold">
                                  <Users className="h-3 w-3 shrink-0" />
                                  <span>
                                    {property.office_capacity} {isEn ? "seats" : "ที่นั่ง"}
                                  </span>
                                </span>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-slate-400 flex items-center gap-1 bg-slate-50 px-1 py-0.5 rounded border border-slate-100 shrink-0">
                            <Clock className="h-2.5 w-2.5" />
                            {formatDistanceToNowThai(property.created_at, isEn)}
                          </span>
                          {ageBadge && (
                            <span className={cn("text-[10px] font-bold flex items-center gap-1 px-1.5 py-0.5 rounded border shrink-0", ageBadge.color)} title={isEn ? "Days listing has been active" : "จำนวนวันที่ประกาศอยู่ในระบบ"}>
                              <span className={cn("h-1.5 w-1.5 rounded-full animate-pulse shrink-0", ageBadge.dot)} />
                              <Timer className="h-2.5 w-2.5 shrink-0" />
                              {ageBadge.label}
                            </span>
                          )}
                          {showBranch && property.tenant_name && (
                            <span className="text-[11px] text-blue-600 font-bold flex items-center gap-1 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-100 max-w-[100px] truncate shrink-0" title={property.tenant_name}>
                              <Building2 className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{property.tenant_name}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  {/* TYPE */}
                  <TableCell className="px-2">
                    <div className="flex flex-col items-start gap-1">
                      <PropertyTypeBadge type={property.property_type} className="py-1 text-[11px] px-3" />
                      <span
                        className={cn(
                          "text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0",
                          property.listing_type === "RENT"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : property.listing_type === "SALE"
                              ? "bg-orange-50 text-orange-700 border-orange-200"
                              : "bg-purple-50 text-purple-700 border-purple-200",
                        )}
                      >
                        {property.listing_type === "SALE"
                          ? (isEn ? "Sale" : "ขาย")
                          : property.listing_type === "RENT"
                            ? (isEn ? "Rent" : "เช่า")
                            : (isEn ? "Sale/Rent" : "ขาย/เช่า")}
                      </span>
                    </div>
                  </TableCell>

                  {/* PRICE */}
                  <TableCell className="px-2">
                    <div className="flex flex-col gap-0.5">
                      <PropertyPrice
                        variant="table"
                        listingType={property.listing_type}
                        price={property.price}
                        originalPrice={property.original_price}
                        rentalPrice={property.rental_price}
                        originalRentalPrice={property.original_rental_price}
                      />
                      {/* 📊 Price Change Indicator */}
                      {(salePriceChange || rentPriceChange) && (
                        <div className="flex items-center gap-1 mt-0.5">
                          {salePriceChange && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200">
                              <TrendingDown className="h-2.5 w-2.5" />
                              -{salePriceChange.pct}%
                            </span>
                          )}
                          {rentPriceChange && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-teal-700 bg-teal-50 px-1 py-0.5 rounded border border-teal-200">
                              <TrendingDown className="h-2.5 w-2.5" />
                              -{rentPriceChange.pct}% {isEn ? "Rent" : "เช่า"}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* INTEREST & STOCK */}
                  <TableCell className="px-2">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 text-[11px] font-medium text-slate-700">
                        <Users className="h-2.5 w-2.5 text-blue-500" />
                        <span>{property.leads_count}</span>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        <Eye className="h-2.5 w-2.5" />
                        <span>{property.view_count || 0}</span>
                      </div>
                      {(property.total_units || 0) > 1 && (
                        <div className="text-[8px] bg-slate-50 px-1 py-0.5 rounded border border-slate-100 w-fit">
                          <span className={(property.total_units || 0) - (property.sold_units || 0) > 0 ? "text-emerald-600" : "text-red-500"}>
                            {(property.total_units || 0) - (property.sold_units || 0)}/{property.total_units}
                          </span>
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* UPDATED */}
                  <TableCell className="w-[100px] max-w-[100px] px-2">
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="text-[11px] text-slate-500 opacity-80 truncate max-w-[95px] cursor-default">
                            {formatDistanceToNowThai(property.updated_at, isEn)}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 px-2.5 py-1.5 text-xs rounded-lg shadow-xl whitespace-nowrap pointer-events-none">
                          <div className="flex flex-col gap-0.5 text-center">
                            <span className="font-semibold text-white">
                              {formatDistanceToNowThai(property.updated_at, isEn)}
                            </span>
                            <span className="text-[10.5px] text-slate-300">
                              {new Date(property.updated_at).toLocaleString(isEn ? "en-US" : "th-TH", {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </span>
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </TableCell>

                  {/* BUYER / TENANT / AGENT */}
                  <TableCell className="px-2">
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="flex flex-col gap-1 min-w-0">
                            {/* CASE 1: SOLD/RENTED WITH LEAD */}
                            {(property.status === "SOLD" || property.status === "RENTED") && property.closed_lead_name ? (
                              <div className="flex flex-col gap-0.5">
                                <div 
                                  onClick={() => {
                                    setNavigatingId(`lead-${property.id}`);
                                    router.push(`/protected/leads?stage=CLOSED`);
                                  }}
                                  className="inline-flex items-center gap-1.5 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 max-w-[120px] truncate cursor-pointer hover:bg-emerald-100 transition-all shadow-sm"
                                >
                                  {navigatingId === `lead-${property.id}` ? (
                                    <Loader2 className="h-2.5 w-2.5 animate-spin text-emerald-600" />
                                  ) : (
                                    <Users className="h-3 w-3 text-emerald-500 shrink-0" />
                                  )}
                                  <span className="truncate leading-tight">{isEn ? `Customer: ${property.closed_lead_name}` : `คุณ ${property.closed_lead_name}`}</span>
                                </div>
                                <div className="text-[9px] text-slate-400 font-medium px-1 truncate max-w-[120px] flex items-center gap-1.5">
                                  <div className={cn("h-1 w-1 rounded-full shrink-0", isSelf ? "bg-indigo-400" : "bg-slate-300")} />
                                  <span className={cn("truncate", isSelf ? "text-indigo-600 font-bold" : "text-slate-500/80")} title={agentDisplayText}>
                                    {agentDisplayText}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              /* CASE 2: REGULAR ASSIGNEE */
                              <div className="text-[11px] text-slate-500 flex flex-col gap-0.5">
                                <span className={cn("font-bold truncate max-w-[120px] flex items-center gap-1.5", isSelf ? "text-indigo-600" : "text-slate-600")} title={agentDisplayText}>
                                  <Users className={cn("h-3 w-3 shrink-0", isSelf ? "text-indigo-400" : "text-slate-400")} />
                                  {agentDisplayText}
                                </span>
                                <span className="text-[9px] text-slate-400 opacity-70 ml-4.5 pl-4.5">
                                  {isEn ? "Listing Agent" : "ผู้ดูแลทรัพย์"}
                                </span>
                              </div>
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="p-3 bg-white border-slate-200 shadow-xl rounded-xl">
                          <div className="space-y-2">
                            {(property.status === "SOLD" || property.status === "RENTED") && property.closed_lead_name && (
                              <div className="space-y-0.5">
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{isEn ? "Customer (Lead)" : "ลูกค้า (Lead)"}</p>
                                <p className="text-sm font-bold text-emerald-700">{isEn ? property.closed_lead_name : `คุณ ${property.closed_lead_name}`}</p>
                              </div>
                            )}
                            <div className="space-y-1.5 border-t border-slate-100 pt-2">
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{isEn ? "Responsible Agent" : "ผู้รับผิดชอบ (Agent)"}</p>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isSelf && (
                                  <span className="text-[10px] bg-indigo-50 text-indigo-700 font-bold px-1.5 py-0.5 rounded border border-indigo-100">
                                    {isEn ? "You" : "คุณ"}
                                  </span>
                                )}
                                {property.agent_role && (
                                  <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-1.5 py-0.5 rounded border border-blue-100">
                                    {property.agent_role}
                                  </span>
                                )}
                                <span className="text-xs font-semibold text-slate-700">
                                  {property.agent_name || property.agent_email || (isEn ? "Unassigned" : "ยังไม่ได้มอบหมาย")}
                                </span>
                              </div>
                            </div>
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </TableCell>

                  {/* STATUS */}
                  <TableCell className="px-2">
                    <PropertyStatusSelect
                      id={property.id}
                      value={property.status as PropertyStatus}
                      className="h-7 w-[110px] text-[11px] px-2"
                      disabled={cannotEdit}
                    />
                  </TableCell>

                  {/* SOCIAL */}
                  <TableCell className="px-3">
                    <div className="flex justify-center">
                      <SocialStatusBadges
                        propertyId={property.id}
                        propertyTitle={property.title}
                        facebookAt={property.posted_to_facebook_at}
                        instagramAt={property.posted_to_instagram_at}
                        lineAt={property.posted_to_line_at}
                        tiktokAt={property.posted_to_tiktok_at}
                      />
                    </div>
                  </TableCell>

                  {/* ACTIONS */}
                  <TableCell className="text-right pl-3 pr-4">
                    <TooltipProvider delayDuration={200}>
                      <div className="flex justify-end items-center gap-1">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-7 w-7 text-slate-400 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                              onClick={() => {
                                setNavigatingId(`view-${property.id}`);
                                router.push(`/protected/properties/${property.id}`);
                              }}
                              disabled={navigatingId === `view-${property.id}`}
                            >
                              {navigatingId === `view-${property.id}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                            {isEn ? "View property details" : "ดูรายละเอียดทรัพย์สิน"}
                          </TooltipContent>
                        </Tooltip>

                        {cannotEdit ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span>
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-7 w-7 text-slate-300 cursor-not-allowed"
                                  disabled
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                              {isEn ? "Cannot edit properties owned by other agents" : "ไม่สามารถแก้ไขทรัพย์สินของผู้อื่นได้"}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-7 w-7 text-slate-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                onClick={() => {
                                  setNavigatingId(`edit-${property.id}`);
                                  router.push(`/protected/properties/${property.id}/edit`);
                                }}
                                disabled={navigatingId === `edit-${property.id}`}
                              >
                                {navigatingId === `edit-${property.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Edit3 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                              {isEn ? "Edit property" : "แก้ไขทรัพย์สิน"}
                            </TooltipContent>
                          </Tooltip>
                        )}

                        <Tooltip>
                          <TooltipTrigger asChild>
                              <DuplicatePropertyButton id={property.id} title={property.title} className="h-7 w-7 text-slate-400 hover:text-purple-600 hover:bg-purple-50 cursor-pointer" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                            {isEn ? "Duplicate / Create similar property" : "คัดลอก/สร้างทรัพย์สินที่คล้ายกัน"}
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span>
                              <PropertyRowActions id={property.id} slug={property.slug} title={property.title} status={property.status} tenantId={property.tenant_id} isAdmin={isAdmin} isMultiTenant={isMultiTenant} className="h-7 w-7" cannotEdit={cannotEdit} />
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                            {isEn ? "More actions" : "การจัดการเพิ่มเติม"}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </TooltipProvider>
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile/Tablet Card View - Premium Responsive Grid */}
        <div className="lg:hidden p-3 min-[400px]:p-4 min-[500px]:p-6">
          <div className="grid grid-cols-1 gap-3 min-[400px]:gap-4 min-[500px]:gap-6">
            {data.map((property) => {
              const isSelf = !!(
                (currentUserId && property.assigned_to === currentUserId) ||
                (currentUserId && property.created_by === currentUserId) ||
                (currentUserEmail && property.agent_name && property.agent_name.toLowerCase() === currentUserEmail.toLowerCase())
              );
              const agentDisplayText = (() => {
                const roleStr = property.agent_role ? `${property.agent_role}, ` : "";
                const nameOrEmail = property.agent_name || property.agent_email || (isEn ? "Unassigned" : "ไม่มีผู้ดูแล");
                if (isSelf) {
                  return `${isEn ? "(You) " : "(คุณ) "}${roleStr}${currentUserEmail}`;
                }
                return roleStr ? `${roleStr}${nameOrEmail}` : nameOrEmail;
              })();
              const cannotEdit = !isAdminOrManager && !isSelf;
              return (
              <div
                key={property.id}
                className={cn(
                  "relative group bg-white rounded-2xl border transition-all duration-300 shadow-sm hover:shadow-md overflow-hidden",
                  isSelected(property.id)
                    ? "border-blue-500 ring-2 ring-blue-500/10"
                    : "border-slate-200",
                )}
              >
                {navigatingId === `card-${property.id}` && (
                  <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center z-50 animate-in fade-in duration-200">
                    <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                  </div>
                )}
                <div 
                  className="absolute top-0 left-0 p-3 min-[400px]:p-4 z-30 cursor-pointer group/check"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleSelect(property.id);
                  }}
                >
                  <Checkbox
                    checked={isSelected(property.id)}
                    onCheckedChange={() => toggleSelect(property.id)}
                    className="h-6 w-6 rounded-full bg-white/90 backdrop-blur-sm border-slate-300 shadow-sm data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600 transition-all group-hover/check:scale-110 shrink-0 flex items-center justify-center pointer-events-none"
                  />
                </div>

                {/* Card Header/Actions Button */}
                <div className="absolute top-2.5 right-2.5 min-[400px]:top-3 min-[400px]:right-3 z-30 flex items-center gap-1.5">
                  <div className="w-10 h-10 bg-white/80 backdrop-blur-sm rounded-xl border border-slate-200 shadow-sm shrink-0 flex items-center justify-center">
                    <PropertyRowActions
                      id={property.id}
                      slug={property.slug}
                      title={property.title}
                      status={property.status}
                      tenantId={property.tenant_id}
                      isAdmin={isAdmin}
                      isMultiTenant={isMultiTenant}
                      cannotEdit={cannotEdit}
                    />
                  </div>
                </div>

                <div
                  onClick={() => {
                    setNavigatingId(`card-${property.id}`);
                    router.push(`/protected/properties/${property.id}`);
                  }}
                  className="block relative aspect-16/10 overflow-hidden cursor-pointer"
                >
                  {property.requires_ai_review && (
                    <div className="absolute bottom-2.5 right-2.5 z-30 p-1.5 bg-white shadow-md rounded-full flex items-center justify-center border border-amber-200" title={isEn ? "AI Review Draft" : "รอยืนยันข้อมูล AI"}>
                      <Sparkles className="h-4 w-4 text-amber-500" />
                    </div>
                  )}
                  {property.image_url ? (
                    <MobileThumbnailImage
                      src={property.image_url}
                      alt={property.title}
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center bg-slate-100">
                      <ImageIcon className="h-10 w-10 text-slate-300" />
                    </div>
                  )}

                  {/* Status Badges Overlay */}
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 overflow-hidden">
                    <div className="flex items-center gap-1.5">
                      <PropertyTypeBadge
                        type={property.property_type}
                        className="h-5 text-[11px] min-[400px]:text-[11px] px-1.5 min-[400px]:px-2 bg-white/90 backdrop-blur-sm shadow-sm border-none font-bold "
                      />
                      {property.is_new && (
                        <Badge className="h-5 text-[11px] min-[400px]:text-[11px] px-1.5 min-[400px]:px-2 bg-blue-600 text-white border-none shadow-sm font-bold">
                          NEW
                        </Badge>
                      )}
                    </div>
                    <PropertyStatusBadge
                      status={property.status}
                      className="h-5 text-[11px] min-[400px]:text-[11px] px-1.5 min-[400px]:px-2 font-bold shadow-md backdrop-blur-sm"
                    />
                  </div>
                </div>

                {/* Property Details */}
                <div className="p-3 min-[400px]:p-4 space-y-2.5 min-[400px]:space-y-3">
                  <div className="space-y-1">
                    {(() => {
                      const hasProject = Boolean(property.project_name || property.project_name_en);
                      const { cleanTh, cleanEn } = hasProject
                        ? parseBilingualProjectName(property.project_name, property.project_name_en)
                        : { cleanTh: "", cleanEn: "" };
                      const primaryProjectName =
                        cleanEn || property.project_name_en || cleanTh || property.project_name || "";
                      const secondaryProjectName =
                        cleanTh && primaryProjectName && cleanTh.toLowerCase() !== primaryProjectName.toLowerCase()
                          ? cleanTh
                          : null;

                      return hasProject ? (
                        <>
                          <div
                            onClick={() => {
                              setNavigatingId(`card-${property.id}`);
                              router.push(`/protected/properties/${property.id}`);
                            }}
                            className="flex items-center gap-1.5 text-sm min-[400px]:text-base leading-snug cursor-pointer"
                          >
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                            <span className="truncate">
                              <span className="font-bold text-slate-900 hover:text-blue-600 transition-colors">
                                {primaryProjectName}
                              </span>
                              {secondaryProjectName && (
                                <span className="font-normal text-xs text-slate-400 ml-1">
                                  ({secondaryProjectName})
                                </span>
                              )}
                            </span>
                          </div>
                          <div
                            onClick={() => {
                              setNavigatingId(`card-${property.id}`);
                              router.push(`/protected/properties/${property.id}`);
                            }}
                            className="text-xs text-slate-500 line-clamp-1 hover:text-blue-600 transition-colors cursor-pointer"
                          >
                            {property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                          </div>
                        </>
                      ) : (
                        <div className="flex justify-between items-start gap-2 min-w-0">
                          <div
                            onClick={() => {
                              setNavigatingId(`card-${property.id}`);
                              router.push(`/protected/properties/${property.id}`);
                            }}
                            className="font-bold text-slate-900 text-sm min-[400px]:text-base leading-snug line-clamp-1 hover:text-blue-600 transition-colors cursor-pointer"
                          >
                            {property.title || (isEn ? "Untitled" : "ไม่ระบุชื่อ")}
                          </div>
                        </div>
                      );
                    })()}
                    <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[10px] min-[400px]:text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <MapPin className="h-3 w-3 min-[400px]:h-3.5 min-[400px]:w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">
                          {property.popular_area || "-"}
                        </span>
                      </span>
                      {property.bedrooms != null && property.bedrooms > 0 && (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <BedDouble className="h-3 w-3 text-slate-400 shrink-0" />
                          {property.bedrooms}
                        </span>
                      )}
                      {property.bathrooms != null && property.bathrooms > 0 && (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <Bath className="h-3 w-3 text-slate-400 shrink-0" />
                          {property.bathrooms}
                        </span>
                      )}
                      {property.size_sqm != null && property.size_sqm > 0 && (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                          <Maximize2 className="h-3 w-3 text-slate-400 shrink-0" />
                          {Number(property.size_sqm).toLocaleString()} {isEn ? "sqm" : "ตร.ม."}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="py-2 border-y border-slate-100">
                    <PropertyPrice
                      variant="card"
                      listingType={property.listing_type}
                      price={property.price}
                      originalPrice={property.original_price}
                      rentalPrice={property.rental_price}
                      originalRentalPrice={property.original_rental_price}
                    />
                  </div>

                  {/* Meta Stats & Agent */}
                  <div className="flex flex-col gap-2.5 pt-0.5">
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1 text-[10px] min-[400px]:text-[11px] font-bold text-slate-600">
                        <Users className="h-3 w-3 min-[400px]:h-3.5 min-[400px]:w-3.5 text-blue-500" />
                        {property.leads_count}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] min-[400px]:text-[11px] font-bold text-slate-600">
                        <Eye className="h-3 w-3 min-[400px]:h-3.5 min-[400px]:w-3.5 text-slate-400" />
                        {property.view_count || 0}
                      </div>

                      {/* Social Badges for Mobile */}
                      <SocialStatusBadges
                        propertyId={property.id}
                        propertyTitle={property.title}
                        facebookAt={property.posted_to_facebook_at}
                        instagramAt={property.posted_to_instagram_at}
                        lineAt={property.posted_to_line_at}
                        tiktokAt={property.posted_to_tiktok_at}
                        className="ml-auto"
                      />
                    </div>

                    <div className="flex items-center gap-1.5 w-full">
                      <Badge
                        variant={isSelf ? "secondary" : "outline"}
                        className={cn(
                          "w-full justify-center border text-[10px] min-[400px]:text-[11px] font-bold h-7 rounded-lg gap-1",
                          isSelf
                            ? "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        )}
                      >
                        <Users className={cn("h-3 w-3 shrink-0", isSelf ? "text-indigo-500" : "text-blue-500")} />
                        <span>{isEn ? "Agent: " : "ผู้ดูแล: "}{agentDisplayText}</span>
                      </Badge>
                    </div>

                    {showBranch && (
                      <div className="flex items-center gap-1.5 w-full">
                        <Badge
                          variant="secondary"
                          className="w-full justify-center bg-blue-50/50 text-blue-700 hover:bg-blue-100 border-blue-100/50 text-[10px] min-[400px]:text-[11px] font-bold h-7 rounded-lg"
                        >
                          {isEn ? "Branch: " : "สาขา: "}{property.tenant_name || (isEn ? "None" : "ไม่มีสาขา")}
                        </Badge>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 w-full">
                      <PropertyStatusSelect
                        id={property.id}
                        value={property.status as PropertyStatus}
                        className="h-8 w-full text-[10px] min-[400px]:text-[11px] font-bold shadow-xs transition-shadow hover:shadow-md border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  {/* Card Actions Footer */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-50 mt-1">
                    <span className="text-[10px] min-[400px]:text-[11px] text-slate-400 font-medium">
                      {isEn ? "Updated " : "อัปเดต "}
                      {formatDistanceToNowThai(property.updated_at)}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                        onClick={() => {
                          setNavigatingId(`view-m-${property.id}`);
                          router.push(`/protected/properties/${property.id}`);
                        }}
                        disabled={navigatingId === `view-m-${property.id}`}
                      >
                        {navigatingId === `view-m-${property.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </Button>
                      {cannotEdit ? (
                        <TooltipProvider delayDuration={200}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-slate-300 cursor-not-allowed"
                                  disabled
                                >
                                  <Edit3 className="h-4 w-4" />
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="bg-slate-900 text-white border-slate-800 p-2 text-xs">
                              {isEn ? "Cannot edit properties owned by other agents" : "ไม่สามารถแก้ไขทรัพย์สินของผู้อื่นได้"}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg cursor-pointer"
                          onClick={() => {
                            setNavigatingId(`edit-m-${property.id}`);
                            router.push(`/protected/properties/${property.id}/edit`);
                          }}
                          disabled={navigatingId === `edit-m-${property.id}`}
                        >
                          {navigatingId === `edit-m-${property.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                          ) : (
                            <Edit3 className="h-4 w-4" />
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </div>
      
      <div className="mt-2 px-4 pb-6">
        <PaginationControls
          totalCount={totalCount}
          pageSize={10}
          currentPage={currentPage}
        />
      </div>
    </div>
  );
}
