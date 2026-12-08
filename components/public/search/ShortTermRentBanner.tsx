"use client";

import Link from "next/link";
import Image from "next/image";
import { CalendarClock } from "lucide-react";
import { useLanguage, type Language } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

interface ShortTermRentBannerProps {
  language?: Language;
  href?: string;
  className?: string;
  size?: "default" | "lg";
}

export function ShortTermRentBanner({
  language: propLanguage,
  href,
  className,
  size = "default",
}: ShortTermRentBannerProps) {
  const { language: contextLanguage, langPrefix } = useLanguage();
  const language = contextLanguage || propLanguage || "th";

  const targetHref = href || `${langPrefix || ""}/properties/short-term-rent`;

  const content =
    {
      th: {
        title: "เช่าระยะสั้น (1–6 เดือน)",
        subtitle: "คอนโดและบ้านตกแต่งครบพร้อมเข้าอยู่ สัญญายืดหยุ่น 1–6 เดือน ใกล้ BTS/MRT",
        cta: "ดูห้องเช่าระยะสั้นทั้งหมด",
      },
      en: {
        title: "Short-Term Rentals (1–6 Months)",
        subtitle: "Move-in ready condos & homes with flexible 1–6 month leases near BTS/MRT",
        cta: "Explore Short-Term Rentals",
      },
      cn: {
        title: "短租精选 (1–6个月)",
        subtitle: "拎包入住精装公寓与别墅，灵活1–6个月租期，近BTS/MRT地铁站",
        cta: "查看全部短租房源",
      },
      ru: {
        title: "Краткосрочная аренда (1–6 мес.)",
        subtitle: "Готовые к заселению квартиры и дома с гибким договором на 1–6 месяцев рядом с метро",
        cta: "Смотреть краткосрочную аренду",
      },
    }[language] || {
      title: "เช่าระยะสั้น (1–6 เดือน)",
      subtitle: "คอนโดและบ้านตกแต่งครบพร้อมเข้าอยู่ สัญญายืดหยุ่น 1–6 เดือน ใกล้ BTS/MRT",
      cta: "ดูห้องเช่าระยะสั้นทั้งหมด",
    };

  return (
    <section className={cn("max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 mb-8 sm:mb-10", className)}>
      <Link
        href={targetHref}
        prefetch={false}
        className={cn(
          "group cursor-pointer relative overflow-hidden rounded-2xl sm:rounded-3xl border border-teal-500/20 hover:border-teal-500/50 bg-linear-to-br from-teal-50/75 via-teal-100/25 to-emerald-50/20 shadow-sm hover:shadow-xl hover:shadow-teal-500/15 transition-all duration-300 flex items-center justify-between w-full h-full gap-3 sm:gap-5",
          size === "lg"
            ? "min-h-[116px] sm:min-h-[142px] md:min-h-[150px] p-4 sm:py-5 sm:px-7 md:py-6 md:px-8"
            : "p-3.5 sm:py-3.5 sm:px-6 md:py-4 md:px-7"
        )}
      >
        {/* Decorative Corner Glow */}
        <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-teal-500/15 blur-2xl group-hover:scale-150 transition-transform duration-500 pointer-events-none" />
        <div className="absolute -left-12 -bottom-12 w-36 h-36 rounded-full bg-emerald-500/10 blur-2xl pointer-events-none" />

        {/* Left: Icon + Text */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 z-10">
          <div
            className={cn(
              "rounded-2xl bg-teal-500/15 flex items-center justify-center shrink-0 shadow-xs transition-transform duration-300 group-hover:scale-110",
              size === "lg" ? "w-12 h-12 sm:w-14 sm:h-14" : "w-10 h-10 sm:w-12 sm:h-12"
            )}
          >
            <CalendarClock
              className={cn(
                "text-teal-600",
                size === "lg" ? "h-6 w-6 sm:h-7 sm:w-7" : "h-5 w-5 sm:h-6 sm:w-6"
              )}
            />
          </div>

          <div className="min-w-0 flex-1">
            <h3
              className={cn(
                "line-clamp-2 leading-snug group-hover:text-teal-700 transition-colors",
                size === "lg"
                  ? "text-lg md:text-xl font-bold text-slate-900"
                  : "text-sm sm:text-lg font-semibold text-slate-800"
              )}
            >
              {content.title}
            </h3>
            <p
              className={cn(
                "text-slate-500 truncate hidden xs:block",
                size === "lg" ? "text-xs sm:text-sm mt-1" : "text-[11px] sm:text-xs mt-0.5"
              )}
            >
              {content.subtitle}
            </p>
            <div
              className={cn(
                "font-bold text-teal-600 inline-flex items-center gap-1 group-hover:translate-x-1.5 transition-transform",
                size === "lg" ? "text-xs sm:text-sm mt-1.5" : "text-[11px] sm:text-xs mt-0.5 sm:mt-1"
              )}
            >
              <span>{content.cta}</span>
              <span>→</span>
            </div>
          </div>
        </div>

        {/* Right: 3D Isometric Diorama Illustration */}
        <div
          className={cn(
            "relative shrink-0 -mr-1 sm:-mr-2 z-10 flex items-center justify-center pointer-events-none",
            size === "lg"
              ? "w-24 h-24 sm:w-28 sm:h-28 md:w-34 md:h-34 -my-4 sm:-my-5"
              : "w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 -my-3 sm:-my-4"
          )}
        >
          <Image
            src="/images/short-term-rent-3d.webp"
            alt={content.title}
            fill
            sizes="(max-width: 768px) 120px, 180px"
            className="object-contain drop-shadow-xl group-hover:scale-110 group-hover:-translate-y-1 transition-transform duration-500 ease-out"
          />
        </div>
      </Link>
    </section>
  );
}
