"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  Clock,
  Layers,
  Sparkles,
  Tag,
  UserRound,
} from "lucide-react";
import { getLocalizedField } from "@/lib/i18n";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { format } from "date-fns";
import { th, enUS as en, zhCN as zh, ru } from "date-fns/locale";
import type { Locale } from "date-fns";
import {
  getBlogUiCopy,
  type BlogPropertySnapshot,
} from "@/lib/utils/blog-editorial";

interface BlogDetailHeroProps {
  post: {
    title: string;
    excerpt?: string | null;
    cover_image?: string | null;
    category?: string | null;
    title_en?: string | null;
    title_cn?: string | null;
    title_ru?: string | null;
    excerpt_en?: string | null;
    excerpt_cn?: string | null;
    excerpt_ru?: string | null;
    published_at?: string | null;
    updated_at?: string | null;
  };
  author: {
    name: string;
    avatar?: string;
  };
  formattedDate?: string;
  language?: string;
  readingTimeMinutes?: number;
  tocCount?: number;
  propertySnapshot?: BlogPropertySnapshot;
  morePropertiesLink?: string;
  t?: (key: string, options?: any) => string;
}

export function BlogDetailHero({
  post,
  author,
  formattedDate: initialFormattedDate,
  language: initialLanguage,
  readingTimeMinutes = 5,
  tocCount = 0,
  propertySnapshot,
  morePropertiesLink = "/properties",
}: BlogDetailHeroProps) {
  const { language: clientLanguage, t } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const copy = getBlogUiCopy(language);

  const dateLocales: Record<string, Locale> = { th, en, zh, ru };
  const locale = dateLocales[language === "cn" ? "zh" : language] || th;

  const displayDateSource = post.updated_at || post.published_at;
  const formattedDate = displayDateSource
    ? format(new Date(displayDateSource), "d MMM yyyy", { locale })
    : initialFormattedDate || "";

  const title = getLocalizedField<string>(post, "title", language) || post.title;
  const rawExcerpt = getLocalizedField<string>(post, "excerpt", language);
  const excerpt = language === "th" ? rawExcerpt || post.excerpt : rawExcerpt;

  const categoryLabel = post.category
    ? t(`blog.categories.${post.category}`) !== `blog.categories.${post.category}`
      ? t(`blog.categories.${post.category}`)
      : post.category
    : null;

  const hasLiveProperties = (propertySnapshot?.count || 0) > 0;

  return (
    <header className="relative overflow-hidden rounded-[28px] border border-slate-800/90 bg-gradient-to-br from-slate-950 via-[#0d1d38] to-slate-900 text-white shadow-[0_24px_60px_-24px_rgba(15,23,42,0.55)]">
      {/* Subtle luxury architectural glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-blue-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-20 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl"
      />

      {/* Top Editorial Masthead Bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 sm:px-8 lg:px-10">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {categoryLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-400/15 px-3 py-1 font-semibold tracking-wide text-amber-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              {categoryLabel}
            </span>
          )}
          {propertySnapshot?.matchedArea && (
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 font-medium text-slate-300">
              {propertySnapshot.matchedArea}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
          {formattedDate && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <CalendarDays className="h-3.5 w-3.5 text-sky-400" />
              {copy.updatedAt} {formattedDate}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Clock className="h-3.5 w-3.5 text-sky-400" />
            {copy.readingTime(readingTimeMinutes)}
          </span>
        </div>
      </div>

      {/* Main Asymmetric Editorial Grid (Clean Framed Photo — No Overlapping Pills) */}
      <div className="relative grid gap-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)] lg:items-center lg:gap-10 lg:p-10">
        {/* Left: Editorial Headline, Lead & Actions */}
        <div className="order-2 flex min-w-0 flex-col lg:order-1">
          <h1 className="text-[clamp(24px,2.5vw,38px)] leading-[1.28] font-bold tracking-tight text-white">
            {title}
          </h1>

          {excerpt && (
            <p className="mt-4 border-l-2 border-amber-400/70 pl-4 text-[15px] leading-[1.8] text-slate-300 sm:text-[16px]">
              {excerpt}
            </p>
          )}

          {/* Author & CTA Row */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            {hasLiveProperties ? (
              <a
                href="#contextual-properties"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg transition-all hover:bg-amber-50 hover:text-blue-950"
              >
                {copy.browsePropertiesBtn}
                <ArrowRight className="h-4 w-4 text-blue-600" />
              </a>
            ) : (
              <Link
                prefetch={false}
                href={morePropertiesLink}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg transition-all hover:bg-amber-50 hover:text-blue-950"
              >
                {copy.browsePropertiesBtn}
                <ArrowRight className="h-4 w-4 text-blue-600" />
              </Link>
            )}

            {(excerpt || tocCount > 0) && (
              <a
                href={excerpt ? "#article-summary" : "#article-body"}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-xs transition-colors hover:border-white/35 hover:bg-white/15"
              >
                <BookOpen className="h-4 w-4 text-amber-300" />
                {copy.readSummaryBtn}
              </a>
            )}
          </div>
        </div>

        {/* Right: Clean Architectural Inset Photo Frame */}
        <div className="order-1 lg:order-2">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-900 shadow-2xl ring-1 ring-white/10">
            {post.cover_image ? (
              <Image
                src={post.cover_image}
                alt={title}
                fill
                className="object-cover"
                priority
                sizes="(max-width: 1024px) 100vw, 580px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 via-blue-950 to-slate-900">
                <Building2 className="h-16 w-16 text-white/20" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Integrated Author & Live Market Telemetry Strip */}
      <div className="relative flex flex-col gap-4 border-t border-white/10 bg-white/[0.04] px-5 py-4 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:px-10">
        {/* Author */}
        <div className="flex items-center gap-3">
          {author.avatar ? (
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/25">
              <Image
                src={author.avatar}
                alt={author.name}
                fill
                className="object-cover"
                sizes="36px"
              />
            </div>
          ) : (
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-sky-400 text-white">
              <UserRound className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0 text-xs leading-snug">
            <p className="font-semibold text-white">{author.name}</p>
            <p className="text-slate-400">{copy.editorialNote}</p>
          </div>
        </div>

        {/* Inline Live Inventory Telemetry (Hairline-Divided) */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-3 lg:border-t-0 lg:pt-0">
          {hasLiveProperties && (
            <a
              href="#contextual-properties"
              className="group flex items-center gap-2 transition-opacity hover:opacity-90"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/20 text-sky-300">
                <Building2 className="h-4 w-4" />
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-bold text-white tabular-nums group-hover:text-sky-200">
                  {copy.liveListingsUnit(propertySnapshot!.count)}
                </span>
                <span className="block text-[11px] text-slate-400">
                  {propertySnapshot?.matchedArea || copy.liveListingsLabel}
                </span>
              </span>
            </a>
          )}

          {propertySnapshot?.startingPriceLabel && (
            <a
              href="#contextual-properties"
              className="group flex items-center gap-2 transition-opacity hover:opacity-90"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300">
                <Tag className="h-4 w-4" />
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-bold text-amber-200 tabular-nums group-hover:text-amber-100">
                  {propertySnapshot.startingPriceLabel}
                </span>
                <span className="block text-[11px] text-slate-400">
                  {copy.startingPriceLabel}
                </span>
              </span>
            </a>
          )}

          {tocCount > 0 && (
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200">
                <Layers className="h-4 w-4" />
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-bold text-white tabular-nums">
                  {copy.sectionsUnit(tocCount)}
                </span>
                <span className="block text-[11px] text-slate-400">
                  {copy.sectionsLabel}
                </span>
              </span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
