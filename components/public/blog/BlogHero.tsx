"use client";

import React from "react";
import { BookOpen, Sparkles } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";

interface BlogHeroProps {
  translations?: {
    title_main?: string;
    desc?: string;
    title_highlight?: string;
    title_badge?: string;
  };
}

export function BlogHero({ translations: initialTranslations }: BlogHeroProps) {
  const { t } = useLanguage();

  const title_main =
    t("blog.title_main") ||
    initialTranslations?.title_main ||
    "บทความและสาระน่ารู้{highlight}";
  const desc =
    t("blog.desc") ||
    initialTranslations?.desc ||
    "รวมข่าวสารและบทความน่าสนใจเกี่ยวกับ{bold} อัปเดตล่าสุด";
  const title_highlight =
    t("blog.title_highlight") ||
    initialTranslations?.title_highlight ||
    "อสังหาริมทรัพย์";
  const title_badge =
    t("blog.title_badge") ||
    initialTranslations?.title_badge ||
    "บทความและข่าวสาร";

  const mainParts = title_main.split("{highlight}");
  const descParts = desc.split("{bold}");

  return (
    <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-blue-50/80 via-sky-50/40 to-slate-50 pt-28 pb-14 md:pt-32 md:pb-16">
      {/* Soft decorative glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[680px] -translate-x-1/2 rounded-full bg-blue-200/35 blur-3xl"
      />

      <div className="relative z-10 mx-auto max-w-4xl px-4 text-center sm:px-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white/90 px-4 py-1.5 text-xs font-bold tracking-wide text-blue-700 shadow-2xs">
          <BookOpen className="h-3.5 w-3.5 text-blue-600" />
          <span>{title_badge}</span>
          <Sparkles className="h-3 w-3 text-sky-500" />
        </div>

        <h1 className="mt-5 text-[clamp(30px,4vw,52px)] leading-[1.2] font-bold tracking-tight text-slate-900">
          {mainParts[0]}
          <span className="text-blue-600">{title_highlight}</span>
          {mainParts[1]}
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base leading-[1.8] text-slate-600 md:text-lg">
          {descParts[0]}
          <span className="font-semibold text-slate-900">{title_highlight}</span>
          {descParts[1]}
        </p>
      </div>
    </section>
  );
}
