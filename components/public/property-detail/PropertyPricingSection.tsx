"use client";

import * as React from "react";
import { CalendarDays, Calculator, TrendingUp } from "lucide-react";
import { FaAirbnb, FaLine, FaWhatsapp } from "react-icons/fa6";
import { parseAirbnbMinContract } from "@/lib/property-utils";
import { siteConfig } from "@/lib/site-config";

interface PropertyPricingSectionProps {
  property: any;
  language: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  officePrice: any;
}

export function PropertyPricingSection({
  property,
  language,
  t,
  officePrice,
}: PropertyPricingSectionProps) {
  const formatPrice = (val: number | null) =>
    val
      ? `฿ ${new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(val)}`
      : "-";

  const renderPriceBlock = (
    price: number | null,
    originalPrice: number | null,
    label: string,
    isRent: boolean,
  ) => {
    const effectivePrice =
      officePrice?.isCalculated &&
      ((isRent && officePrice.sqmPrice === property.rent_price_per_sqm) ||
        (!isRent && officePrice.sqmPrice === property.price_per_sqm))
        ? officePrice.totalPrice
        : price;

    const displayPrice = effectivePrice ?? originalPrice;

    if (
      displayPrice === null ||
      displayPrice === undefined ||
      displayPrice === 0
    ) {
      return (
        <div className="flex flex-col items-end gap-1">
          {label && (
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-0.5">{label}</span>
          )}
          <span className="text-xl md:text-2xl font-semibold text-blue-600">
            {isRent ? t("property.inquiry_rent") : t("property.inquiry_price")}
          </span>
        </div>
      );
    }

    const hasDiscount =
      price !== null && originalPrice !== null && originalPrice > price;

    if (hasDiscount) {
      const discountPercent = Math.round(
        ((originalPrice! - price!) / originalPrice!) * 100,
      );

      return (
        <div className="flex flex-col items-end gap-1">
          {label && (
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
              {label}
            </span>
          )}
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-400 line-through">
              {formatPrice(originalPrice)}
            </span>
            <span className="text-xs font-bold text-white bg-red-500 px-2 py-0.5 rounded-md">
              -{discountPercent}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xl md:text-2xl font-bold text-rose-600">
              {formatPrice(price)}
              {isRent && (
                <span className="text-sm font-normal text-slate-500">
                  /{t("common.month")}
                </span>
              )}
            </span>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-end gap-0.5">
        {label && (
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
            {label}
          </span>
        )}
        <div className="flex items-baseline gap-2">
          <span className="text-xl md:text-2xl font-bold text-slate-900">
            {formatPrice(displayPrice)}
            {isRent && (
              <span className="text-sm font-normal text-slate-500">
                /{t("common.month")}
              </span>
            )}
          </span>
        </div>
        {officePrice?.isCalculated && (
          <span className="text-[10px] text-slate-400 font-medium">
            (฿ {officePrice.sqmPrice?.toLocaleString()} / {t("common.sqm")})
          </span>
        )}
      </div>
    );
  };

    const renderMinContract = () => {
      if (!property.min_contract_months) return null;
      const months = property.min_contract_months;
      const isYearDivisible = months >= 12 && months % 12 === 0;

      return (
        <div className="text-sm text-slate-500 mt-1 flex items-center gap-1.5 justify-end">
          <CalendarDays className="w-3.5 h-3.5 text-blue-500" />
          <span>
            {t("property.min_contract")}{" "}
            <strong className="text-slate-900">
              {isYearDivisible ? (
                <>
                  {months / 12} {t("common.year")}{" "}
                  <span className="text-slate-500 font-normal">
                    ({months} {t("common.month")})
                  </span>
                </>
              ) : (
                <>
                  {months} {t("common.month")}
                </>
              )}
            </strong>
          </span>
        </div>
      );
    };

    return (
      <div className="bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-4 lg:mt-4 items-end lg:items-end lg:w-[350px] w-full">
        <div className="flex flex-col items-end gap-2">
          {(() => {
            if (property.listing_type === "SALE_AND_RENT") {
              return (
                <div className="flex flex-col gap-3 w-full items-end">
                  {renderPriceBlock(
                    property.price,
                    property.original_price,
                    t("common.sale_price"),
                    false,
                  )}
                  <div className="w-full border-t border-slate-200 my-1" />
                  <div className="flex flex-col items-end w-full">
                    {renderPriceBlock(
                      property.rental_price,
                      property.original_rental_price,
                      t("common.rent_price"),
                      true,
                    )}
                    {renderMinContract()}
                  </div>
                </div>
              );
            }

            if (property.listing_type === "RENT") {
              return (
                <div className="flex flex-col items-end w-full">
                  {renderPriceBlock(
                    property.rental_price,
                    property.original_rental_price,
                    t("common.rent_price"),
                    true,
                  )}
                  {renderMinContract()}
                </div>
              );
            }

            return renderPriceBlock(
              property.price,
              property.original_price,
              t("common.sale_price"),
              false,
            );
          })()}

        {property.allow_airbnb && (property.airbnb_daily_price || property.airbnb_monthly_price) && (
          <div className="flex flex-col items-end gap-1 mt-2 pt-2 border-t border-slate-200 w-full animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#FF5A5F] uppercase tracking-wider">
              <FaAirbnb className="w-4 h-4 text-[#FF5A5F]" />
              <span>{t("property.badges.allow_airbnb") || "รองรับ Airbnb"}</span>
            </div>
            {property.airbnb_daily_price && (
              <div className="text-2xl font-bold text-[#FF5A5F] flex items-baseline gap-1">
                {formatPrice(property.airbnb_daily_price)}
                <span className="text-xs font-normal text-slate-500">
                  {t("common.per_day_short") || "/วัน"}
                </span>
              </div>
            )}
            {property.airbnb_monthly_price && property.airbnb_monthly_price !== property.rental_price && (
              <div className="text-sm text-slate-600 flex items-baseline gap-1 mt-0.5">
                <span className="text-slate-400">{t("common.rent") || "รายเดือน"}:</span>
                <span className="font-semibold text-slate-800">
                  {formatPrice(property.airbnb_monthly_price)}
                </span>
                <span className="text-slate-500">
                  {t("common.per_month_short") || "/ด."}
                </span>
              </div>
            )}
            {property.airbnb_min_contract && (() => {
              const parsed = parseAirbnbMinContract(property.airbnb_min_contract);
              if (!parsed.number) {
                return (
                  <div className="text-sm text-slate-600 flex items-baseline gap-1 mt-1">
                    <span className="text-slate-500">{t("property.min_contract") || "สัญญาขั้นต่ำ"}:</span>
                    <span className="font-semibold text-[#FF5A5F]">
                      {property.airbnb_min_contract}
                    </span>
                  </div>
                );
              }
              
              let unitLabel = parsed.unit;
              if (language === "th") {
                unitLabel = parsed.unit === "day" ? "วัน" : parsed.unit === "week" ? "สัปดาห์" : "เดือน";
              } else if (language === "cn") {
                unitLabel = parsed.unit === "day" ? "天" : parsed.unit === "week" ? "周" : "个月";
              } else if (language === "ru") {
                unitLabel = parsed.unit === "day" ? "день" : parsed.unit === "week" ? "неделя" : "месяц";
              } else {
                unitLabel = parsed.number === "1" ? parsed.unit : `${parsed.unit}s`;
              }

              return (
                <div className="text-sm text-slate-600 flex items-baseline gap-1 mt-1">
                  <span className="text-slate-500">{t("property.min_contract") || "สัญญาขั้นต่ำ"}:</span>
                  <span className="font-semibold text-[#FF5A5F]">
                    {parsed.number} {unitLabel}
                  </span>
                </div>
              );
            })()}
          </div>
        )}

        {/* 💰 Move-in Cost (Rent) + Mortgage & Gross Yield % (Sale) — 100% Client-Side, 0 Egress */}
        {(() => {
          const rentVal = Number(property.rental_price || property.original_rental_price || 0);
          const saleVal = Number(property.price || property.original_price || 0);
          const showMoveIn = (property.listing_type === "RENT" || property.listing_type === "SALE_AND_RENT") && rentVal > 0;
          const showSaleCalc = (property.listing_type === "SALE" || property.listing_type === "SALE_AND_RENT") && saleVal > 0;
          if (!showMoveIn && !showSaleCalc) return null;

          // Standard Thai mortgage estimate: 90% LTV, 5.0% p.a., 30 years
          const principal = saleVal * 0.9;
          const monthlyRate = 0.05 / 12;
          const n = 360;
          const estMonthlyMortgage = showSaleCalc
            ? Math.round((principal * (monthlyRate * Math.pow(1 + monthlyRate, n))) / (Math.pow(1 + monthlyRate, n) - 1))
            : 0;
          const grossYieldPct =
            showSaleCalc && rentVal > 0
              ? ((rentVal * 12) / saleVal) * 100
              : null;

          const isEn = language === "en";
          const isCn = language === "cn";
          const isRu = language === "ru";

          const hasValidYield = grossYieldPct !== null && grossYieldPct >= 2 && grossYieldPct <= 18;
          const bothShown = showMoveIn && showSaleCalc;

          return (
            <div
              className={`w-full mt-1 text-left ${
                bothShown ? "grid grid-cols-2 gap-1.5" : "space-y-1.5"
              }`}
            >
              {showMoveIn && (() => {
                // Standard Thai rental terms: 2 months deposit + 1 month advance (2+1).
                // Only use 1 month deposit if explicitly stated in description (and not 2+1).
                const descText = `${property.description || ""} ${property.description_en || ""}`;
                const explicitTwo =
                  /(?:ประกัน|มัดจำ)\s*2|2\s*\+\s*1|2\s*months?\s*(?:security\s*)?deposit/i.test(descText);
                const explicitOne =
                  !explicitTwo &&
                  /(?:ประกัน|มัดจำ)\s*1\b|1\s*\+\s*1|1\s*month\s*(?:security\s*)?deposit/i.test(descText);
                const depositMonths = explicitOne ? 1 : 2;
                const totalMultiplier = depositMonths + 1;
                const breakdownShort = isEn
                  ? `${depositMonths}+1 mo`
                  : isCn
                    ? `押${depositMonths}付1`
                    : isRu
                      ? `${depositMonths}+1 мес`
                      : `${depositMonths}+1 ด.`;

                if (bothShown) {
                  return (
                    <div
                      className="rounded-lg bg-teal-50/70 border border-teal-200/70 px-2.5 py-1.5 min-w-0"
                      title={
                        isEn
                          ? `Est. Move-in Cost (${depositMonths} mo deposit + 1 mo advance)`
                          : `เตรียมเงินวันเข้าอยู่ (ประกัน ${depositMonths} ด. + ล่วงหน้า 1 ด.)`
                      }
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] text-teal-700 font-medium leading-tight">
                        <span className="truncate">
                          {isEn ? "Move-in" : isCn ? "入住费" : isRu ? "Заезд" : "เข้าอยู่"}
                        </span>
                        <span className="text-[9px] text-teal-600/90 shrink-0">
                          {breakdownShort}
                        </span>
                      </div>
                      <div className="text-xs font-extrabold text-teal-900 mt-0.5 truncate">
                        {formatPrice(rentVal * totalMultiplier)}
                      </div>
                      <div className="text-[9px] text-teal-700/75 leading-tight mt-0.5 truncate">
                        {isEn
                          ? `${depositMonths}m dep + 1m adv`
                          : isCn
                            ? `押${depositMonths}个月 + 付1个月`
                            : isRu
                              ? `деп. ${depositMonths}м + 1м`
                              : `ประกัน ${depositMonths} + ล่วงหน้า 1`}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="rounded-lg bg-teal-50/70 border border-teal-200/70 px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                    <span className="font-semibold text-teal-800 flex items-center gap-1 min-w-0">
                      <Calculator className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {isEn ? "Move-in" : isCn ? "入住费" : isRu ? "Заезд" : "เข้าอยู่"}
                      </span>
                      <span className="text-[10px] font-normal text-teal-700/80 shrink-0">
                        ({breakdownShort})
                      </span>
                    </span>
                    <span className="font-extrabold text-teal-900 shrink-0">
                      {formatPrice(rentVal * totalMultiplier)}
                    </span>
                  </div>
                );
              })()}

              {showSaleCalc && (() => {
                const mortgageNote = isEn
                  ? "90% LTV · 5% · 30y"
                  : isCn
                    ? "贷90% · 5% · 30年"
                    : isRu
                      ? "90% · 5% · 30 лет"
                      : "กู้ 90% · ดอก 5% · 30 ปี";

                return bothShown ? (
                  <div
                    className="rounded-lg bg-blue-50/70 border border-blue-200/70 px-2.5 py-1.5 min-w-0"
                    title={
                      isEn
                        ? "Est. Mortgage (90% LTV, 5% p.a., 30 yrs)"
                        : "ผ่อนเริ่มต้นโดยประมาณ (กู้ 90%, ดอกเบี้ย 5%/ปี, 30 ปี)"
                    }
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] leading-tight">
                      <span className="text-blue-700 font-medium truncate">
                        {isEn ? "Mortgage" : isCn ? "月供" : isRu ? "Ипотека" : "ผ่อนเริ่มต้น"}
                      </span>
                      {hasValidYield && (
                        <span className="text-[9.5px] font-bold text-emerald-700 shrink-0">
                          {grossYieldPct!.toFixed(1)}%/{isEn ? "yr" : isCn ? "年" : isRu ? "г" : "ปี"}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-extrabold text-blue-900 mt-0.5 truncate">
                      {formatPrice(estMonthlyMortgage)}
                      <span className="text-[10px] font-normal text-blue-700">
                        {isEn ? "/mo" : isCn ? "/月" : isRu ? "/мес" : "/ด."}
                      </span>
                    </div>
                    <div className="text-[9px] text-blue-700/75 leading-tight mt-0.5 truncate">
                      {mortgageNote}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-blue-50/70 border border-blue-200/70 px-2.5 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-blue-800 flex items-center gap-1 shrink-0">
                        <Calculator className="w-3 h-3 shrink-0" />
                        {isEn ? "Est. Mortgage" : isCn ? "预计月供" : isRu ? "Ипотека" : "ผ่อนเริ่มต้น"}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-extrabold text-blue-900">
                          {formatPrice(estMonthlyMortgage)}
                          <span className="text-[10px] font-normal text-blue-700">
                            {isEn ? "/mo" : isCn ? "/月" : isRu ? "/мес" : "/ด."}
                          </span>
                        </span>
                        {hasValidYield && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded">
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" />
                            {grossYieldPct!.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-[9.5px] text-blue-700/75 mt-0.5">
                      {mortgageNote}
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* 💬 1-Click Pre-filled LINE & WhatsApp Inquiry */}
        {(() => {
          const isEn = language === "en";
          const isCn = language === "cn";
          const isRu = language === "ru";
          const titleText =
            (isEn ? property.title_en : isCn ? property.title_cn : isRu ? property.title_ru : property.title) ||
            (isEn || isCn || isRu ? property.title_en : null) ||
            property.title ||
            "Property";
          const monthSuffix = isEn ? "/mo" : isCn ? "/月" : isRu ? "/мес" : "/ด.";
          const priceStr = property.rental_price
            ? `${formatPrice(property.rental_price)}${monthSuffix}`
            : property.price
              ? formatPrice(property.price)
              : "";
          const localePrefix = isEn ? "/en" : isCn ? "/zh" : isRu ? "/ru" : "";
          const propUrl = `${siteConfig.url}${localePrefix}/properties/${property.slug || property.id}`;
          const prefillMsg = isEn
            ? `Hi, I'm interested in "${titleText}" (${priceStr}). Is it still available? ${propUrl}`
            : isCn
              ? `您好，我对这套房源感兴趣："${titleText}" (${priceStr})，请问目前空房吗？${propUrl}`
              : isRu
                ? `Здравствуйте! Интересует объект "${titleText}" (${priceStr}). Он еще доступен? ${propUrl}`
                : `สวัสดีครับ สนใจห้อง "${titleText}" (${priceStr}) รบกวนเช็กห้องว่างให้หน่อยครับ ${propUrl}`;

          const encoded = encodeURIComponent(prefillMsg);
          const lineHandle = siteConfig.links.line.split("/").pop() || "@811slazm";
          const lineHref = `https://line.me/R/oaMessage/${lineHandle}/?${encoded}`;
          const waPhone = siteConfig.contact.phone.replace(/[^0-9]/g, "").replace(/^0/, "66");
          const waHref = `https://wa.me/${waPhone}?text=${encoded}`;

          return (
            <div className="w-full mt-1 grid grid-cols-2 gap-2">
              <a
                href={lineHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#06C755] hover:bg-[#05b34c] text-white text-xs font-bold shadow-xs transition-colors"
              >
                <FaLine className="w-4 h-4 shrink-0" />
                <span>{isEn ? "LINE Chat" : isCn ? "LINE 咨询" : isRu ? "LINE Чат" : "ทัก LINE ทันที"}</span>
              </a>
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold shadow-xs transition-colors"
              >
                <FaWhatsapp className="w-4 h-4 shrink-0" />
                <span>WhatsApp</span>
              </a>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
