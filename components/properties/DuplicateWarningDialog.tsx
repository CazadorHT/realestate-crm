"use client";

import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  BedDouble,
  Bath,
  Maximize2,
  LandPlot,
  Building2,
  UserCheck,
  ExternalLink,
  Calendar,
  ImageOff,
  CheckCircle2,
  GitCompareArrows,
} from "lucide-react";
import type { DuplicateMatch } from "@/lib/duplicate-detection";

interface DuplicateWarningDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matches: DuplicateMatch[];
  onConfirm: () => void;
  onCancel: () => void;
}

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: "เปิดขาย/เช่า", className: "bg-emerald-100 text-emerald-700" },
  DRAFT: { label: "ร่าง", className: "bg-slate-100 text-slate-700" },
  RESERVED: { label: "จองแล้ว", className: "bg-amber-100 text-amber-700" },
  UNDER_OFFER: { label: "ติดจอง", className: "bg-amber-100 text-amber-700" },
  SOLD: { label: "ขายแล้ว", className: "bg-red-100 text-red-700" },
  RENTED: { label: "เช่าแล้ว", className: "bg-blue-100 text-blue-700" },
  ARCHIVED: { label: "เก็บถาวร", className: "bg-slate-200 text-slate-600" },
};

function formatPrice(val?: number | null): string | null {
  if (!val || val <= 0) return null;
  if (val >= 1_000_000) {
    const millions = val / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(2).replace(/\.?0+$/, "")} ลบ.`;
  }
  return `฿${val.toLocaleString("th-TH")}`;
}

function formatDate(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString("th-TH", {
      day: "numeric",
      month: "short",
      year: "2-digit",
    });
  } catch {
    return null;
  }
}

export function DuplicateWarningDialog({
  open,
  onOpenChange,
  matches,
  onConfirm,
  onCancel,
}: DuplicateWarningDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <div className="flex items-center gap-2 text-orange-600">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          พบทรัพย์ที่คล้ายกันในระบบ ({matches.length} รายการ)
        </div>
      }
      description="ทรัพย์นี้อาจเคยลงประกาศไว้แล้ว (เช่น เจ้าของฝากหลายเอเจนต์ หรือต่างแค่ราคาเช่า) กรุณาตรวจสอบรูปและสเปกก่อนยืนยัน"
      footer={
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:justify-end">
          <Button
            variant="outline"
            onClick={onCancel}
            className="w-full sm:w-auto h-11"
          >
            ยกเลิกและกลับไปตรวจสอบ
          </Button>
          <Button
            onClick={onConfirm}
            variant="default"
            className="w-full sm:w-auto h-11 bg-slate-900 hover:bg-slate-800"
          >
            ยืนยันว่าเป็นคนละหลัง สร้างประกาศใหม่
          </Button>
        </div>
      }
      className="max-w-3xl"
    >
      <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
        {matches.map((match) => {
          const salePrice = formatPrice(match.price);
          const rentPrice = formatPrice(match.rental_price);
          const statusInfo = match.status ? STATUS_LABELS[match.status] : null;
          const createdLabel = formatDate(match.created_at);

          return (
            <div
              key={match.id}
              className="p-3.5 border rounded-xl bg-muted/40 hover:bg-muted/60 transition-colors flex flex-col sm:flex-row gap-3.5"
            >
              {/* Cover Thumbnail */}
              <div className="w-full sm:w-32 h-36 sm:h-28 rounded-lg overflow-hidden bg-slate-200 shrink-0 relative">
                {match.main_image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={match.main_image}
                    alt={match.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <ImageOff className="h-6 w-6" />
                  </div>
                )}
                <span
                  className={`absolute top-1.5 left-1.5 text-[11px] font-bold px-2 py-0.5 rounded-md shadow-xs ${
                    match.matchScore >= 85
                      ? "bg-red-600 text-white"
                      : match.matchScore >= 75
                        ? "bg-orange-500 text-white"
                        : "bg-amber-400 text-slate-900"
                  }`}
                >
                  คล้าย {match.matchScore}%
                </span>
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-sm line-clamp-1">
                      {match.title}
                    </h4>
                    <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                      {match.project_name ? `${match.project_name} • ` : ""}
                      {match.address || "ไม่ระบุที่อยู่"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {statusInfo && (
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusInfo.className}`}
                      >
                        {statusInfo.label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Prices & Specs */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  {salePrice && (
                    <span className="font-bold text-slate-900">
                      ขาย {salePrice}
                    </span>
                  )}
                  {rentPrice && (
                    <span className="font-bold text-blue-700">
                      เช่า {rentPrice}/ด.
                    </span>
                  )}
                  {match.bedrooms != null && match.bedrooms > 0 && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <BedDouble className="h-3.5 w-3.5" />
                      {match.bedrooms}
                    </span>
                  )}
                  {match.bathrooms != null && match.bathrooms > 0 && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Bath className="h-3.5 w-3.5" />
                      {match.bathrooms}
                    </span>
                  )}
                  {match.size_sqm != null && match.size_sqm > 0 && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Maximize2 className="h-3.5 w-3.5" />
                      {match.size_sqm} ตร.ม.
                    </span>
                  )}
                  {match.land_size_sqwah != null && match.land_size_sqwah > 0 && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <LandPlot className="h-3.5 w-3.5" />
                      {match.land_size_sqwah} ตร.ว.
                    </span>
                  )}
                  {match.floor != null && match.floor > 0 && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Building2 className="h-3.5 w-3.5" />
                      ชั้น {match.floor}
                    </span>
                  )}
                </div>

                {/* Owner & Date */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {match.owner_name && (
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="h-3 w-3" />
                      เจ้าของ: <strong className="text-foreground">{match.owner_name}</strong>
                    </span>
                  )}
                  {match.differentOwner && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">
                      เจ้าของคนละคน (อาจฝากหลายเอเจนต์)
                    </span>
                  )}
                  {createdLabel && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      ลงเมื่อ {createdLabel}
                    </span>
                  )}
                </div>

                {/* Match Reasons & Differences + Action Link */}
                <div className="space-y-2 pt-1 border-t border-slate-200/70">
                  {/* จุดที่เหมือนกัน */}
                  {match.matchReasons.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>จุดที่เหมือนกัน</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {match.matchReasons.map((reason, i) => (
                          <span
                            key={i}
                            className="text-[11px] bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-md border border-emerald-200/80"
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* จุดที่แตกต่าง */}
                  {match.differences && match.differences.length > 0 ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                        <GitCompareArrows className="h-3 w-3 shrink-0" />
                        <span>จุดที่แตกต่าง (ทรัพย์ใหม่ vs ประกาศเดิม)</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {match.differences.map((diff, i) => {
                          const existingText =
                            diff.field === "owner" && match.owner_name
                              ? match.owner_name
                              : diff.existingValue;
                          return (
                            <span
                              key={`${diff.field}-${i}`}
                              className="text-[11px] bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200"
                            >
                              <strong className="font-semibold">{diff.label}:</strong>{" "}
                              <span className="text-blue-700 font-medium">{diff.incomingValue}</span>
                              <span className="mx-1 text-amber-600/80">→ เดิม</span>
                              <span className="text-slate-700">{existingText}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-md">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>ข้อมูลหลักเหมือนกันทุกจุด (มีโอกาสเป็นทรัพย์ซ้ำสูงมาก)</span>
                    </div>
                  )}

                  <div className="flex justify-end pt-0.5">
                    <a
                      href={`/protected/properties/${match.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline shrink-0"
                    >
                      เปิดดูประกาศเดิม
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </ResponsiveDialog>
  );
}
