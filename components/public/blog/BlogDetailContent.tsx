"use client";

import Image from "next/image";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  ArrowRight,
  Bath,
  BedDouble,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Compass,
  Handshake,
  HelpCircle,
  Home,
  ListOrdered,
  MapPin,
  Maximize2,
  ShieldAlert,
  Sparkles,
  TrainFront,
  User,
  Wallet,
} from "lucide-react";
import { useRef, useEffect, useState, useMemo } from "react";
import { ContactAgentDialog } from "@/components/public/ContactAgentDialog";
import { ShareButtons } from "@/components/public/ShareButtons";
import { BlogMiniCalculator } from "@/components/public/blog/BlogMiniCalculator";
import { BlogAgentReferralButton } from "@/components/public/blog/BlogAgentReferralButton";
import { getLocalizedField } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/providers/LanguageProvider";
import {
  extractDefaultSalePrice,
  extractHeadingsAndEnhanceHtml,
  extractTldrItemsFromIntro,
  getBlogUiCopy,
  resolvePropertyPrices,
  shouldShowBlogCalculator,
  splitHtmlIntoEditorialSections,
  type BlogFaqItem,
  type BlogTocItem,
} from "@/lib/utils/blog-editorial";

interface BlogDetailContentProps {
  post: {
    excerpt?: string | null;
    content?: string | null;
    category?: string | null;
    tags?: string[] | null;
    title: string;
    excerpt_en?: string | null;
    excerpt_cn?: string | null;
    excerpt_ru?: string | null;
    content_en?: string | null;
    content_cn?: string | null;
    content_ru?: string | null;
    title_en?: string | null;
    title_cn?: string | null;
    title_ru?: string | null;
    faqs?: BlogFaqItem[] | null;
  };
  author: {
    name: string;
    avatar?: string;
    bio?: string;
  };
  dict?: Record<string, any>;
  language?: string;
  initialToc?: BlogTocItem[];
  featuredProperties?: any[];
  morePropertiesLink?: string;
  propertySectionTitle?: string;
  slug?: string;
}

function formatSalePriceText(amount: number, language: string): string {
  if (amount >= 1_000_000) {
    const m = (amount / 1_000_000).toFixed(2).replace(/\.?0+$/, "");
    return language === "th" ? `฿${m} ล้าน` : `฿${m}M`;
  }
  return `฿${Math.round(amount).toLocaleString("en-US")}`;
}

function formatRentPriceText(amount: number, language: string): string {
  const perMonth =
    language === "th" ? "/ด." : language === "cn" ? "/月" : language === "ru" ? "/мес" : "/mo";
  return `฿${Math.round(amount).toLocaleString("en-US")}${perMonth}`;
}

function getPropertyCoverUrl(prop: any): string | null {
  if (Array.isArray(prop?.images) && prop.images.length > 0) {
    const first = prop.images[0];
    if (typeof first === "string" && first.trim()) return first;
    if (first && typeof first === "object" && typeof first.url === "string") return first.url;
  }
  return prop?.image_url || prop?.project_image_url || null;
}

