"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { CalendarClock, ShieldCheck, Sparkles } from "lucide-react";
import { PopularAreaTags } from "@/components/public/PopularAreaTags";

interface ShortTermRentHeroContentProps {
  totalCount: number;
  popularAreas: {
    name: string;
    count: number;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
  }[];
  initialLanguage?: string;
}

export function ShortTermRentHeroContent({
  totalCount,
  popularAreas,
  initialLanguage,
}: ShortTermRentHeroContentProps) {
  const { language: clientLanguage } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";

  const copy = {
    th: {
      badge1: "Short-Term Living",
      badge2: "สัญญายืดหยุ่น 1 / 3 / 6 เดือน พร้อมเข้าอยู่ทันที",
      titleLine1: "คอนโด & บ้านเช่าระยะสั้น",
      titleLine2: "สัญญายืดหยุ่น 1, 3, 6 เดือน",
      description:
        "คัดสรรคอนโดมิเนียมและบ้านเช่าระยะสั้นที่เจ้าของรับสัญญา 1 เดือน 3 เดือน และ 6 เดือน ทำเลศักยภาพใจกลางกรุงเทพฯ สุขุมวิท ทองหล่อ อโศก เอกมัย และพระราม 9 ใกล้รถไฟฟ้า BTS/MRT เฟอร์นิเจอร์ครบพร้อมหิ้วกระเป๋าเข้าอยู่",
      countLabel: `(พบห้องเช่าระยะสั้นพร้อมอยู่ทั้งหมด ${totalCount} รายการ)`,
      feature1: "เลือกสัญญาได้ 1 / 3 / 6 เดือน",
      feature2: "เฟอร์นิเจอร์ครบ พร้อมอยู่ & รองรับ TM.30",
    },
    en: {
      badge1: "Short-Term Living",
      badge2: "Flexible 1 / 3 / 6 Month Leases · Move-in Ready",
      titleLine1: "Short-Term Condo &",
      titleLine2: "House Rentals in Bangkok",
      description:
        "Browse verified short-term condos and houses accepting flexible 1, 3, and 6-month leases in Bangkok's prime neighborhoods—Sukhumvit, Thonglor, Asoke, Ekkamai, and Rama 9—steps from BTS/MRT and fully furnished.",
      countLabel: `(${totalCount} verified short-term units available)`,
      feature1: "Flexible 1, 3 & 6-Month Leases",
      feature2: "Fully Furnished & TM.30 Expat Support",
    },
    cn: {
      badge1: "Short-Term Living",
      badge2: "灵活租期 1 / 3 / 6 个月起租 · 拎包入住",
      titleLine1: "曼谷短租公寓与别墅",
      titleLine2: "1 / 3 / 6 个月灵活租期",
      description:
        "精选曼谷房东直租短租公寓与独栋别墅，支持1个月、3个月及6个月灵活租约，覆盖素坤逸、通罗、阿索克、伊卡迈及拉玛九等BTS/MRT沿线核心地段，精装家具齐全，拎包即可入住。",
      countLabel: `(共找到 ${totalCount} 套真实在租短租房源)`,
      feature1: "支持 1 / 3 / 6 个月短租",
      feature2: "精装拎包入住 · 协助办理 TM.30",
    },
    ru: {
      badge1: "Short-Term Living",
      badge2: "Гибкая аренда 1 / 3 / 6 мес. · Готово к заезду",
      titleLine1: "Краткосрочная аренда",
      titleLine2: "Кондо и домов в Бангкоке",
      description:
        "Проверенные кондоминиумы и дома в Бангкоке с гибким контрактом от 1, 3 и 6 месяцев в лучших районах: Сукхумвит, Тонглор, Асок, Эккамай и Рама 9 рядом с BTS/MRT. Полная меблировка и готовность к заселению.",
      countLabel: `(Найдено ${totalCount} проверенных объектов)`,
      feature1: "Контракт на 1, 3 или 6 месяцев",
      feature2: "Полная меблировка и помощь с TM.30",
    },
  };

  const c = copy[language as keyof typeof copy] || copy.th;
  const langPrefix =
    language === "en" ? "/en" : language === "cn" ? "/zh" : language === "ru" ? "/ru" : "";

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-600/10 px-4 py-1.5 text-sm font-medium text-teal-800">
          <CalendarClock className="h-3.5 w-3.5 text-teal-700" />
          <span>{c.badge1}</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/10 px-4 py-1.5 text-sm font-medium text-emerald-800">
          <span>{c.badge2}</span>
        </div>
      </div>

      <h1 className="text-3xl font-black tracking-tight text-slate-900 md:text-5xl lg:text-6xl leading-tight">
        {c.titleLine1}{" "}
        <br className="hidden md:inline" />
        <span className="text-transparent bg-clip-text bg-linear-to-r from-teal-700 to-emerald-600">
          {c.titleLine2}
        </span>
      </h1>

      <p className="text-base text-slate-600 md:text-lg leading-relaxed font-medium">
        {c.description}{" "}
        <span className="text-teal-700 font-semibold whitespace-nowrap">
          {c.countLabel}
        </span>
      </p>

      <div className="flex flex-wrap gap-4 pt-2">
        <div className="flex items-center gap-2 rounded-2xl bg-white border border-slate-100 px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs">
          <ShieldCheck className="h-4 w-4 text-teal-600" />
          <span>{c.feature1}</span>
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-white border border-slate-100 px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs">
          <Sparkles className="h-4 w-4 text-emerald-500" />
          <span>{c.feature2}</span>
        </div>
      </div>

      {/* Popular Areas Quick Links */}
      <PopularAreaTags
        popularAreas={popularAreas}
        language={language}
        basePath={`${langPrefix}/properties/short-term-rent`}
        targetId="short-term-list"
        themeColor="emerald"
      />
    </div>
  );
}
