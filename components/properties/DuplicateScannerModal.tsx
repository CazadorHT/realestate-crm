"use client";

import * as React from "react";
import {
  ScanSearch,
  AlertTriangle,
  ExternalLink,
  BedDouble,
  Bath,
  Maximize2,
  LandPlot,
  Building2,
  UserCheck,
  Calendar,
  ImageOff,
  Loader2,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { useLanguage } from "@/components/providers/LanguageProvider";
import {
  scanDuplicatePropertiesAction,
  type DuplicateScanResult,
} from "@/features/properties/check-duplicate";
import type { DuplicateCandidate } from "@/lib/duplicate-detection";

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

function PropertySideCard({
  item,
  label,
}: {
  item: DuplicateCandidate & { address: string };
  label: string;
}) {
  const salePrice = formatPrice(item.price);
  const rentPrice = formatPrice(item.rental_price);
  const statusInfo = item.status ? STATUS_LABELS[item.status] : null;
  const createdLabel = formatDate(item.created_at);

  return (
    <div className="flex-1 min-w-0 rounded-xl border bg-background p-3 space-y-2.5">
      <div className="flex gap-3">
        <div className="w-24 h-20 rounded-lg overflow-hidden bg-slate-100 shrink-0 relative">
          {item.main_image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.main_image}
              alt={item.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-slate-400">
              <ImageOff className="h-5 w-5" />
            </div>
          )}
          <span className="absolute top-1 left-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900/75 text-white">
            {label}
          </span>
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-start justify-between gap-1.5">
            <h5 className="font-semibold text-xs sm:text-sm line-clamp-2 leading-snug">
              {item.title}
            </h5>
            {statusInfo && (
              <span
                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${statusInfo.className}`}
              >
                {statusInfo.label}
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground line-clamp-1">
            {item.project_name ? `${item.project_name} • ` : ""}
            {item.address || "ไม่ระบุที่อยู่"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
        {salePrice && (
          <span className="font-bold text-slate-900">ขาย {salePrice}</span>
        )}
        {rentPrice && (
          <span className="font-bold text-blue-700">เช่า {rentPrice}/ด.</span>
        )}
        {item.bedrooms != null && item.bedrooms > 0 && (
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <BedDouble className="h-3 w-3" /> {item.bedrooms}
          </span>
        )}
        {item.bathrooms != null && item.bathrooms > 0 && (
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <Bath className="h-3 w-3" /> {item.bathrooms}
          </span>
        )}
        {item.size_sqm != null && item.size_sqm > 0 && (
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <Maximize2 className="h-3 w-3" /> {item.size_sqm} ตร.ม.
          </span>
        )}
        {item.land_size_sqwah != null && item.land_size_sqwah > 0 && (
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <LandPlot className="h-3 w-3" /> {item.land_size_sqwah} ตร.ว.
          </span>
        )}
        {item.floor != null && item.floor > 0 && (
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <Building2 className="h-3 w-3" /> ชั้น {item.floor}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          {item.owner_name && (
            <span className="inline-flex items-center gap-1">
              <UserCheck className="h-3 w-3" />
              {item.owner_name}
            </span>
          )}
          {createdLabel && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {createdLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`/protected/properties/${item.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
          >
            ดูรายละเอียด
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={`/protected/properties/${item.id}/edit`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 hover:underline"
          >
            แก้ไข
          </a>
        </div>
      </div>
    </div>
  );
}

export function DuplicateScannerModal() {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [minScore, setMinScore] = React.useState<number>(70);
  const [result, setResult] = React.useState<DuplicateScanResult | null>(null);

  const runScan = React.useCallback(async (scoreThreshold: number) => {
    setLoading(true);
    try {
      const data = await scanDuplicatePropertiesAction({
        minScore: scoreThreshold,
      });
      setResult(data);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOpen = () => {
    setOpen(true);
    if (!result) {
      void runScan(minScore);
    }
  };

  const handleChangeScore = (score: number) => {
    setMinScore(score);
    void runScan(score);
  };

  return (
    <>
      <Button
        type="button"
        size="lg"
        variant="secondary"
        onClick={handleOpen}
        className="bg-white/15 text-white hover:bg-white/25 border border-white/25 backdrop-blur-md shadow-md transition-all duration-200 font-semibold h-11 md:h-12 rounded-xl cursor-pointer"
      >
        <ScanSearch className="h-4 w-4 md:h-5 md:w-5 mr-2" />
        {isEn ? "Check Duplicates" : "ตรวจทรัพย์ซ้ำ"}
      </Button>

      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title={
          <div className="flex items-center gap-2 text-slate-900">
            <ScanSearch className="h-5 w-5 text-indigo-600" />
            {isEn ? "Duplicate Property Scanner" : "สแกนหาทรัพย์ที่คล้ายกันในระบบ"}
          </div>
        }
        description={
          isEn
            ? "Detects listings with matching project, size, land area, and price — even across different owners or provinces."
            : "ตรวจหาประกาศที่อาจเป็นทรัพย์เดียวกันจากโครงการ ขนาดพื้นที่ ขนาดที่ดิน และราคา แม้เจ้าของคนละคนหรือลงคนละจังหวัด"
        }
        className="max-w-4xl"
      >
        <div className="space-y-4">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground mr-1">ความคล้ายขั้นต่ำ:</span>
              {[70, 80, 90].map((s) => (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  variant={minScore === s ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  disabled={loading}
                  onClick={() => handleChangeScore(s)}
                >
                  ≥ {s}%
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              {result && !loading && (
                <span className="text-xs text-muted-foreground">
                  สแกนแล้ว <strong>{result.totalScanned}</strong> รายการ • พบ{" "}
                  <strong className={result.pairs.length > 0 ? "text-orange-600" : "text-emerald-600"}>
                    {result.pairs.length}
                  </strong>{" "}
                  คู่
                </span>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                disabled={loading}
                onClick={() => void runScan(minScore)}
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
                สแกนใหม่
              </Button>
            </div>
          </div>

          {/* Body */}
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="text-sm">กำลังเปรียบเทียบโครงการ ขนาดพื้นที่ และราคาของทรัพย์ทั้งหมด...</p>
            </div>
          ) : result?.error ? (
            <div className="py-10 text-center text-sm text-red-600">
              {result.error}
            </div>
          ) : !result || result.pairs.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-500" />
              <p className="font-semibold text-sm text-slate-900">
                ไม่พบคู่ทรัพย์ที่คล้ายกันเกิน {minScore}%
              </p>
              <p className="text-xs text-muted-foreground">
                ลองลดเกณฑ์ความคล้ายเป็น 70% เพื่อตรวจสอบทรัพย์ที่อาจคล้ายกันเพิ่มเติม
              </p>
            </div>
          ) : (
            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {result.pairs.map((pair, idx) => (
                <div
                  key={`${pair.propertyA.id}-${pair.propertyB.id}`}
                  className="rounded-xl border bg-muted/30 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        คู่ที่ {idx + 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full ${
                          pair.matchScore >= 85
                            ? "bg-red-100 text-red-700"
                            : pair.matchScore >= 75
                              ? "bg-orange-100 text-orange-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        คล้ายกัน {pair.matchScore}%
                      </span>
                      {pair.differentOwner && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                          เจ้าของคนละคน
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {pair.matchReasons.map((reason, rIdx) => (
                        <span
                          key={rIdx}
                          className="text-[11px] bg-background px-2 py-0.5 rounded border text-slate-700"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col md:flex-row gap-3">
                    <PropertySideCard item={pair.propertyA} label="ประกาศ 1" />
                    <PropertySideCard item={pair.propertyB} label="ประกาศ 2" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ResponsiveDialog>
    </>
  );
}