export function BlogDetailContent({
  post,
  author,
  language: initialLanguage,
  initialToc,
  featuredProperties = [],
  morePropertiesLink = "/properties",
  propertySectionTitle,
  slug: propSlug,
}: BlogDetailContentProps) {
  const { language: clientLanguage, t, langPrefix } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const copy = getBlogUiCopy(language);

  const [contactOpen, setContactOpen] = useState(false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const title = getLocalizedField<string>(post, "title", language) || post.title;
  const rawExcerpt = getLocalizedField<string>(post, "excerpt", language);
  const excerpt = language === "th" ? rawExcerpt || post.excerpt : rawExcerpt;
  const rawContent =
    getLocalizedField<string>(post, "content", language) || post.content || "";

  const { enhancedHtml: initialEnhancedHtml, toc: computedToc } = useMemo(
    () => extractHeadingsAndEnhanceHtml(rawContent),
    [rawContent],
  );

  const toc = useMemo(
    () => (computedToc.length > 0 ? computedToc : initialToc || []),
    [computedToc, initialToc],
  );

  const [sanitizedHtml, setSanitizedHtml] = useState<string>(initialEnhancedHtml);
  const [blogSlug, setBlogSlug] = useState<string>(propSlug || "");
  const [refAgentId, setRefAgentId] = useState<string>("");
  const [currentUrl, setCurrentUrl] = useState<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    setCurrentUrl(window.location.href);

    const parts = window.location.pathname.split("/").filter(Boolean);
    const blogIdx = parts.indexOf("blog");
    const detectedSlug =
      propSlug || (blogIdx >= 0 && parts[blogIdx + 1] ? parts[blogIdx + 1] : "");
    const detectedRef = new URLSearchParams(window.location.search).get("ref") || "";

    setBlogSlug(detectedSlug);
    setRefAgentId(detectedRef);

    if (detectedSlug || detectedRef) {
      try {
        sessionStorage.setItem(
          "vcc_blog_attribution",
          JSON.stringify({
            blogSlug: detectedSlug,
            refAgentId: detectedRef,
            ts: Date.now(),
          }),
        );
      } catch {
        // ignore storage errors
      }
    }
  }, [propSlug]);

  useEffect(() => {
    if (!initialEnhancedHtml) {
      setSanitizedHtml("");
      return;
    }

    let cancelled = false;
    import("dompurify").then((module) => {
      if (cancelled) return;
      const DOMPurify = module.default;
      const cleanHtml = DOMPurify.sanitize(initialEnhancedHtml, {
        ADD_TAGS: ["iframe", "table", "thead", "tbody", "tr", "th", "td", "details", "summary"],
        ADD_ATTR: ["target", "class", "rel", "id", "open"],
      });

      // Normalize Tiptap tables (strip fixed colgroup/inline widths so tables always span 100% cleanly)
      // and wrap in a modern rounded responsive frame with mobile scroll hint
      const responsiveHtml = cleanHtml
        .replace(/<colgroup[\s\S]*?<\/colgroup>/gi, "")
        .replace(/<(table|th|td)([^>]*?)\s+style=["'][^"']*["']([^>]*)>/gi, "<$1$2$3>")
        .replace(/<(th|td)([^>]*?)\s+colwidth=["'][^"']*["']([^>]*)>/gi, "<$1$2$3>")
        .replace(
          /<table([^>]*)>/gi,
          `<p class="mb-1.5 text-xs text-slate-400 sm:hidden not-prose">${copy.tableScrollHint}</p><div class="my-6 w-full overflow-x-auto rounded-2xl border border-blue-100/90 bg-white shadow-[0_10px_28px_-18px_rgba(37,99,235,0.25)]"><table$1>`,
        )
        .replace(/<\/table>/gi, "</table></div>");

      setSanitizedHtml(responsiveHtml);
    });

    return () => {
      cancelled = true;
    };
  }, [initialEnhancedHtml, copy.tableScrollHint]);

  useEffect(() => {
    const handleContentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const trigger = target.closest(".contact-agent-trigger");
      if (trigger) {
        e.preventDefault();
        setContactOpen(true);
      }
    };

    const element = contentRef.current;
    if (element) {
      element.addEventListener("click", handleContentClick);
    }
    return () => {
      if (element) {
        element.removeEventListener("click", handleContentClick);
      }
    };
  }, []);

  const { introHtml, sections } = useMemo(
    () => splitHtmlIntoEditorialSections(sanitizedHtml),
    [sanitizedHtml],
  );

  const { tldrItems, remainingIntroHtml } = useMemo(
    () => extractTldrItemsFromIntro(introHtml),
    [introHtml],
  );

  const midCtaAfterIndex = sections.length >= 3 ? Math.floor(sections.length / 2) - 1 : -1;

  const getSectionIcon = (sectionTitle: string, idx: number) => {
    const tLower = sectionTitle.toLowerCase();
    if (/รถไฟฟ้า|bts|mrt|arl|เดินทาง|transit|train/i.test(tLower)) return TrainFront;
    if (/ราคา|งบ|ค่าเช่า|สินเชื่อ|กู้|yield|budget|price|cost/i.test(tLower)) return Wallet;
    if (/เช็ค|ตรวจ|สัญญา|เอกสาร|checklist|contract/i.test(tLower)) return ClipboardCheck;
    if (/บ้าน|ทาวน์โฮม|วิลล่า|house|villa|home/i.test(tLower)) return Home;
    if (/คอนโด|หอพัก|อพาร์ท|condo|apartment|office/i.test(tLower)) return Building2;
    if (/ทำเล|ย่าน|ซอย|แผนที่|location|area/i.test(tLower)) return MapPin;
    return idx % 2 === 0 ? Compass : Sparkles;
  };

  const faqs: BlogFaqItem[] = Array.isArray(post.faqs)
    ? post.faqs.filter((f) => f && f.question && f.answer)
    : [];

  const tocWithFaq: BlogTocItem[] = useMemo(() => {
    if (faqs.length === 0) return toc;
    return [
      ...toc,
      {
        id: "article-faq",
        text: copy.faqTitle,
        number: String(toc.length + 1).padStart(2, "0"),
      },
    ];
  }, [toc, faqs.length, copy.faqTitle]);

  const proseClasses = cn(
    "prose prose-slate prose-base md:prose-lg max-w-none w-full min-w-0 break-words",
    "prose-headings:scroll-mt-24 prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-slate-900",
    "prose-h2:mt-10 prose-h2:mb-4 prose-h2:border-t prose-h2:border-slate-100 prose-h2:pt-7 prose-h2:text-xl sm:prose-h2:text-2xl prose-h2:leading-snug",
    "prose-h3:mt-7 prose-h3:mb-3 prose-h3:text-lg sm:prose-h3:text-xl",
    "prose-p:text-[15px] sm:prose-p:text-[16px] prose-p:leading-[1.9] prose-p:text-slate-700",
    "prose-li:text-[15px] sm:prose-li:text-[16px] prose-li:leading-[1.85] prose-li:text-slate-700 prose-li:marker:text-blue-600",
    "prose-strong:text-slate-900 prose-strong:font-semibold",
    "prose-a:text-blue-600 prose-a:font-semibold prose-a:no-underline hover:prose-a:underline",
    "prose-blockquote:rounded-2xl prose-blockquote:border-l-4 prose-blockquote:border-blue-500 prose-blockquote:bg-blue-50/70 prose-blockquote:px-5 prose-blockquote:py-4 prose-blockquote:not-italic prose-blockquote:text-slate-700",
    "[&_.blog-callout-tip]:border-emerald-500 [&_.blog-callout-tip]:bg-emerald-50/75 [&_.blog-callout-tip]:text-emerald-950",
    "[&_.blog-callout-warning]:border-rose-500 [&_.blog-callout-warning]:bg-rose-50/80 [&_.blog-callout-warning]:text-rose-950",
    "[&_.blog-callout-formula]:border-indigo-500 [&_.blog-callout-formula]:bg-indigo-50/75 [&_.blog-callout-formula]:text-indigo-950",
    "[&_.blog-tldr]:my-6 [&_.blog-tldr]:rounded-2xl [&_.blog-tldr]:border [&_.blog-tldr]:border-blue-200/80 [&_.blog-tldr]:bg-blue-50/50 [&_.blog-tldr]:p-5 [&_.blog-tldr_ul]:my-0 [&_.blog-tldr_li]:my-1.5",
    "prose-img:rounded-2xl prose-img:shadow-sm",
    "[&_table]:my-0 [&_table]:w-full [&_table]:border-collapse [&_table]:border-0 [&_table]:text-left [&_table]:text-sm",
    "[&_th]:border-0 [&_th]:border-b [&_th]:border-blue-100 [&_th]:bg-gradient-to-b [&_th]:from-blue-50 [&_th]:to-sky-50/70 [&_th]:px-5 [&_th]:py-3.5 [&_th]:text-[13px] [&_th]:font-bold [&_th]:tracking-wide [&_th]:text-blue-950 [&_th]:whitespace-nowrap",
    "[&_td]:border-0 [&_td]:border-t [&_td]:border-slate-100 [&_td]:px-5 [&_td]:py-3.5 [&_td]:text-[14px] [&_td]:leading-relaxed [&_td]:text-slate-700 [&_td]:align-top",
    "[&_td:first-child]:font-semibold [&_td:first-child]:text-slate-900",
    "[&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-blue-50/40 [&_tbody_tr:nth-child(even)]:bg-slate-50/45",
    "[&_th_p]:my-0 [&_td_p]:my-0",
  );

  const midProperties = featuredProperties.slice(0, 2);
  const showCalculator = useMemo(() => shouldShowBlogCalculator(post), [post]);
  const defaultCalcPrice = useMemo(
    () => extractDefaultSalePrice(featuredProperties),
    [featuredProperties],
  );

  return (
    <div id="article-body" ref={contentRef} className="min-w-0 space-y-5 sm:space-y-6">
      {/* 1. TL;DR Key Summary Card (Numbered cards if bullet takeaways exist, else excerpt) */}
      {(tldrItems.length > 0 || excerpt) && (
        <section
          id="article-summary"
          aria-label={copy.keySummary}
          className="scroll-mt-24 rounded-3xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-sky-50/60 to-white p-5 sm:p-7"
        >
          <p className="flex items-center gap-2.5 text-[17px] font-bold text-slate-900 sm:text-[18px]">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-xs ring-1 ring-blue-100">
              <Sparkles className="h-[18px] w-[18px]" />
            </span>
            {copy.keySummary}
          </p>

          {tldrItems.length > 0 ? (
            <ul className="mt-4 grid gap-2.5">
              {tldrItems.map((itemHtml, idx) => (
                <li
                  key={idx}
                  className="flex gap-3 rounded-2xl border border-white bg-white/85 p-3.5 text-[15px] leading-[1.75] text-slate-700 shadow-2xs"
                >
                  <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                    {idx + 1}
                  </span>
                  <span
                    className="min-w-0 [&_strong]:font-semibold [&_strong]:text-slate-900"
                    dangerouslySetInnerHTML={{ __html: itemHtml }}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4 rounded-2xl border border-white bg-white/85 p-4 text-[15px] leading-[1.85] text-slate-700 shadow-xs sm:text-[16px]">
              {excerpt}
            </div>
          )}
        </section>
      )}

      {/* 2. Mobile Collapsible Table of Contents */}
      {tocWithFaq.length > 0 && (
        <nav
          aria-label={copy.tocTitle}
          className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xs lg:hidden"
        >
          <button
            type="button"
            aria-expanded={mobileTocOpen}
            onClick={() => setMobileTocOpen((prev) => !prev)}
            className="flex w-full items-center gap-3 p-4 text-left"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ListOrdered className="h-[18px] w-[18px]" />
            </span>
            <span className="flex-1">
              <span className="block text-[15px] font-bold text-slate-900">
                {copy.tocTitle}
              </span>
              <span className="block text-xs text-slate-500">
                {copy.tocCount(tocWithFaq.length)}
              </span>
            </span>
            <ChevronDown
              className={cn(
                "h-5 w-5 text-slate-400 transition-transform duration-200",
                mobileTocOpen && "rotate-180",
              )}
            />
          </button>

          {mobileTocOpen && (
            <ol className="grid gap-0.5 border-t border-slate-100 px-2 py-2 sm:grid-cols-2">
              {tocWithFaq.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={() => setMobileTocOpen(false)}
                    className="flex gap-2.5 rounded-xl px-2.5 py-2 text-sm leading-snug text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700"
                  >
                    <span className="mt-px text-xs font-bold text-blue-600 tabular-nums">
                      {item.number}
                    </span>
                    <span className="min-w-0">{item.text}</span>
                  </a>
                </li>
              ))}
            </ol>
          )}
        </nav>
      )}

      {/* 3. Editorial Intro Card (if content precedes first H2 or has no H2s) */}
      {remainingIntroHtml && (
        <div
          className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-8"
          itemProp={sections.length === 0 ? "articleBody" : undefined}
        >
          <div
            className={proseClasses}
            dangerouslySetInnerHTML={{ __html: remainingIntroHtml }}
          />
          {sections.length === 0 && post.tags && post.tags.length > 0 && (
            <div className="mt-8 flex flex-wrap gap-2 border-t border-slate-100 pt-6">
              {post.tags.map((tag) => (
                <Badge
                  key={tag}
                  variant="outline"
                  className="border-slate-200 bg-slate-50/70 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 sm:text-sm"
                >
                  #{tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3b. Modular Numbered Section Cards (01, 02, 03...) */}
      {sections.length > 0 && (
        <div className="space-y-5 sm:space-y-6" itemProp="articleBody">
          {sections.map((section, idx) => {
            const SectionIcon = getSectionIcon(section.title, idx);
            const isOrangeTone = idx % 2 === 1;
            const isLastSection = idx === sections.length - 1;

            return (
              <div key={section.id} className="space-y-5 sm:space-y-6">
                <section
                  id={section.id}
                  className="scroll-mt-24 rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-8"
                >
                  {/* Numbered Editorial Header Row (01 ───── [Icon]) */}
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] font-bold tracking-wider text-blue-600 tabular-nums">
                      {section.number}
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-r from-blue-200 to-transparent" />
                    <span
                      className={cn(
                        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl",
                        isOrangeTone
                          ? "bg-orange-50 text-orange-600"
                          : "bg-blue-50 text-blue-600",
                      )}
                    >
                      <SectionIcon className="h-5 w-5" />
                    </span>
                  </div>

                  {/* Section Headline */}
                  <h2 className="mt-2.5 text-[clamp(20px,1.8vw,27px)] leading-[1.35] font-bold tracking-tight text-slate-900">
                    {section.title}
                  </h2>

                  {/* Section Body */}
                  {section.bodyHtml && (
                    <div
                      className={cn(proseClasses, "mt-4")}
                      dangerouslySetInnerHTML={{ __html: section.bodyHtml }}
                    />
                  )}

                  {/* Tags at bottom of final section */}
                  {isLastSection && post.tags && post.tags.length > 0 && (
                    <div className="mt-8 flex flex-wrap gap-2 border-t border-slate-100 pt-6">
                      {post.tags.map((tag) => (
                        <Badge
                          key={tag}
                          variant="outline"
                          className="border-slate-200 bg-slate-50/70 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 sm:text-sm"
                        >
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </section>

                {/* Mid-Article Contextual Inventory & CRM Lead Strip */}
                {idx === midCtaAfterIndex && (
                  <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 p-5 text-white shadow-lg sm:p-7">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center">
                      <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-xs">
                        <Handshake className="h-6 w-6 text-sky-300" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-sky-200">
                          {copy.midCtaBadge}
                        </span>
                        <p className="mt-1.5 text-lg leading-snug font-bold sm:text-xl">
                          {propertySectionTitle || copy.midCtaTitle}
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-slate-200/90">
                          {copy.midCtaDesc}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setContactOpen(true)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-blue-900 shadow-md transition-colors hover:bg-blue-50"
                        >
                          {copy.midCtaPrimary}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Live Matched Property Cards inside the Mid-Article Strip */}
                    {midProperties.length > 0 && (
                      <div className="mt-5 grid gap-4 border-t border-white/15 pt-5 sm:grid-cols-2">
                        {midProperties.map((prop: any) => {
                          const propTitle =
                            getLocalizedField<string>(prop, "title", language) || prop.title;
                          const propImg = getPropertyCoverUrl(prop);
                          const { salePrice, rentPrice } = resolvePropertyPrices(prop, language);
                          const propHref = `${langPrefix}/properties/${prop.slug || prop.id}`;

                          const projectEn =
                            prop.project_name_en ||
                            prop.projects?.name_en ||
                            prop.project_name ||
                            "";
                          const projectTh =
                            prop.project_name_th ||
                            prop.projects?.name_th ||
                            "";
                          const showProjectTh =
                            Boolean(projectTh) &&
                            projectTh.trim().toLowerCase() !== projectEn.trim().toLowerCase();

                          const areaLabel =
                            (language === "en"
                              ? prop.popular_area_en || prop.popular_area
                              : prop.popular_area || prop.popular_area_en) ||
                            prop.area ||
                            prop.location ||
                            "";

                          const hasSale = salePrice > 0;
                          const hasRent = rentPrice > 0;
                          const saleLabel = language === "en" ? "Sale" : language === "cn" ? "售价" : language === "ru" ? "Продажа" : "ขาย";
                          const rentLabel = language === "en" ? "Rent" : language === "cn" ? "租金" : language === "ru" ? "Аренда" : "เช่า";
                          const sqmUnit = language === "th" ? "ตร.ม." : language === "cn" ? "㎡" : language === "ru" ? "м²" : "sqm";

                          return (
                            <Link
                              key={prop.id}
                              prefetch={false}
                              href={propHref}
                              className="group flex flex-col overflow-hidden rounded-2xl border border-white/20 bg-white text-slate-900 shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl"
                            >
                              {/* Card Image */}
                              <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                                {propImg ? (
                                  <Image
                                    src={propImg}
                                    alt={projectEn || propTitle}
                                    fill
                                    className="object-cover transition duration-500 group-hover:scale-105"
                                    sizes="(max-width: 640px) 100vw, 380px"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center bg-slate-100">
                                    <Building2 className="h-8 w-8 text-slate-300" />
                                  </div>
                                )}

                                {/* Listing Type Badge */}
                                <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                                  {hasSale && (
                                    <span className="rounded-full bg-blue-600/95 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                                      {saleLabel}
                                    </span>
                                  )}
                                  {hasRent && (
                                    <span className="rounded-full bg-emerald-600/95 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                                      {rentLabel}
                                    </span>
                                  )}
                                </div>

                                {areaLabel && (
                                  <span className="absolute right-2.5 bottom-2.5 inline-flex max-w-[75%] items-center gap-1 truncate rounded-full bg-slate-900/75 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                                    <MapPin className="h-3 w-3 shrink-0 text-sky-300" />
                                    <span className="truncate">{areaLabel}</span>
                                  </span>
                                )}
                              </div>

                              {/* Card Body: Project EN -> Project TH -> Title -> Specs -> Sale/Rent Prices */}
                              <div className="flex flex-1 flex-col p-3.5 sm:p-4">
                                {/* Project Name EN (Primary) + TH (Secondary) */}
                                {projectEn ? (
                                  <div>
                                    <p className="line-clamp-1 text-sm font-bold text-slate-900 group-hover:text-blue-600">
                                      {projectEn}
                                    </p>
                                    {showProjectTh && (
                                      <p className="line-clamp-1 text-xs font-medium text-slate-500">
                                        {projectTh}
                                      </p>
                                    )}
                                  </div>
                                ) : projectTh ? (
                                  <p className="line-clamp-1 text-sm font-bold text-slate-900 group-hover:text-blue-600">
                                    {projectTh}
                                  </p>
                                ) : null}

                                {/* Title */}
                                <p
                                  className={cn(
                                    "line-clamp-2 text-xs leading-relaxed text-slate-600",
                                    projectEn || projectTh ? "mt-1.5" : "text-sm font-bold text-slate-900 group-hover:text-blue-600",
                                  )}
                                >
                                  {propTitle}
                                </p>

                                {/* Room Specs */}
                                {(prop.bedrooms != null || prop.bathrooms != null || prop.size_sqm != null) && (
                                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600">
                                    {prop.bedrooms != null && (
                                      <span className="inline-flex items-center gap-1">
                                        <BedDouble className="h-3.5 w-3.5 text-slate-400" />
                                        {prop.bedrooms}
                                      </span>
                                    )}
                                    {prop.bathrooms != null && (
                                      <span className="inline-flex items-center gap-1">
                                        <Bath className="h-3.5 w-3.5 text-slate-400" />
                                        {prop.bathrooms}
                                      </span>
                                    )}
                                    {prop.size_sqm != null && Number(prop.size_sqm) > 0 && (
                                      <span className="inline-flex items-center gap-1">
                                        <Maximize2 className="h-3.5 w-3.5 text-slate-400" />
                                        {prop.size_sqm} {sqmUnit}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {/* Sale & Rent Prices */}
                                {(hasSale || hasRent) && (
                                  <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 mt-3">
                                    {hasSale && (
                                      <div className="inline-flex items-baseline gap-1 rounded-lg bg-blue-50 px-2.5 py-1">
                                        <span className="text-[11px] font-semibold text-blue-600">
                                          {saleLabel}
                                        </span>
                                        <span className="text-sm font-bold text-blue-900 tabular-nums">
                                          {formatSalePriceText(salePrice, language)}
                                        </span>
                                      </div>
                                    )}
                                    {hasRent && (
                                      <div className="inline-flex items-baseline gap-1 rounded-lg bg-emerald-50 px-2.5 py-1">
                                        <span className="text-[11px] font-semibold text-emerald-600">
                                          {rentLabel}
                                        </span>
                                        <span className="text-sm font-bold text-emerald-900 tabular-nums">
                                          {formatRentPriceText(rentPrice, language)}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}

                    <div className="mt-4 flex justify-end">
                      <Link
                        prefetch={false}
                        href={morePropertiesLink}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-200 transition-colors hover:text-white"
                      >
                        {copy.midCtaSecondary}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Interactive Mortgage & Rental Yield Mini Calculator */}
      {showCalculator && (
        <BlogMiniCalculator
          defaultPrice={defaultCalcPrice}
          language={language}
          onConsultAgent={() => setContactOpen(true)}
        />
      )}

      {/* 5. Visual Interactive FAQ Accordion (Synced with FAQPage JSON-LD) */}
      {faqs.length > 0 && (
        <section
          id="article-faq"
          className="scroll-mt-24 rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-8"
        >
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <HelpCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs font-bold tracking-wider text-blue-600 uppercase">
                {copy.faqEyebrow}
              </p>
              <h2 className="text-xl font-bold text-slate-900 sm:text-2xl">
                {copy.faqTitle}
              </h2>
            </div>
          </div>

          <div className="mt-5 grid gap-2.5">
            {faqs.map((faq, idx) => (
              <details
                key={idx}
                open={idx === 0}
                className="group rounded-2xl border border-slate-200 bg-white transition-colors open:border-blue-200 open:bg-blue-50/35 hover:border-blue-200"
              >
                <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-xs font-bold text-blue-600 transition-colors group-open:bg-blue-600 group-open:text-white">
                    Q{idx + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-[15px] leading-snug font-semibold text-slate-900">
                    {faq.question}
                  </span>
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors group-open:bg-blue-100 group-open:text-blue-700">
                    <ChevronDown className="h-4 w-4 transition-transform duration-200 group-open:rotate-180" />
                  </span>
                </summary>
                <div className="px-4 pb-4 pl-[60px] text-[14px] leading-[1.8] text-slate-600 sm:text-[15px]">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* 5. Legal & Financial Disclaimer */}
      <aside className="rounded-3xl border border-amber-200/80 bg-amber-50/60 p-5 text-xs leading-relaxed text-amber-900/90 sm:p-6 sm:text-sm">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <span className="mb-1 block font-semibold text-amber-950">
              {language === "en"
                ? "Legal & Financial Disclaimer"
                : language === "cn"
                ? "法律与免责声明"
                : language === "ru"
                ? "Отказ от ответственности"
                : "ข้อสงวนสิทธิ์และความคุ้มครอง (Disclaimer)"}
            </span>
            <p className="text-amber-800/90">
              {language === "en"
                ? "Information, statistics, and estimated prices/yields in this article are provided for informational and educational purposes only and do not constitute legal or financial advice. Prices and terms are subject to change by developers. Please verify all details with official representatives or qualified professionals before entering into any transaction."
                : language === "cn"
                ? "本文所载之信息、市场统计及预估价格/回报率仅供参考，不构成任何法律或财务投资建议。实际价格及优惠政策以开发商或产权所有人最新规定为准，交易前请咨询专业顾问核实。"
                : language === "ru"
                ? "Информация, статистика и ориентировочные цены/доходность в этой статье носят исключительно ознакомительный характер и не являются финансовой или юридической консультацией. Условия и цены могут меняться. Пожалуйста, уточняйте детали у специалистов."
                : "ข้อมูล ตัวเลขสถิติ และการประมาณการราคา/ผลตอบแทนในบทความนี้ มีวัตถุประสงค์เพื่อให้ข้อมูลเบื้องต้นเท่านั้น ไม่ถือเป็นคำแนะนำทางการเงินหรือการลงทุนอย่างเป็นทางการ ข้อมูลราคาและโปรโมชั่นอาจมีการเปลี่ยนแปลงตามนโยบายของโครงการ กรุณาตรวจสอบเอกสารและเงื่อนไขจริงกับผู้เชี่ยวชาญก่อนทำธุรกรรม"}
            </p>
          </div>
        </div>
      </aside>

      {/* 6. Author Bio & Share Footer Card */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-left">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-slate-200 shadow-xs">
            {author.avatar ? (
              <Image
                src={author.avatar}
                alt={author.name}
                fill
                className="object-cover"
                sizes="56px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-600 to-sky-400 text-white">
                <User className="h-7 w-7" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-blue-600 uppercase">
              {t("blog.about_author")}
            </p>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">
              {author.name}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {author.bio || t("blog.author_bio_fallback")}
            </p>
          </div>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold text-slate-500">
              {copy.shareArticle}
            </span>
            <ShareButtons
              url={currentUrl}
              title={title}
              variant="icon"
              propertyId={blogSlug}
              propertyTitle={title}
            />
          </div>
          <div className="mt-3 sm:max-w-xs">
            <BlogAgentReferralButton language={language} />
          </div>
        </div>
      </div>

      <ContactAgentDialog
        open={contactOpen}
        onOpenChange={setContactOpen}
        propertyTitle={`[Blog Inquiry] ${title}`}
        defaultMessage={`${t("blog.contact_agent_msg")}: ${title}`}
        sourceBlogSlug={blogSlug}
        referralAgentId={refAgentId}
      />
    </div>
  );
}
