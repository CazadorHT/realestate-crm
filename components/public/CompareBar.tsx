"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { X, Scale, Loader2, Share2, Check } from "lucide-react";
import { clearCompare, readCompareIds } from "@/lib/compare-store";
import { useLanguage } from "@/components/providers/LanguageProvider";

export function CompareBar() {
  const [ids, setIds] = useState<string[]>([]);
  const [isNavigating, setIsNavigating] = useState(false);
  const [copiedShortlist, setCopiedShortlist] = useState(false);
  const pathname = usePathname();
  const { t, langPrefix, language } = useLanguage();

  useEffect(() => {
    setIsNavigating(false);
  }, [pathname]);

  useEffect(() => {
    setIds(readCompareIds());

    const onStorage = () => setIds(readCompareIds());
    // Listen for both cross-tab storage changes and local custom events
    window.addEventListener("storage", onStorage);
    window.addEventListener("compare-updated", onStorage);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("compare-updated", onStorage);
    };
  }, []);

  // Hide floating dock when already on /compare, /shortlist, or /map (map has its own dock)
  if (
    ids.length === 0 ||
    pathname?.includes("/compare") ||
    pathname?.includes("/shortlist") ||
    pathname?.includes("/map")
  ) {
    return null;
  }

  const loadingLabel =
    language === "en"
      ? "Loading..."
      : language === "cn"
        ? "加载中..."
        : language === "ru"
          ? "Загрузка..."
          : "กำลังเปิด...";

  return (
    <div className="fixed bottom-20 right-3 sm:bottom-12 sm:left-1/2 sm:-translate-x-1/2 sm:right-auto z-40 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <div className="flex items-center gap-1.5 bg-[#1B263B]/95 hover:bg-slate-900 text-white p-1.5 pl-3 rounded-full shadow-2xl border border-white/20 backdrop-blur-md transition-all hover:scale-105 group">
        <Link
          prefetch={false}
          href={`${langPrefix || ""}/compare?ids=${ids.join(",")}`}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              setIsNavigating(true);
            }
          }}
          aria-busy={isNavigating}
          className={`flex items-center gap-2 pr-1 cursor-pointer transition-opacity ${
            isNavigating ? "pointer-events-none opacity-85" : ""
          }`}
        >
          <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            {isNavigating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Scale className="w-3.5 h-3.5" />
            )}
          </div>
          <span className="text-xs font-bold whitespace-nowrap">
            {isNavigating ? loadingLabel : t("compare_bar.compare_btn") || "เปรียบเทียบ"}
          </span>
          <span className="min-w-5 h-5 px-1.5 rounded-full bg-white text-slate-900 text-[11px] font-black flex items-center justify-center shrink-0 shadow-xs">
            {ids.length}
          </span>
        </Link>

        {/* 1-Click Share Curated Shortlist Link */}
        <button
          type="button"
          onClick={async (e) => {
            e.stopPropagation();
            if (typeof window === "undefined") return;
            const url = `${window.location.origin}${langPrefix || ""}/shortlist?ids=${ids.join(",")}`;
            try {
              await navigator.clipboard.writeText(url);
              setCopiedShortlist(true);
              setTimeout(() => setCopiedShortlist(false), 2000);
            } catch {
              window.open(url, "_blank", "noopener,noreferrer");
            }
          }}
          className="flex items-center gap-1 px-2.5 h-7 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
          title={language === "en" ? "Copy 1-Link Shortlist to share with client" : "คัดลอกลิงก์ Shortlist รวมทุกห้องส่งให้ลูกค้า"}
        >
          {copiedShortlist ? (
            <Check className="w-3 h-3" />
          ) : (
            <Share2 className="w-3 h-3" />
          )}
          <span>
            {copiedShortlist
              ? language === "en"
                ? "Copied!"
                : language === "cn"
                  ? "已复制"
                  : language === "ru"
                    ? "Скопировано"
                    : "คัดลอกแล้ว!"
              : language === "en"
                ? "Shortlist"
                : language === "cn"
                  ? "分享清单"
                  : language === "ru"
                    ? "Подборка"
                    : "แชร์ Shortlist"}
          </span>
        </button>

        {/* Quick Clear Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            clearCompare();
            setIds([]);
          }}
          className="w-6 h-6 rounded-full text-slate-400 hover:text-white hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
          title={t("compare_bar.clear") || "Clear"}
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
