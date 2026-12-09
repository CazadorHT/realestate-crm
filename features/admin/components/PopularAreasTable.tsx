"use client";

import { useState, useMemo, useEffect, useTransition } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import Image from "next/image";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PaginationControls } from "@/components/ui/pagination-controls";
import {
  Pencil,
  Trash2,
  Loader2,
  MapPin,
  Languages,
  GripVertical,
  TriangleAlert,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Building2,
  Image as ImageIcon,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import {
  bulkTranslatePopularAreasAction,
  deletePopularArea,
  reorderPopularAreasAction,
  toggleCbdPopularAreaAction,
  type PopularAreaAiStats,
} from "@/features/admin/popular-areas-actions";
import { useTableSelection } from "@/hooks/useTableSelection";
import { BulkActionToolbar } from "@/components/ui/bulk-action-toolbar";
import {
  bulkDeletePopularAreasAction,
  bulkGenerateAreaSeoContentAction,
} from "@/features/admin/popular-areas-bulk-actions";
import { cn } from "@/lib/utils";
import { startProcess, finishProcess } from "@/lib/process-monitor";
import { EditPopularAreaDialog } from "./EditPopularAreaDialog";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { PopularAreaPropertiesDialog } from "./PopularAreaPropertiesDialog";
import { useTenant } from "@/components/providers/TenantProvider";
import { Info } from "lucide-react";
import { useLanguage } from "@/lib/i18n/language-context";
import { translateLocation } from "@/lib/utils/provinces";

// DnD Kit imports
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";

export type PopularArea = {
  id: string;
  name: string;
  province?: string | null;
  name_en?: string | null;
  name_cn?: string | null;
  name_ru?: string | null;
  parent_id?: string | null;
  created_at?: string | null;
  property_count?: number | null;
  featured?: boolean | null;
  is_active?: boolean | null;
  is_cbd?: boolean | null;
  slug?: string | null;
  image_url?: string | null;
  sort_order: number | null;
  description?: Record<string, string> | null;
  seo_title?: Record<string, string> | null;
  seo_description?: Record<string, string> | null;
  is_ai_generated?: boolean | null;
};

interface SortableRowProps {
  item: PopularArea;
  index: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onEdit: (item: PopularArea) => void;
  onDelete: (item: PopularArea) => void;
  onViewProperties: (item: PopularArea) => void;
  isDraggingEnabled: boolean;
  start: number;
}

function SortableRow({
  item,
  index,
  isSelected,
  onSelect,
  onEdit,
  onDelete,
  onViewProperties,
  isDraggingEnabled,
  start,
}: SortableRowProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : "auto",
    position: "relative" as const,
  };

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "group hover:bg-slate-50/80 transition-all duration-200",
        isSelected ? "bg-blue-50/50" : "",
        isDragging ? "bg-white shadow-2xl opacity-40 scale-[1.01] pointer-events-none" : ""
      )}
    >
      <TableCell className="px-6 py-4">
        <div className="flex items-center gap-3">
          {isDraggingEnabled && (
            <div
              {...attributes}
              {...listeners}
              className="p-2 cursor-grab active:cursor-grabbing text-slate-300 hover:text-indigo-600 transition-colors rounded-lg hover:bg-white border border-transparent hover:border-slate-100 shrink-0"
              title={isEn ? "Drag to reorder" : "ลากเพื่อจัดเรียงลำดับ"}
            >
              <GripVertical className="h-4 w-4" />
            </div>
          )}
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onSelect(item.id)}
            className="rounded-md"
          />
        </div>
      </TableCell>
      <TableCell className="font-mono text-[10px] text-slate-400 px-6">
        #{start + index + 1}
      </TableCell>
      <TableCell className="px-6">
        <div className="flex items-center gap-3">
          <div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-slate-200/80 bg-slate-50 flex items-center justify-center">
            {item.image_url ? (
              <img
                src={item.image_url}
                alt={item.name}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            ) : (
              <ImageIcon className="w-4 h-4 text-slate-300" />
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-900 leading-none truncate max-w-[150px]">
                {isEn ? (item.name_en || item.name) : item.name}
              </span>
              {item.parent_id ? (
                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-sky-50 text-sky-700 border border-sky-200/60 leading-tight">
                  {isEn ? "Sub-Zone" : "ทำเลย่อย"}
                </span>
              ) : (
                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200/60 leading-tight">
                  {isEn ? "Zone" : "โซนหลัก"}
                </span>
              )}
            </div>
            <span className="text-[10px] text-blue-600 font-bold uppercase tracking-tight">
              {translateLocation(item.province, isEn ? "en" : "th") || item.province}
            </span>
          </div>
        </div>
      </TableCell>
      <TableCell className="text-slate-600 px-6 font-medium text-sm">
        {item.name_en || <span className="text-slate-300">-</span>}
      </TableCell>
      <TableCell className="text-slate-600 px-6 font-medium text-sm">
        {item.name_cn || <span className="text-slate-300">-</span>}
      </TableCell>
      <TableCell className="text-slate-600 px-6 font-medium text-sm">
        {item.name_ru || <span className="text-slate-300">-</span>}
      </TableCell>
      <TableCell className="text-slate-500 px-6 font-medium text-xs whitespace-nowrap">
        {item.created_at ? (
          new Date(item.created_at).toLocaleDateString(isEn ? "en-US" : "th-TH", {
            day: "numeric",
            month: "short",
            year: "2-digit",
          })
        ) : (
          <span className="text-slate-300">-</span>
        )}
      </TableCell>
      <TableCell className="px-6 text-center">
        <button
          type="button"
          onClick={async (e) => {
            e.stopPropagation();
            const newCbd = !item.is_cbd;
            const res = await toggleCbdPopularAreaAction(item.id, newCbd);
            if (res.success) {
              toast.success(res.message);
              window.location.reload();
            } else {
              toast.error(res.message);
            }
          }}
          className={cn(
            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 shadow-2xs",
            item.is_cbd
              ? "bg-emerald-50 text-emerald-700 border border-emerald-300 ring-1 ring-emerald-600/20 hover:bg-emerald-100"
              : "bg-slate-50 text-slate-400 border border-slate-200 hover:bg-slate-100 hover:text-slate-600"
          )}
          title={item.is_cbd ? (isEn ? "Click to disable CBD" : "คลิกเพื่อยกเลิกสถานะ CBD") : (isEn ? "Click to enable CBD" : "คลิกเพื่อตั้งเป็นทำเล CBD")}
        >
          <Building2 className={cn("w-3.5 h-3.5", item.is_cbd ? "text-emerald-600" : "text-slate-400")} />
          <span>{item.is_cbd ? "CBD" : (isEn ? "+ Set CBD" : "+ ตั้งเป็น CBD")}</span>
        </button>
      </TableCell>
      <TableCell className="px-6 text-center">
        <button
          type="button"
          disabled={(item.property_count || 0) === 0}
          onClick={(e) => {
            e.stopPropagation();
            onViewProperties(item);
          }}
          className={cn(
            "inline-flex items-center justify-center px-2.5 py-1 rounded-full text-xs font-bold ring-1 ring-inset transition-all duration-200",
            (item.property_count || 0) > 0
              ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 cursor-pointer hover:scale-110 hover:shadow-sm active:scale-95"
              : "bg-slate-50 text-slate-500 ring-slate-400/20 cursor-not-allowed opacity-60",
          )}
        >
          {item.property_count || 0}
        </button>
      </TableCell>
      <TableCell className="text-right px-6">
        <div className="flex justify-end gap-1 opacity-100 md:opacity-0 group-hover:opacity-100 transition-all">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
            onClick={() => onEdit(item)}
            title={isEn ? "Edit area" : "แก้ไขทำเล"}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
            onClick={() => onDelete(item)}
            title={isEn ? "Delete area" : "ลบทำเล"}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

const SortIcon = ({
  column,
  navigatingSort,
  sortBy,
  sortOrder,
}: {
  column: string;
  navigatingSort: string | null;
  sortBy: string;
  sortOrder: string;
}) => {
  if (navigatingSort === column) return <Loader2 className="ml-2 h-3 w-3 animate-spin text-blue-600" />;
  if (sortBy !== column) return <ArrowUpDown className="ml-2 h-3 w-3 opacity-30" />;
  return sortOrder === "asc" ? (
    <ChevronUp className="ml-2 h-3 w-3 text-indigo-600" />
  ) : (
    <ChevronDown className="ml-2 h-3 w-3 text-indigo-600" />
  );
};

export function PopularAreasTable({
  initialData,
  totalCount: initialTotal,
  aiStats,
}: {
  initialData: PopularArea[];
  totalCount: number;
  aiStats?: PopularAreaAiStats;
}) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { activeTenant, isMultiTenantEnabled } = useTenant();
  const isGlobalMode = activeTenant?.id === "ALL";

  // URL-driven state
  const search = searchParams.get("search") || "";
  const page = Number(searchParams.get("page")) || 1;
  const sortBy = searchParams.get("sort") || "sort_order";
  const sortOrder = searchParams.get("order") || "asc";
  const pageSize = 10;

  const [data, setData] = useState(initialData);
  const [totalCount, setTotalCount] = useState(initialTotal);
  const [, startTransition] = useTransition();
  const [navigatingSort, setNavigatingSort] = useState<string | null>(null);

  useEffect(() => {
    setData(initialData);
    setTotalCount(initialTotal);
    setNavigatingSort(null);
  }, [initialData, initialTotal]);

  // Dialog & Active states
  const [editingItem, setEditingItem] = useState<PopularArea | null>(null);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<PopularArea | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isGeneratingAiBulk, setIsGeneratingAiBulk] = useState(false);
  const [isAllAcrossSelected, setIsAllAcrossSelected] = useState(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [viewingAreaProperties, setViewingAreaProperties] = useState<PopularArea | null>(null);

  // Selection
  const allIds = useMemo(() => data.map((item) => item.id), [data]);
  const {
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    isSelected,
    isAllSelected,
    isPartialSelected,
    selectedCount,
    selectedIds,
  } = useTableSelection(allIds);

  useEffect(() => {
    if (!isAllSelected) setIsAllAcrossSelected(false);
  }, [isAllSelected, page, search]);

  // Sorting
  const toggleSort = (column: string) => {
    setNavigatingSort(column);
    const params = new URLSearchParams(searchParams);
    if (sortBy === column) {
      params.set("order", sortOrder === "asc" ? "desc" : "asc");
    } else {
      params.set("sort", column);
      params.set("order", "asc");
    }
    params.set("page", "1");
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  };

  // Drag & Drop
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (active.id !== over?.id) {
      const oldIndex = data.findIndex((item) => item.id === active.id);
      const newIndex = data.findIndex((item) => item.id === over?.id);
      const newData = arrayMove(data, oldIndex, newIndex);
      setData(newData);

      const offset = (page - 1) * pageSize;
      const ids = newData.map((item) => item.id);
      const res = await reorderPopularAreasAction(ids, offset);
      if (res.success) {
        toast.success(res.message || (isEn ? "Areas reordered successfully" : "จัดเรียงทำเลสำเร็จ"));
      } else {
        toast.error(res.message || (isEn ? "Failed to reorder areas" : "เกิดข้อผิดพลาดในการจัดเรียง"));
        setData(initialData);
      }
    }
  };

  // Action Handlers
  const handleDelete = async () => {
    if (!deleteConfirmItem) return;
    setIsDeleting(true);
    const res = await deletePopularArea(deleteConfirmItem.id);
    setIsDeleting(false);
    if (res.success) {
      toast.success(res.message || (isEn ? "Area deleted successfully" : "ลบทำเลสำเร็จ"));
      setDeleteConfirmItem(null);
      router.refresh();
    } else {
      toast.error(res.message || (isEn ? "Failed to delete area" : "ไม่สามารถลบทำเลได้"));
    }
  };

  const handleBulkDelete = async () => setIsBulkDeleteOpen(true);

  const executeBulkDelete = async () => {
    const ids = Array.from(selectedIds) as string[];
    const count = isAllAcrossSelected ? totalCount : selectedIds.size;
    
    const executeAction = async () => {
      const processId = startProcess(isEn ? `Deleting areas (${count} items)` : `ลบทำเลยอดนิยม (${count} รายการ)`, { 
        type: "BULK_DELETE",
        onRetry: executeAction
      });

      try {
        const res = await bulkDeletePopularAreasAction(ids, isAllAcrossSelected, search);
        setIsDeleting(false);
        setIsBulkDeleteOpen(false);
        
        if (res.success) {
          finishProcess(processId, "SUCCESS", res.message);
          clearSelection();
          setIsAllAcrossSelected(false);
          router.refresh();
        } else {
          finishProcess(processId, "ERROR", res.message);
        }
      } catch (err: unknown) {
        setIsDeleting(false);
        const errorMessage = err instanceof Error ? err.message : (isEn ? "Connection error" : "เกิดข้อผิดพลาดในการเชื่อมต่อ");
        finishProcess(processId, "ERROR", `[PopularAreasTable:executeBulkDelete] ${errorMessage}`);
      }
    };

    executeAction();
  };

  const selectionAiStats = useMemo(() => {
    if (isAllAcrossSelected && aiStats) {
      return aiStats;
    }

    const hasVal = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;
    const hasThai = (v: unknown): boolean => typeof v === "string" && /[\u0E00-\u0E7F]/.test(v);
    const isCompleteLangObj = (obj: Record<string, string> | null | undefined) =>
      Boolean(obj && hasVal(obj.th) && hasVal(obj.en) && hasVal(obj.cn) && hasVal(obj.ru));

    const selectedItems = data.filter((item) => selectedIds.has(item.id));
    let needsTranslate = 0;
    let needsAiGen = 0;

    for (const item of selectedItems) {
      const nameMissingOrThaiEn =
        !hasVal(item.name_en) ||
        !hasVal(item.name_cn) ||
        !hasVal(item.name_ru) ||
        hasThai(item.name_en);

      if (nameMissingOrThaiEn) {
        needsTranslate++;
      }

      const aiComplete =
        hasVal(item.slug) &&
        hasVal(item.name) &&
        !nameMissingOrThaiEn &&
        isCompleteLangObj(item.description) &&
        isCompleteLangObj(item.seo_title) &&
        isCompleteLangObj(item.seo_description);

      if (!aiComplete) {
        needsAiGen++;
      }
    }

    const total = selectedItems.length;
    return {
      total,
      needsTranslate,
      needsAiGen,
      completed: Math.max(0, total - needsAiGen),
    };
  }, [isAllAcrossSelected, aiStats, data, selectedIds]);

  const handleBulkTranslate = async () => {
    setIsTranslating(true);
    const ids = (isAllAcrossSelected ? undefined : Array.from(selectedIds)) as string[] | undefined;
    const count = selectionAiStats.needsTranslate;
    
    const executeAction = async () => {
      const processId = startProcess(isEn ? `Translating areas (${count} items)` : `แปลภาษาทำเลยอดนิยม (${count} รายการ)`, { 
        type: "AI_TRANSLATION",
        onRetry: executeAction
      });

      try {
        const res = await bulkTranslatePopularAreasAction(ids, isAllAcrossSelected, search);
        setIsTranslating(false);
        
        if (res.success) {
          finishProcess(processId, "SUCCESS", res.message);
          setIsAllAcrossSelected(false);
          clearSelection();
          router.refresh();
        } else {
          finishProcess(processId, "ERROR", res.message);
        }
      } catch (err: unknown) {
        setIsTranslating(false);
        const errorMessage = err instanceof Error ? err.message : (isEn ? "Connection error" : "เกิดข้อผิดพลาดในการเชื่อมต่อ");
        finishProcess(processId, "ERROR", `[PopularAreasTable:handleBulkTranslate] ${errorMessage}`);
      }
    };

    executeAction();
  };

  const handleBulkAiGenerate = async () => {
    setIsGeneratingAiBulk(true);
    const ids = (isAllAcrossSelected ? undefined : Array.from(selectedIds)) as string[] | undefined;
    const count = selectionAiStats.needsAiGen;
    
    const executeAction = async () => {
      const processId = startProcess(isEn ? `Generating AI SEO Content (${count} items)` : `สร้างเนื้อหาและ SEO ด้วย AI (${count} รายการ)`, { 
        type: "AI_GENERATION",
        onRetry: executeAction
      });

      try {
        const res = await bulkGenerateAreaSeoContentAction(processId, ids, isAllAcrossSelected, search);
        setIsGeneratingAiBulk(false);
        
        if (res.success) {
          finishProcess(processId, "SUCCESS", res.message);
          setIsAllAcrossSelected(false);
          clearSelection();
          router.refresh();
        } else {
          finishProcess(processId, "ERROR", res.message);
        }
      } catch (err: unknown) {
        setIsGeneratingAiBulk(false);
        const errorMessage = err instanceof Error ? err.message : (isEn ? "Connection error" : "เกิดข้อผิดพลาดในการเชื่อมต่อ");
        finishProcess(processId, "ERROR", `[PopularAreasTable:handleBulkAiGenerate] ${errorMessage}`);
      }
    };

    executeAction();
  };

  const start = (page - 1) * pageSize;
  const isDraggingEnabled = !search && sortBy === "sort_order";

  return (
    <div className="space-y-4">
      {/* Selection Toolbar */}
      <BulkActionToolbar
        selectedCount={isAllAcrossSelected ? totalCount : selectedCount}
        onClear={clearSelection}
        onDelete={handleBulkDelete}
        entityName={isEn ? "areas" : "ทำเล"}
        extraActions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="h-10 px-4 border-indigo-100 bg-white hover:text-indigo-600 text-indigo-600 hover:bg-indigo-50 font-bold rounded-xl gap-2 text-xs disabled:opacity-50"
              onClick={handleBulkTranslate}
              disabled={isTranslating || isGeneratingAiBulk || selectionAiStats.needsTranslate === 0}
            >
              <Languages className="h-4 w-4" />
              {selectionAiStats.needsTranslate > 0
                ? (isEn
                    ? `Translate (${selectionAiStats.needsTranslate})`
                    : `แปล (${selectionAiStats.needsTranslate})`)
                : (isEn ? "Translated ✓" : "แปลครบแล้ว ✓")}
            </Button>
            <Button
              variant="outline"
              className={cn(
                "h-10 px-4 border-violet-100 bg-white hover:text-violet-600 text-violet-600 hover:bg-violet-50 font-bold rounded-xl gap-2 text-xs disabled:opacity-50",
                selectionAiStats.needsAiGen > 0 && "animate-pulse hover:animate-none",
              )}
              onClick={handleBulkAiGenerate}
              disabled={isTranslating || isGeneratingAiBulk || selectionAiStats.needsAiGen === 0}
            >
              <Sparkles className="h-4 w-4 text-violet-500" />
              {selectionAiStats.needsAiGen > 0
                ? (isEn
                    ? `Bulk AI (${selectionAiStats.needsAiGen})`
                    : `เจน AI (${selectionAiStats.needsAiGen})`)
                : (isEn ? "AI Done ✓" : "เจนครบแล้ว ✓")}
            </Button>
            {selectionAiStats.completed > 0 && (
              <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold whitespace-nowrap">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                {isEn
                  ? `${selectionAiStats.completed} already done`
                  : `แปล+เจนสำเร็จแล้ว ${selectionAiStats.completed} รายการ`}
              </span>
            )}
          </div>
        }
      />

      {/* Mode Indicator */}
      {isMultiTenantEnabled && (
        <div className={cn(
          "flex items-center gap-2 px-4 py-2 rounded-2xl text-[11px] font-semibold border animate-in slide-in-from-top-2 duration-500 italic",
          isGlobalMode 
            ? "bg-indigo-50 border-indigo-100/50 text-indigo-700" 
            : "bg-emerald-50 border-emerald-100/50 text-emerald-700"
        )}>
          <Info className="h-3.5 w-3.5" />
          <span>
            {isEn ? "Displaying property counts for " : "กำลังแสดงยอดทรัพย์แบบ "}
            <span className="font-semibold underline underline-offset-2 mx-1">
              {isGlobalMode 
                ? (isEn ? "All Branches (Global Override)" : "ภาพรวมทุกสาขา")
                : (isEn ? `Branch: ${activeTenant?.name || "Current"}` : `เฉพาะสาขา ${activeTenant?.name || "ปัจจุบัน"}`)}
            </span>
            {isGlobalMode 
              ? (isEn ? "• Total counts across all company branches" : " • ตัวเลขรวมจากทรัพย์ที่มีอยู่ในทุกสาขา") 
              : (isEn ? "• Counts specific to this branch only" : " • ตัวเลขเฉพาะทรัพย์ที่สังกัดสาขานี้เท่านั้น")}
          </span>
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden lg:block rounded-[32px] bg-white overflow-hidden shadow-sm border border-slate-200/60 animate-in fade-in duration-500 min-h-[400px]">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd} modifiers={[restrictToVerticalAxis]}>
          <Table>
            <TableHeader className="bg-slate-50/40 border-b border-slate-100/30">
              <TableRow className="hover:bg-transparent">
                <TableHead className={cn("px-6 py-6", isDraggingEnabled ? "w-[120px]" : "w-[60px]")}>
                  <div className="flex items-center gap-3">
                    {isDraggingEnabled && <div className="w-8 shrink-0" />}
                    <Checkbox
                      checked={isAllSelected}
                      onCheckedChange={(checked) => {
                        toggleSelectAll(allIds);
                        if (!checked) setIsAllAcrossSelected(false);
                      }}
                      className={isPartialSelected ? "data-[state=checked]:bg-primary/50" : "rounded-md"}
                    />
                  </div>
                </TableHead>
                <TableHead className="w-[80px] font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6 cursor-pointer hover:text-slate-900 transition-colors" onClick={() => toggleSort("sort_order")}>
                  <div className="flex items-center">
                    {isEn ? "Order" : "ลำดับ"}
                    <SortIcon column="sort_order" navigatingSort={navigatingSort} sortBy={sortBy} sortOrder={sortOrder} />
                  </div>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6 cursor-pointer hover:text-slate-900 transition-colors" onClick={() => toggleSort("name")}>
                  <div className="flex items-center">
                    {isEn ? "Area Name" : "ชื่อพื้นที่"}
                    <SortIcon column="name" navigatingSort={navigatingSort} sortBy={sortBy} sortOrder={sortOrder} />
                  </div>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6">
                  {isEn ? "English" : "ภาษาอังกฤษ"} <span className="opacity-50 font-normal">(EN)</span>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6">
                  {isEn ? "Chinese" : "ภาษาจีน"} <span className="opacity-50 font-normal">(CN)</span>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6">
                  {isEn ? "Russian" : "ภาษารัสเซีย"} <span className="opacity-50 font-normal">(RU)</span>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6 cursor-pointer hover:text-slate-900 transition-colors" onClick={() => toggleSort("created_at")}>
                  <div className="flex items-center">
                    {isEn ? "Created" : "สร้างเมื่อ"}
                    <SortIcon column="created_at" navigatingSort={navigatingSort} sortBy={sortBy} sortOrder={sortOrder} />
                  </div>
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6 text-center">
                  {isEn ? "CBD Zone" : "ทำเล CBD"}
                </TableHead>
                <TableHead className="font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6 text-center cursor-pointer hover:text-slate-900 transition-colors" onClick={() => toggleSort("property_count")}>
                  <div className="flex items-center justify-center">
                    {isEn ? "Units" : "ทรัพย์"}
                    <SortIcon column="property_count" navigatingSort={navigatingSort} sortBy={sortBy} sortOrder={sortOrder} />
                  </div>
                </TableHead>
                <TableHead className="text-right font-semibold text-slate-400 uppercase tracking-widest text-[10px] px-6">
                  {isEn ? "Actions" : "จัดการ"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isAllSelected && totalCount > data.length && (
                <TableRow className="bg-indigo-50/30 border-b border-indigo-100/50 hover:bg-indigo-50/50 transition-colors italic">
                  <TableCell colSpan={10} className="py-4 px-6 text-center">
                    <div className="flex items-center justify-center gap-2 text-[13px]">
                      <span className="text-slate-500 font-semibold">
                        {isEn
                          ? `Selected ${data.length} areas on this page.`
                          : `เลือกทำเล ${data.length} รายการในหน้านี้แล้ว`}
                      </span>
                      <button 
                        onClick={() => setIsAllAcrossSelected(!isAllAcrossSelected)}
                        className="text-indigo-600 hover:text-indigo-700 font-semibold underline underline-offset-4 cursor-pointer"
                      >
                        {isAllAcrossSelected
                          ? (isEn ? "Clear Selection" : "ยกเลิกการเลือก")
                          : (isEn ? `Select all ${totalCount} areas across pages` : `เลือกทั้งหมด ${totalCount} รายการ`)}
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-32 text-slate-400 bg-white font-semibold italic">
                    {isEn ? "No records found" : "ไม่พบข้อมูลที่ต้องการ"}
                  </TableCell>
                </TableRow>
              ) : (
                <SortableContext items={allIds} strategy={verticalListSortingStrategy}>
                  {data.map((item, index) => (
                    <SortableRow
                      key={item.id}
                      item={item}
                      index={index}
                      isSelected={isSelected(item.id)}
                      onSelect={toggleSelect}
                      onEdit={setEditingItem}
                      onDelete={setDeleteConfirmItem}
                      onViewProperties={setViewingAreaProperties}
                      isDraggingEnabled={!search && sortBy === "sort_order"}
                      start={start}
                    />
                  ))}
                </SortableContext>
              )}
            </TableBody>
          </Table>
        </DndContext>
      </div>

      {/* Mobile Card View */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-500">
        {data.map((item, index) => (
          <div key={item.id} className={cn("p-5 bg-white rounded-[24px] border transition-all shadow-sm italic", isSelected(item.id) ? "border-indigo-200 bg-indigo-50/30" : "border-slate-200/60")} onClick={() => toggleSelect(item.id)}>
            <div className="flex items-start justify-between gap-4">
              <div className="flex gap-4 min-w-0">
                <Checkbox checked={isSelected(item.id)} className="rounded-md mt-1" />
                <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                       <span className="text-[10px] font-mono text-slate-400 font-semibold">#{start + index + 1}</span>
                       <button
                         type="button"
                         disabled={(item.property_count || 0) === 0}
                         onClick={(e) => {
                           e.stopPropagation();
                           setViewingAreaProperties(item);
                         }}
                         className={cn(
                           "text-[10px] px-3 py-1 rounded-full font-semibold transition-all border shadow-xs",
                           (item.property_count || 0) > 0
                             ? "bg-emerald-50 text-emerald-700 border-emerald-100/50 cursor-pointer active:scale-95"
                             : "bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed"
                         )}
                       >
                         {item.property_count || 0} {isEn ? "Units" : "ทรัพย์"}
                       </button>
                    </div>
                   <h4 className="font-semibold text-slate-900 truncate mt-1.5 text-lg">
                     {isEn ? (item.name_en || item.name) : item.name}
                   </h4>
                   <div className="flex items-center gap-2 mt-0.5">
                     <p className="text-[11px] text-blue-600 font-semibold uppercase tracking-wider">
                       {translateLocation(item.province, isEn ? "en" : "th") || item.province}
                     </p>
                     {item.created_at && (
                       <span className="text-[10px] text-slate-400 font-medium">
                         • {isEn ? "Created" : "สร้างเมื่อ"} {new Date(item.created_at).toLocaleDateString(isEn ? "en-US" : "th-TH", { day: "numeric", month: "short", year: "2-digit" })}
                       </span>
                     )}
                   </div>
                </div>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <Button variant="outline" size="icon" className="h-10 w-10 text-blue-600 border-blue-50/50 rounded-xl shadow-xs cursor-pointer" onClick={(e) => { e.stopPropagation(); setEditingItem(item); }} title={isEn ? "Edit" : "แก้ไข"}><Pencil className="h-4 w-4" /></Button>
                <Button variant="outline" size="icon" className="h-10 w-10 text-rose-600 border-rose-50/50 rounded-xl shadow-xs cursor-pointer" onClick={(e) => { e.stopPropagation(); setDeleteConfirmItem(item); }} title={isEn ? "Delete" : "ลบ"}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {totalCount > pageSize && (
        <div className="pt-4"><PaginationControls currentPage={page} totalCount={totalCount} pageSize={pageSize} /></div>
      )}

      {/* Advanced Dialogs */}
      <PopularAreaPropertiesDialog
        area={viewingAreaProperties}
        open={!!viewingAreaProperties}
        onOpenChange={(open) => !open && setViewingAreaProperties(null)}
      />

      <EditPopularAreaDialog area={editingItem} open={!!editingItem} onOpenChange={(open) => !open && setEditingItem(null)} onSuccess={() => router.refresh()} />

      <ResponsiveDialog 
        open={!!deleteConfirmItem} 
        onOpenChange={(open) => !open && setDeleteConfirmItem(null)} 
        title={isEn ? "Delete Area Confirmation" : "ยืนยันการลบทำเล"} 
        className="md:max-w-md!"
      >
        <div className="p-8 text-center space-y-5 italic">
          <div className="mx-auto w-14 h-14 rounded-full bg-rose-50 flex items-center justify-center text-rose-600 mb-2 border border-rose-100 shadow-sm"><TriangleAlert className="h-7 w-7" /></div>
          <div>
            <h3 className="text-xl font-semibold text-slate-900">
              {isEn ? "Are you sure?" : "คุณแน่ใจหรือไม่?"}
            </h3>
            <p className="text-[13px] text-slate-500 mt-2 font-medium">
              {isEn
                ? `You are about to delete area "${deleteConfirmItem?.name_en || deleteConfirmItem?.name}". This action cannot be undone.`
                : `กำลังจะลบทำเล "${deleteConfirmItem?.name}" ข้อมูลนี้จะไม่สามารถกู้คืนได้`}
            </p>
          </div>
          <div className="flex gap-3 pt-4">
            <Button variant="outline" className="flex-1 rounded-2xl h-12 font-semibold cursor-pointer" onClick={() => setDeleteConfirmItem(null)}>
              {isEn ? "Cancel" : "ยกเลิก"}
            </Button>
            <Button className="flex-1 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl h-12 font-semibold shadow-lg shadow-rose-200 transition-all cursor-pointer" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : (isEn ? "Delete" : "ยืนยันการลบ")}
            </Button>
          </div>
        </div>
      </ResponsiveDialog>

      <ResponsiveDialog 
        open={isBulkDeleteOpen} 
        onOpenChange={(open) => !open && !isDeleting && setIsBulkDeleteOpen(false)} 
        title={isAllAcrossSelected ? (isEn ? "⚠️ Confirm Permanent System Delete" : "⚠️ ยืนยันการลบข้อมูลทั้งหมดในระบบ") : (isEn ? "Confirm Bulk Delete" : "ยืนยันการลบหลายรายการ")} 
        className="md:max-w-md"
      >
        <div className="p-8 text-center space-y-6 italic">
          <div className={cn("mx-auto w-20 h-20 rounded-[32px] flex items-center justify-center mb-2 animate-pulse border shadow-lg", isAllAcrossSelected ? "bg-rose-100 text-rose-600 border-rose-200" : "bg-amber-100 text-amber-600 border-amber-200")}><TriangleAlert className="h-10 w-10" /></div>
          <div>
            <h3 className="text-2xl font-semibold text-slate-900 tracking-tight">
              {isAllAcrossSelected 
                ? (isEn ? "Delete All Areas" : "ลบทิ้งทั้งหมด") 
                : (isEn ? "Confirm Delete Selected" : "ยืนยันการลบที่เลือก")}
            </h3>
            <p className="text-[13px] text-slate-500 mt-2 font-medium">
              {isEn
                ? `You are about to delete ${isAllAcrossSelected ? totalCount : selectedCount} areas${isAllAcrossSelected ? " across all pages" : ""}. This action is permanent and cannot be undone.`
                : `คุณกำลังจะลบทำเลจำนวน ${isAllAcrossSelected ? totalCount : selectedCount} รายการ ${isAllAcrossSelected ? "จากทุกหน้าเพจ" : ""} ข้อมูลเบสนี้จะถูกลบออกถาวรและไม่สามารถกู้คืนได้`}
            </p>
            {isAllAcrossSelected && (
              <div className="mt-4 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-[10px] font-semibold font-mono uppercase tracking-widest leading-relaxed shadow-sm">
                High Risk Admin Override Action Required
              </div>
            )}
          </div>
          <div className="flex gap-3 pt-4">
            <Button variant="outline" className="flex-1 rounded-2xl h-14 font-semibold cursor-pointer" onClick={() => setIsBulkDeleteOpen(false)} disabled={isDeleting}>
              {isEn ? "Cancel" : "ยกเลิก"}
            </Button>
            <Button className={cn("flex-1 text-white rounded-2xl h-14 font-semibold shadow-xl transition-all cursor-pointer", isAllAcrossSelected ? "bg-rose-600 hover:bg-rose-700 shadow-rose-200" : "bg-slate-900 hover:bg-black shadow-slate-200")} onClick={executeBulkDelete} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : (isEn ? "Execute Delete" : "ยืนยันลบข้อมูล")}
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </div>
  );
}

