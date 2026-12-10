"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  ListOrdered,
  MessageSquareText,
  Share2,
} from "lucide-react";
import { useState, useEffect, useMemo } from "react";
import { ShareButtons } from "@/components/public/ShareButtons";
import { ContactAgentDialog } from "@/components/public/ContactAgentDialog";
import { BlogAgentReferralButton } from "@/components/public/blog/BlogAgentReferralButton";
import { getLocalizedField } from "@/lib/i18n";
import { siteConfig } from "@/lib/site-config";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import {
  getBlogUiCopy,
  type BlogTocItem,
} from "@/lib/utils/blog-editorial";

interface BlogDetailSidebarProps {
  slug: string;
  title: string;
  relatedPosts: any[];
  dict?: Record<string, any>;
  language?: string;
  toc?: BlogTocItem[];
  hasFaqs?: boolean;
  morePropertiesLink?: string;
  propertyCount?: number;
}

export function BlogDetailSidebar({
  slug,
  title,
  relatedPosts,
  language: initialLanguage,
  toc = [],
  hasFaqs = false,
  morePropertiesLink = "/properties",
  propertyCount = 0,
}: BlogDetailSidebarProps) {
  const { language: clientLanguage, t, langPrefix } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const copy = getBlogUiCopy(language);

  const [currentUrl, setCurrentUrl] = useState("");
  const [activeId, setActiveId] = useState<string>(toc[0]?.id || "");
  const [contactOpen, setContactOpen] = useState(false);
  const [refAgentId, setRefAgentId] = useState("");

  const tocItems = useMemo(() => {
    if (!hasFaqs) return toc;
    return [
      ...toc,
      {
        id: "article-faq",
        text: copy.faqTitle,
        number: String(toc.length + 1).padStart(2, "0"),
      },
    ];
  }, [toc, hasFaqs, copy.faqTitle]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setCurrentUrl(window.location.href);
    setRefAgentId(new URLSearchParams(window.location.search).get("ref") || "");
  }, []);

  // Scroll-spy for active TOC heading
  useEffect(() => {
    if (tocItems.length === 0 || typeof window === "undefined") return;

    const elements = tocItems
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: "-96px 0px -65% 0px",
        threshold: 0.05,
      },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [tocItems]);

  return (
    <aside className="hidden lg:block">
      <div className="sticky top-24 max-h-[calc(100dvh-7rem)] space-y-4 overflow-y-auto overscroll-contain pb-4 pr-1">
        {/* 1. Sticky Table of Contents (Scroll-Spy) */}
        {tocItems.length > 0 && (
          <nav
            aria-label={copy.tocTitle}
            className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-xs"
          >
            <p className="mb-2.5 flex items-center gap-2 px-1 text-sm font-bold text-slate-900">
              <ListOrdered className="h-4 w-4 text-blue-600" />
              {copy.tocTitle}
            </p>
            <ol className="space-y-0.5">
              {tocItems.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      aria-current={isActive ? "location" : undefined}
                      onClick={() => setActiveId(item.id)}
                      className={cn(
                        "flex gap-2.5 rounded-xl px-2.5 py-2 text-[13px] leading-snug transition-colors",
                        isActive
                          ? "bg-blue-50 font-semibold text-blue-700"
                          : "text-slate-600 hover:bg-slate-50 hover:text-blue-600",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-px text-xs font-bold tabular-nums",
                          isActive ? "text-blue-600" : "text-slate-400",
                        )}
                      >
                        {item.number}
                      </span>
                      <span className="min-w-0 line-clamp-2">{item.text}</span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}

        {/* 2. Smart CRM Consultation & Inventory CTA Card */}
        <div className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-sky-50/70 p-5 shadow-xs">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-xs">
            <Building2 className="h-5 w-5" />
          </span>
          <h3 className="mt-3 text-[15px] leading-snug font-bold text-slate-900">
            {copy.sidebarCtaTitle}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {copy.sidebarCtaDesc}
          </p>
          <button
            type="button"
            onClick={() => setContactOpen(true)}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.75)] transition-colors hover:bg-blue-700"
          >
            <MessageSquareText className="h-4 w-4" />
            {copy.sidebarCtaPrimary}
          </button>

          {propertyCount > 0 ? (
            <a
              href="#contextual-properties"
              className="mt-2.5 flex items-center justify-center gap-1 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-800"
            >
              {copy.sidebarCtaSecondary} ({propertyCount})
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          ) : (
            <Link
              prefetch={false}
              href={morePropertiesLink}
              className="mt-2.5 flex items-center justify-center gap-1 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-800"
            >
              {copy.sidebarCtaSecondary}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {/* 3. Share Card */}
        <div className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Share2 className="h-3.5 w-3.5 text-blue-600" />
            {copy.shareArticle}
          </p>
          <ShareButtons
            url={currentUrl || `${siteConfig.url}/blog/${slug}`}
            title={title}
            variant="icon"
            propertyId={slug}
            propertyTitle={title}
          />
          <div className="mt-3">
            <BlogAgentReferralButton language={language} />
          </div>
        </div>

        {/* 4. Compact Related Articles */}
        {relatedPosts.length > 0 && (
          <div className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              {t("blog.related_articles")}
            </h3>
            <div className="space-y-2">
              {relatedPosts.slice(0, 3).map((relatedPost) => {
                const localizedTitle = getLocalizedField<string>(
                  relatedPost,
                  "title",
                  language,
                );
                return (
                  <Link
                    prefetch={false}
                    key={relatedPost.id}
                    href={`${langPrefix}/blog/${relatedPost.slug}`}
                    className="group block rounded-xl border border-slate-100 bg-slate-50/70 p-3 transition-all hover:border-blue-200 hover:bg-blue-50/50"
                  >
                    <h4 className="line-clamp-2 text-[13px] leading-snug font-semibold text-slate-800 transition-colors group-hover:text-blue-700">
                      {localizedTitle}
                    </h4>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ContactAgentDialog
        open={contactOpen}
        onOpenChange={setContactOpen}
        propertyTitle={`[Blog Inquiry] ${title}`}
        defaultMessage={`${t("blog.contact_agent_msg")}: ${title}`}
        sourceBlogSlug={slug}
        referralAgentId={refAgentId}
      />
    </aside>
  );
}
