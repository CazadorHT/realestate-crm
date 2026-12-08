"use client";
import React from "react";
import Link from "next/link";

import { Clock, CheckSquare, Square, CalendarClock, ArrowUpRight } from "lucide-react";
// Removed date-fns imports to reduce bundle size. Using native Intl API instead.
import { formatPrice, getOfficePrice } from "@/lib/property-utils";
import { shortTermBadgeLabel } from "@/features/properties/labels";
import type { PropertyCardProps } from "../PropertyCard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getEffectivePrice } from "@/lib/property-hardened-utils";
import { FaAirbnb } from "react-icons/fa6";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function PropertyCardFooter({
  property,
  variant = "default",
  isInCompare = false,
  onCompareClick,
}: {
  property: PropertyCardProps;
  variant?: "default" | "minimal";
  isInCompare?: boolean;
  onCompareClick?: (e: React.MouseEvent) => void;
}) {
  const { t, language, langPrefix } = useLanguage();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const prices = getEffectivePrice(property);

  const formatContractDuration = (months: number) => {
    const monthsText = `${months} ${t("common.months_short")}`;
    if (months >= 12 && months % 12 === 0) {
      const years = months / 12;
      return `${years} ${t("common.year")} (${monthsText})`;
    }
    return monthsText;
  };

  const renderMarketInsightBadge = (extraClass = "") => {
    if (!property.market_discount_pct || property.market_discount_pct < 10) return null;
    const ins = property.market_insight;
    const areaLabel =
      language === "en"
        ? property.popular_area_en || property.popular_area || "this area"
        : language === "cn"
          ? (property as any).popular_area_cn || property.popular_area_en || "该区域"
          : language === "ru"
            ? (property as any).popular_area_ru || property.popular_area_en || "этого района"
            : property.popular_area || "ย่านนี้";
    const scopeLabel = ins
      ? ins.scope === "project"
        ? language === "en"
          ? "project avg"
          : language === "cn"
            ? "同项目均价"
            : language === "ru"
              ? "средней по проекту"
              : "เฉลี่ยโครงการเดียวกัน"
        : language === "en"
          ? `${areaLabel} avg`
          : language === "cn"
            ? `${areaLabel}区域均价`
            : language === "ru"
              ? `средней по району`
              : `เฉลี่ยย่าน${areaLabel}`
      : "";
    const unitSuffix = language === "en" ? "/sqm" : language === "cn" ? "/㎡" : language === "ru" ? "/м²" : "/ตร.ม.";

    const benchmarkHref = (() => {
      if (!ins) return null;
      const listingParam = ins.isRent ? "RENT" : "SALE";
      if (ins.scope === "project") {
        const projSlug = property.projects?.slug || property.project_slug;
        if (projSlug) return `${langPrefix || ""}/projects/${projSlug}`;
        const projName = property.projects?.name_en || property.projects?.name_th || property.project_name_en || property.project_name;
        if (projName) {
          const p = new URLSearchParams({ keyword: projName, listing_type: listingParam, sort: "PRICE_ASC" });
          return `${langPrefix || ""}/properties?${p.toString()}`;
        }
      }
      const p = new URLSearchParams();
      if (property.popular_area) p.set("popular_area", property.popular_area);
      if (property.property_type) p.set("property_type", property.property_type);
      p.set("listing_type", listingParam);
      p.set("sort", "PRICE_ASC");
      return `${langPrefix || ""}/properties?${p.toString()}`;
    })();

    const badge = (
      <span
        className={`inline-flex items-center gap-0.5 text-[9.5px] md:text-[10.5px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-1.5 py-0.5 rounded-full whitespace-nowrap cursor-pointer transition-colors ${extraClass}`}
      >
        💎{" "}
        {language === "en"
          ? `${property.market_discount_pct}% Below Mkt`
          : language === "cn"
            ? `低于均价 ${property.market_discount_pct}%`
            : language === "ru"
              ? `-${property.market_discount_pct}% от рынка`
              : `ถูกกว่าตลาด ${property.market_discount_pct}%`}
      </span>
    );

    if (!ins) return badge;

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {benchmarkHref ? (
            <Link
              href={benchmarkHref}
              prefetch={false}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex"
            >
              {badge}
            </Link>
          ) : (
            badge
          )}
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="bg-white text-slate-800 border border-emerald-200/90 px-3.5 py-2.5 text-[11px] leading-relaxed max-w-[260px] shadow-lg rounded-xl"
        >
          <div className="flex items-center flex-wrap gap-1.5 font-bold text-emerald-700 mb-1.5">
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold leading-none ${
                ins.isRent
                  ? "bg-teal-100 text-teal-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {language === "en"
                ? ins.isRent ? "Rent" : "Sale"
                : language === "cn"
                  ? ins.isRent ? "租" : "售"
                  : language === "ru"
                    ? ins.isRent ? "Аренда" : "Продажа"
                    : ins.isRent ? "ค่าเช่า" : "ราคาขาย"}
            </span>
            <span>
              {language === "en"
                ? `${ins.pct}% below ${scopeLabel}`
                : language === "cn"
                  ? `比${scopeLabel}低 ${ins.pct}%`
                  : language === "ru"
                    ? `на ${ins.pct}% ниже ${scopeLabel}`
                    : `ถูกกว่า ${scopeLabel} ${ins.pct}%`}
            </span>
          </div>
          <div className="text-slate-600 space-y-0.5">
            <div>
              {language === "en"
                ? "This unit: "
                : language === "cn"
                  ? "本房源："
                  : language === "ru"
                    ? "Этот объект: "
                    : "ห้องนี้: "}
              <span className="font-bold text-slate-900">
                ฿{ins.unitRate.toLocaleString()}{unitSuffix}
              </span>
            </div>
            <div>
              {language === "en"
                ? `Benchmark (${ins.sampleSize} units): `
                : language === "cn"
                  ? `参考均价 (${ins.sampleSize}套)：`
                  : language === "ru"
                    ? `Средняя (${ins.sampleSize} шт.): `
                    : `ค่าเฉลี่ย (${ins.sampleSize} ยูนิต): `}
              <span className="font-semibold text-slate-700">
                ฿{ins.benchmarkRate.toLocaleString()}{unitSuffix}
              </span>
            </div>
          </div>
          {ins.isRent && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] text-slate-400">
              {language === "en"
                ? "*Based on 1-year lease rate"
                : language === "cn"
                  ? "*按1年租期价格计算"
                  : language === "ru"
                    ? "*По ставке годового контракта"
                    : "*คำนวณจากเรทสัญญาเช่า 1 ปี"}
            </div>
          )}
          {benchmarkHref && (
            <Link
              href={benchmarkHref}
              prefetch={false}
              onClick={(e) => e.stopPropagation()}
              className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              <span>
                {language === "en"
                  ? `View all ${ins.sampleSize} compared units`
                  : language === "cn"
                    ? `查看全部 ${ins.sampleSize} 套对比房源`
                    : language === "ru"
                      ? `Смотреть все ${ins.sampleSize} объектов`
                      : `ดูทั้ง ${ins.sampleSize} ยูนิตที่เทียบ`}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          )}
        </TooltipContent>
      </Tooltip>
    );
  };

  if (variant === "minimal") {
    return (
      <div className="px-3 sm:px-4 py-3 border-t border-slate-100 bg-white flex flex-col gap-3 rounded-b-2xl sm:rounded-b-2xl md:rounded-b-3xl">
        {/* Price Section */}
        <div className="flex items-start justify-between">
          {/* Sale Column */}
          {property.listing_type !== "RENT" && (
            <div className="flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter mb-0.5">
                {t("common.sale")}
              </span>
              <div className="text-xl font-extrabold text-[#1B263B]">
                {prices.salePrice > 0
                  ? formatPrice(prices.salePrice, language)
                  : t("common.contact_for_price")}
              </div>
            </div>
          )}

          {/* Rent Column */}
          {property.listing_type !== "SALE" && (
            <div className={`flex flex-col ${property.listing_type === "SALE_AND_RENT" ? "text-right" : "text-left"}`}>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter mb-0.5">
                {t("common.rent")}
              </span>
              <div className="text-xl sm:text-xl font-extrabold text-[#1B263B] flex items-baseline gap-1">
                {prices.rentalPrice > 0 ? (
                  <>
                    {formatPrice(prices.rentalPrice, language)}
                    <span className="text-[10px] text-slate-400 font-medium ml-0.5">
                      {t("common.per_month_short")}
                    </span>
                  </>
                ) : (
                  t("common.contact_for_price")
                )}
                {property.listing_type !== "SALE_AND_RENT" && property.allow_airbnb && property.airbnb_daily_price && (
                  <span className="flex items-center gap-1 text-[11px] text-[#FF5A5F] font-extrabold ml-1 sm:ml-2">
                    <span className="text-slate-300 font-normal mr-1">•</span>
                    <FaAirbnb className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {formatPrice(property.airbnb_daily_price, language)}{t("common.per_day_short")}
                    </span>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Info Row */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-50">
          {/* Contract */}
          {(property.listing_type === "RENT" ||
            property.listing_type === "SALE_AND_RENT") &&
            property.min_contract_months && (
              property.min_contract_months > 0 && property.min_contract_months <= 6 ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200/80 px-2 py-0.5 rounded-full whitespace-nowrap">
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  <span>
                    {shortTermBadgeLabel(
                      property.min_contract_months,
                      language === "cn" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th",
                    )}
                  </span>
                </span>
              ) : (
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-medium">
                  <div className="w-1 h-1 rounded-full bg-slate-300" />
                  <span>
                    {t("common.contract")} {formatContractDuration(property.min_contract_months)}
                  </span>
                </div>
              )
            )}

          {/* Market Price Insight Badge (RAM-computed: >= 10% below project/area avg) */}
          {renderMarketInsightBadge()}

          {/* Airbnb Daily Price */}
          {property.listing_type === "SALE_AND_RENT" && property.allow_airbnb && property.airbnb_daily_price && (
            <div className="flex items-center gap-1 text-[10px] text-[#FF5A5F] font-bold">
              <FaAirbnb className="w-3.5 h-3.5 shrink-0" />
              <span>
                {formatPrice(property.airbnb_daily_price, language)}{t("common.per_day_short")}
              </span>
            </div>
          )}

          {/* Date */}
          <div className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
            <Clock className="w-3 h-3" />
            <span className="">
              {mounted && property.updated_at
                ? getRelativeDateString(property.updated_at, language)
                : "-"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-auto sm:h-auto md:h-28 px-3 sm:px-3.5 md:px-4 py-2 sm:py-2.5 md:py-3 border-t border-slate-200 bg-white/60 flex flex-col justify-between gap-1 sm:gap-1.5 md:gap-2 rounded-b-2xl sm:rounded-b-2xl md:rounded-b-3xl">
      <div className="min-w-0">
        {property.listing_type === "SALE_AND_RENT" ? (
          <div className="flex w-full items-stretch divide-x divide-slate-200">
            {/* SALE PRICE BLOCK */}
            <div className="flex-1 flex flex-col pr-2 md:pr-3 min-w-0">
              <span className="text-[10px] sm:text-[11px] md:text-xs font-bold uppercase tracking-tight mb-0.5">
                {t("common.sale")}
              </span>
              {prices.hasSaleDiscount ? (
                <div className="flex flex-col">
                  <div className="text-xl font-bold text-rose-600">
                    {formatPrice(prices.salePrice, language)}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 font-semibold line-through decoration-slate-500/70">
                      {formatPrice(prices.originalPrice, language)}
                    </span>
                    <span className="text-xs font-semibold bg-rose-50 text-rose-600 border border-rose-100 px-1 rounded-sm">
                      -{prices.saleDiscountPercent}%
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-xl font-bold text-slate-900">
                  {prices.salePrice > 0
                    ? formatPrice(prices.salePrice, language)
                    : t("common.contact_for_price")}
                </div>
              )}
            </div>

            {/* RENT PRICE BLOCK */}
            <div className="flex-1 flex flex-col pl-2 md:pl-3 min-w-0">
              <span className="text-[10px] md:text-xs font-bold uppercase tracking-tight mb-0.5">
                {t("common.rent")}
              </span>
              {prices.hasRentalDiscount ? (
                <div className="flex flex-col">
                  <div className="text-xl font-bold text-rose-600">
                    {formatPrice(prices.rentalPrice, language)}
                    <span className="text-[10px] text-slate-500 font-normal ml-0.5">
                      {t("common.per_month_short")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 font-semibold line-through decoration-slate-500/70">
                      {formatPrice(prices.originalRentalPrice, language)}
                    </span>
                    <span className="text-xs font-semibold bg-orange-50 text-orange-600 border border-orange-100 px-1 rounded-sm">
                      -{prices.rentalDiscountPercent}%
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-baseline">
                  <div className="text-xl font-bold text-slate-900">
                    {prices.rentalPrice > 0
                      ? formatPrice(prices.rentalPrice, language)
                      : t("common.contact_for_price")}
                    <span className="text-[10px] text-slate-400 font-normal ml-0.5">
                      {t("common.per_month_short")}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between w-full">
            {/* Left Column: Rent / Sale Price */}
            <div className="flex flex-col min-w-0">
              <div className="text-[10px] md:text-xs text-slate-900 uppercase tracking-tight font-bold mb-0.5">
                {property.listing_type === "RENT"
                  ? t("common.rent_price")
                  : t("common.sale_price")}
              </div>
              <div className="text-xl font-bold text-[#1B263B] flex flex-wrap items-baseline gap-1 md:gap-2">
                {(property.listing_type === "SALE" && prices.hasSaleDiscount) || 
                 (property.listing_type === "RENT" && prices.hasRentalDiscount) ? (
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 font-extrabold line-through decoration-slate-500/80">
                        {formatPrice(
                          property.listing_type === "SALE" ? prices.originalPrice : prices.originalRentalPrice,
                          language,
                        )}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-bold text-rose-600">
                        {formatPrice(
                          property.listing_type === "SALE" ? prices.salePrice : prices.rentalPrice,
                          language,
                        )}
                      </span>
                      {property.listing_type === "RENT" && (
                        <span className="text-[10px] md:text-xs text-slate-500 font-normal">
                          {t("common.per_month_short")}
                        </span>
                      )}
                      <span className="text-xs font-bold bg-rose-50 text-rose-600 border border-rose-100 px-1.5 py-0.5 rounded-md ml-1 align-middle self-center">
                        -{property.listing_type === "SALE" ? prices.saleDiscountPercent : prices.rentalDiscountPercent}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    {property.listing_type === "SALE" 
                      ? (prices.salePrice > 0 ? formatPrice(prices.salePrice, language) : t("common.contact_for_price"))
                      : (prices.rentalPrice > 0 ? formatPrice(prices.rentalPrice, language) : t("common.contact_for_price"))
                    }
                    {property.listing_type === "RENT" && (
                      <span className="text-[10px] md:text-xs text-slate-500 font-normal">
                        {t("common.per_month_short")}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Right Column: Airbnb Daily Price */}
            {property.allow_airbnb && property.airbnb_daily_price && (
              <div className="flex flex-col text-right shrink-0 pl-2">
                <div className="text-[10px] md:text-xs text-[#FF5A5F] uppercase tracking-tight font-extrabold flex items-center justify-end gap-1 mb-0.5">
                  <FaAirbnb className="w-4 h-4 shrink-0 text-[#FF5A5F]" />
                  <span>Airbnb</span>
                </div>
                <div className="text-xl font-extrabold text-[#FF5A5F] flex items-baseline justify-end gap-0.5">
                  {formatPrice(property.airbnb_daily_price, language)}
                  <span className="text-[10px] md:text-xs text-slate-500 font-normal">
                    {t("common.per_day_short")}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        {/* Min Contract Display (Left) */}
        {(property.listing_type === "RENT" ||
          property.listing_type === "SALE_AND_RENT") &&
          property.min_contract_months && (
            property.min_contract_months > 0 && property.min_contract_months <= 6 ? (
              <span className="inline-flex items-center gap-1 text-[10px] md:text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200/80 px-2 py-0.5 rounded-full whitespace-nowrap">
                <CalendarClock className="w-3 h-3 shrink-0" />
                <span>
                  {shortTermBadgeLabel(
                    property.min_contract_months,
                    language === "cn" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th",
                  )}
                </span>
              </span>
            ) : (
              <div className="flex items-center gap-1 text-[9px] md:text-[11px] text-slate-400 font-semibold italic">
                <div className="w-1 h-1 rounded-full bg-emerald-300" />
                {t("common.contract")} {formatContractDuration(property.min_contract_months)}
              </div>
            )
          )}

        {/* Market Price Insight Badge */}
        {renderMarketInsightBadge("ml-1.5")}

        {/* Airbnb Daily Price */}
        {property.listing_type === "SALE_AND_RENT" && property.allow_airbnb && property.airbnb_daily_price && (
          <div className="flex items-center gap-1 text-[9px] md:text-[11px] text-[#FF5A5F] font-bold">
            <FaAirbnb className="w-3.5 h-3.5 shrink-0" />
            <span>
              {formatPrice(property.airbnb_daily_price, language)}{t("common.per_day_short")}
            </span>
          </div>
        )}
          

        {/* Timestamp Display (Right) */}
        <div className="text-[10px] md:text-[11px] text-stone-400 italic flex items-center ml-auto">
          {property.bumped_at || property.created_at ? (
            (() => {
              const bumpedMs = property.bumped_at ? new Date(property.bumped_at).getTime() : 0;
              const createdMs = property.created_at ? new Date(property.created_at).getTime() : 0;
              const isBumped =
                bumpedMs > 0 &&
                createdMs > 0 &&
                bumpedMs - createdMs > 60 * 60 * 1000;
              const dateStr = property.bumped_at || property.created_at;
              const updatedPrefix =
                language === "th"
                  ? "อัปเดต "
                  : language === "cn"
                    ? "更新 "
                    : language === "ru"
                      ? "Обн. "
                      : "Updated ";
              return (
                <>
                  <Clock className="h-3 w-3 mr-1 shrink-0" />
                  <span className="text-slate-400 font-normal">
                    {mounted
                      ? `${isBumped ? updatedPrefix : ""}${getRelativeDateString(dateStr, language)}`
                      : ""}
                  </span>
                </>
              );
            })()
          ) : null}
        </div>
      </div>
    </div>
  );
}

// Helpers
function getRelativeDateString(dateStr: string, lang: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  
  if (isNaN(diffMs) || diffMs < 0) {
    return "-";
  }

  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (lang === "th") {
    if (diffMins < 1) return "เมื่อสักครู่";
    if (diffMins < 60) return `${diffMins} นาทีที่แล้ว`;
    if (diffHours < 24) return `${diffHours} ชม. ที่แล้ว`;
    if (diffDays <= 3) return `${diffDays} วันที่แล้ว`;
    return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short" }).format(date);
  }

  if (lang === "cn") {
    if (diffMins < 1) return "刚刚";
    if (diffMins < 60) return `${diffMins} 分钟前`;
    if (diffHours < 24) return `${diffHours} 小时前`;
    if (diffDays <= 3) return `${diffDays} 天前`;
    return new Intl.DateTimeFormat("zh-CN", { day: "numeric", month: "short" }).format(date);
  }

  if (lang === "ru") {
    if (diffMins < 1) return "только что";
    if (diffMins < 60) return `${diffMins} мин. назад`;
    if (diffHours < 24) return `${diffHours} ч. назад`;
    if (diffDays <= 3) return `${diffDays} дн. назад`;
    return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
  }

  // English fallback
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m. ago`;
  if (diffHours < 24) return `${diffHours}h. ago`;
  if (diffDays <= 2) return `${diffDays}d. ago`;
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short" }).format(date);
}
