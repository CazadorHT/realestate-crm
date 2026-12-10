"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, MessageSquareText } from "lucide-react";
import { ContactAgentDialog } from "@/components/public/ContactAgentDialog";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getBlogUiCopy } from "@/lib/utils/blog-editorial";

export function BlogReadingProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;

    const updateProgress = () => {
      const target = document.getElementById("article-body");
      if (!target) {
        const scrollTop = window.scrollY;
        const docHeight =
          document.documentElement.scrollHeight - window.innerHeight;
        setProgress(docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0);
        return;
      }

      const rect = target.getBoundingClientRect();
      const totalScrollable = Math.max(1, target.offsetHeight - window.innerHeight * 0.6);
      const scrolled = Math.max(0, -rect.top + 80);
      setProgress(Math.min(1, Math.max(0, scrolled / totalScrollable)));
    };

    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] bg-slate-200/40"
    >
      <div
        className="h-full origin-left bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 transition-transform duration-150 will-change-transform"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

interface BlogMobileActionBarProps {
  title: string;
  slug: string;
  propertyCount: number;
  morePropertiesLink: string;
  language?: string;
}

export function BlogMobileActionBar({
  title,
  slug,
  propertyCount,
  morePropertiesLink,
  language: initialLanguage,
}: BlogMobileActionBarProps) {
  const { language: clientLanguage, t } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const copy = getBlogUiCopy(language);

  const [visible, setVisible] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [refAgentId, setRefAgentId] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    setRefAgentId(new URLSearchParams(window.location.search).get("ref") || "");

    const onScroll = () => {
      setVisible(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <div
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 px-3 py-2.5 shadow-[0_-10px_30px_-15px_rgba(15,23,42,0.2)] backdrop-blur-md transition-transform duration-300 lg:hidden safe-bottom ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          {propertyCount > 0 ? (
            <a
              href="#contextual-properties"
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{copy.mobileViewListings(propertyCount)}</span>
            </a>
          ) : (
            <Link
              prefetch={false}
              href={morePropertiesLink}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{copy.browsePropertiesBtn}</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setContactOpen(true)}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
          >
            <MessageSquareText className="h-4 w-4 shrink-0" />
            <span className="truncate">{copy.mobileAskAgent}</span>
          </button>
        </div>
      </div>

      <ContactAgentDialog
        open={contactOpen}
        onOpenChange={setContactOpen}
        propertyTitle={`[Blog Inquiry] ${title}`}
        defaultMessage={`${t("blog.contact_agent_msg")}: ${title}`}
        sourceBlogSlug={slug}
        referralAgentId={refAgentId}
      />
    </>
  );
}
