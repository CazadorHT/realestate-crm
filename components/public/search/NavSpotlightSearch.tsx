"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  type SuggestionItem,
  type SearchDealType,
  isProjectSuggestion,
  getTransitLogoPath,
  scoreSuggestionMatch,
  getSmartSuggestionDisplay,
  getSuggestionCountForDeal,
  formatUnitCount,
} from "@/components/public/search/suggestion-helpers";
import {
  Search,
  MapPin,
  Building2,
  TrainTrack,
  Sparkles,
  X,
  ArrowRight,
  Compass,
  Map as MapIcon,
  LayoutGrid,
} from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { startProgress } from "next-nprogress-bar";

// Module-level + sessionStorage CDN cache: 0 bytes on page load, 0ms instant on reopen (Zero Supabase Egress)
const SESSION_CACHE_KEY = "vcc_spotlight_suggestions_v2";
const SESSION_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes per browser tab session
let cachedSpotlightSuggestions: SuggestionItem[] | null = null;
let spotlightFetchPromise: Promise<SuggestionItem[]> | null = null;

function readSessionSuggestions(): SuggestionItem[] | null {
  if (typeof window === "undefined" || process.env.NODE_ENV === "development") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; items?: SuggestionItem[] };
    if (
      parsed &&
      Array.isArray(parsed.items) &&
      parsed.items.length > 0 &&
      typeof parsed.ts === "number" &&
      Date.now() - parsed.ts < SESSION_CACHE_TTL_MS
    ) {
      return parsed.items;
    }
  } catch {}
  return null;
}

function writeSessionSuggestions(items: SuggestionItem[]) {
  if (typeof window === "undefined" || items.length === 0) return;
  try {
    window.sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), items }),
    );
  } catch {}
}

async function loadCdnSuggestionsZeroEgress(): Promise<SuggestionItem[]> {
  if (cachedSpotlightSuggestions) return cachedSpotlightSuggestions;
  const fromSession = readSessionSuggestions();
  if (fromSession) {
    cachedSpotlightSuggestions = fromSession;
    return fromSession;
  }
  if (spotlightFetchPromise) return spotlightFetchPromise;

  const cdnOrigin = (
    process.env.NEXT_PUBLIC_CDN_URL?.trim() &&
    process.env.NEXT_PUBLIC_CDN_URL.trim() !== "none"
      ? process.env.NEXT_PUBLIC_CDN_URL.trim()
      : "https://cdn.vccasset.com"
  ).replace(/\/+$/, "");

  const isDev = process.env.NODE_ENV === "development";

  spotlightFetchPromise = (
    isDev
      ? fetch("/api/public/search-suggestions", { cache: "no-store" })
      : fetch(`${cdnOrigin}/cache/search-suggestions.json`)
          .then((res) => (res.ok ? res : fetch("/api/public/search-suggestions")))
          .catch(() => fetch("/api/public/search-suggestions"))
  )
    .then((res) => (res.ok ? res.json() : []))
    .then((raw: any[]) => {
      if (!Array.isArray(raw)) return [];
      const map = new Map<string, SuggestionItem>();
      for (const item of raw) {
        const rawText = item?.text;
        const txt =
          typeof rawText === "string"
            ? rawText
            : rawText?.th || rawText?.en || (rawText ? String(rawText) : "");
        if (txt && txt !== "[object Object]" && txt.trim()) {
          const dedupKey = `${item.type || "area"}::${item.label || ""}::${txt.toLowerCase().trim()}`;
          map.set(dedupKey, { ...item, text: txt.trim() });
        }
      }
      const normalized = Array.from(map.values());
      if (normalized.length > 0) {
        cachedSpotlightSuggestions = normalized;
        writeSessionSuggestions(normalized);
      }
      return normalized;
    })
    .catch(() => {
      spotlightFetchPromise = null;
      return [];
    });

  return spotlightFetchPromise;
}

const FALLBACK_QUICK_CHIPS: SuggestionItem[] = [
  { text: "พระราม 9", type: "area", label: "ย่านยอดนิยม", translations: { th: "พระราม 9", en: "Rama 9", cn: "拉玛九", ru: "Рама 9" } },
  { text: "ทองหล่อ", type: "area", label: "ย่านยอดนิยม", translations: { th: "ทองหล่อ", en: "Thong Lo", cn: "通罗", ru: "Тхонг Ло" } },
  { text: "บางนา", type: "area", label: "ย่านยอดนิยม", translations: { th: "บางนา", en: "Bangna", cn: "邦纳", ru: "Банг На" } },
  { text: "สุขุมวิท", type: "area", label: "ย่านยอดนิยม", translations: { th: "สุขุมวิท", en: "Sukhumvit", cn: "素坤逸", ru: "Сукхумвит" } },
  { text: "อโศก", type: "area", label: "ย่านยอดนิยม", translations: { th: "อโศก", en: "Asok", cn: "阿索克", ru: "Асок" } },
  { text: "BTS อารีย์", type: "transit", label: "รถไฟฟ้า", translations: { th: "BTS อารีย์", en: "BTS Ari", cn: "BTS 阿里", ru: "BTS Ари" } },
];

function getSpotlightCopy(language: string) {
  switch (language) {
    case "en":
      return {
        triggerShort: "Search area, project...",
        placeholder: "Search area, project, near BTS/MRT, landmark...",
        searchBtn: "Search",
        all: "All",
        buy: "Buy",
        rent: "Rent",
        popularTitle: "Popular Searches",
        areasTitle: "Popular Areas",
        transitsTitle: "Near Transit",
        projectsTitle: "Featured Projects",
        resultsTitle: "Matching Suggestions",
        noMatch: "Press Enter to search all listings for",
        escHint: "ESC to close",
        quickAllProps: "All Properties",
        quickMap: "Map Search",
        quickStations: "Near Transit",
        quickProjects: "All Projects",
      };
    case "cn":
      return {
        triggerShort: "搜索区域、楼盘...",
        placeholder: "搜索区域、楼盘、BTS/MRT 地铁站、地标...",
        searchBtn: "搜索",
        all: "全部",
        buy: "买房",
        rent: "租房",
        popularTitle: "热门搜索",
        areasTitle: "热门区域",
        transitsTitle: "轨道交通站点",
        projectsTitle: "精选楼盘",
        resultsTitle: "匹配建议",
        noMatch: "按回车键搜索全部相关房源：",
        escHint: "按 ESC 关闭",
        quickAllProps: "全部房源",
        quickMap: "地图找房",
        quickStations: "轨交站点",
        quickProjects: "全部楼盘",
      };
    case "ru":
      return {
        triggerShort: "Поиск района, ЖК...",
        placeholder: "Район, ЖК, рядом с BTS/MRT, ориентир...",
        searchBtn: "Найти",
        all: "Все",
        buy: "Купить",
        rent: "Аренда",
        popularTitle: "Популярные запросы",
        areasTitle: "Популярные районы",
        transitsTitle: "Станции метро",
        projectsTitle: "Популярные ЖК",
        resultsTitle: "Подходящие варианты",
        noMatch: "Нажмите Enter для поиска по всем объектам:",
        escHint: "ESC — закрыть",
        quickAllProps: "Все объекты",
        quickMap: "На карте",
        quickStations: "Станции",
        quickProjects: "Все ЖК",
      };
    default:
      return {
        triggerShort: "ค้นหาทำเล, โครงการ...",
        placeholder: "ค้นหาทำเล, โครงการ, ใกล้เซ็นทรัลบางนา, BTS/MRT...",
        searchBtn: "ค้นหา",
        all: "ทั้งหมด",
        buy: "ซื้อ",
        rent: "เช่า",
        popularTitle: "คำค้นหายอดนิยม",
        areasTitle: "ทำเลยอดนิยม",
        transitsTitle: "สถานีรถไฟฟ้า",
        projectsTitle: "โครงการแนะนำ",
        resultsTitle: "ผลลัพธ์แนะนำ",
        noMatch: "กด Enter เพื่อค้นหาทรัพย์ทั้งหมดสำหรับ",
        escHint: "กด ESC เพื่อปิด",
        quickAllProps: "ดูทรัพย์ทั้งหมด",
        quickMap: "ค้นหาบนแผนที่",
        quickStations: "สถานีรถไฟฟ้า",
        quickProjects: "โครงการทั้งหมด",
      };
  }
}

interface NavSpotlightSearchProps {
  variant?: "desktop" | "mobile";
}

export function NavSpotlightSearch({ variant = "desktop" }: NavSpotlightSearchProps) {
  const router = useRouter();
  const { language, langPrefix } = useLanguage();
  const copy = getSpotlightCopy(language);

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [dealType, setDealType] = useState<SearchDealType>("ALL");
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>(() => cachedSpotlightSuggestions || []);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
    // Hydrate instantly from sessionStorage if already loaded in this tab (0ms, 0 network calls)
    const fromSession = cachedSpotlightSuggestions || readSessionSuggestions();
    if (fromSession && fromSession.length > 0) {
      cachedSpotlightSuggestions = fromSession;
      setSuggestions(fromSession);
    }
  }, []);

  const ensureSuggestionsLoaded = useCallback(() => {
    if (cachedSpotlightSuggestions && cachedSpotlightSuggestions.length > 0) {
      setSuggestions(cachedSpotlightSuggestions);
      return;
    }
    setIsLoadingSuggestions(true);
    loadCdnSuggestionsZeroEgress()
      .then((items) => {
        if (items.length > 0) {
          setSuggestions(items);
        } else {
          setSuggestions((prev) => (prev.length > 0 ? prev : FALLBACK_QUICK_CHIPS));
        }
      })
      .finally(() => {
        setIsLoadingSuggestions(false);
      });
  }, []);

  const openModal = useCallback(() => {
    setOpen(true);
    setActiveIndex(-1);
    ensureSuggestionsLoaded();
  }, [ensureSuggestionsLoaded]);

  // Global Cmd+K / Ctrl+K shortcut (only attached once on desktop variant)
  useEffect(() => {
    if (variant !== "desktop") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (next) ensureSuggestionsLoaded();
          return next;
        });
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ensureSuggestionsLoaded, variant]);

  // Autofocus input & lock scroll when modal opens
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const getSuggestionDisplay = useCallback(
    (item: SuggestionItem) => getSmartSuggestionDisplay(item, language, query),
    [language, query],
  );

  // Curated showcase when search is empty: 4 Areas + 4 Transits (1 BTS, 1 MRT, 1 SRT Red, 1 ARL) + 4 Projects
  const curatedShowcase = useMemo(() => {
    const byCount = (a: SuggestionItem, b: SuggestionItem) =>
      (getSuggestionCountForDeal(b, dealType) ?? 0) -
      (getSuggestionCountForDeal(a, dealType) ?? 0);

    const hasDealInventory = (s: SuggestionItem) =>
      dealType === "ALL" || (getSuggestionCountForDeal(s, dealType) ?? 0) > 0;

    const areasAll = suggestions
      .filter((s) => s.type === "area" && !isProjectSuggestion(s))
      .sort(byCount);
    const areas = (areasAll.filter(hasDealInventory).length > 0 ? areasAll.filter(hasDealInventory) : areasAll).slice(0, 4);

    const transitAll = suggestions
      .filter((s) => s.type === "transit" && !/^(ใกล้|near)\s/i.test(s.text))
      .sort(byCount);
    const transitPool = transitAll.filter(hasDealInventory).length > 0 ? transitAll.filter(hasDealInventory) : transitAll;

    const matchTransitBucket = (item: SuggestionItem, bucket: "BTS" | "MRT" | "SRT_RED" | "ARL") => {
      const t = (item.transitType || "").toUpperCase();
      const text = `${item.text} ${item.label || ""} ${item.translations?.en || ""}`.toUpperCase();
      switch (bucket) {
        case "BTS":
          return t === "BTS" || t === "GOLD" || /\bBTS\b|สายสีทอง/.test(text);
        case "MRT":
          return t.startsWith("MRT") || /\bMRT\b|สายสี(เหลือง|ม่วง|ชมพู|ส้ม|น้ำเงิน)/.test(text);
        case "SRT_RED":
          return t === "SRT_RED" || /\bSRT\b|สายสีแดง|RED\s*LINE/.test(text);
        case "ARL":
          return t === "ARL" || /\bARL\b|AIRPORT\s*RAIL|แอร์พอร์ต/.test(text);
      }
    };

    const transits: SuggestionItem[] = [];
    const usedKeys = new Set<string>();
    const addTransit = (item: SuggestionItem | undefined) => {
      if (!item) return;
      const k = `${item.slug || item.text}`.toLowerCase();
      if (usedKeys.has(k)) return;
      usedKeys.add(k);
      transits.push(item);
    };

    for (const bucket of ["BTS", "MRT", "SRT_RED", "ARL"] as const) {
      addTransit(transitPool.find((s) => matchTransitBucket(s, bucket)));
    }
    // Backfill up to 4 stations if any line currently has 0 active listings
    for (const item of transitPool) {
      if (transits.length >= 4) break;
      addTransit(item);
    }

    const projectsAll = suggestions
      .filter((s) => isProjectSuggestion(s))
      .sort(byCount);
    const projects = (projectsAll.filter(hasDealInventory).length > 0 ? projectsAll.filter(hasDealInventory) : projectsAll).slice(0, 4);

    return { areas, transits, projects };
  }, [dealType, suggestions]);

  // 100% Client-side filtering (0ms, Zero Supabase Egress) with typo/spacing resilience
  const filteredResults = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const curated = [
        ...curatedShowcase.areas,
        ...curatedShowcase.transits,
        ...curatedShowcase.projects,
      ];
      return curated.length > 0 ? curated : suggestions.slice(0, 12);
    }
    return suggestions
      .map((item) => {
        const baseScore = scoreSuggestionMatch(item, q);
        if (baseScore <= 0) return { item, score: 0 };
        const dealCount = getSuggestionCountForDeal(item, dealType) ?? 0;
        const dealBoost = dealType !== "ALL" && dealCount > 0 ? 12 : 0;
        return { item, score: baseScore + dealBoost };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((entry) => entry.item);
  }, [curatedShowcase, dealType, query, suggestions]);

  const executeSearch = useCallback(
    (searchText: string) => {
      const trimmed = searchText.trim();
      const params = new URLSearchParams();
      if (trimmed) params.set("keyword", trimmed);
      if (dealType !== "ALL") params.set("listing_type", dealType);
      const qs = params.toString();
      const targetUrl = `${langPrefix}/properties${qs ? `?${qs}` : ""}#properties-list-section`;
      setOpen(false);
      try {
        startProgress();
      } catch {}
      router.push(targetUrl);
      // If user is already on /properties, smooth-scroll straight to the results section
      const existingSection = document.getElementById("properties-list-section");
      if (existingSection) {
        setTimeout(() => {
          existingSection.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 80);
      }
    },
    [dealType, langPrefix, router],
  );

  const handleSelectSuggestion = useCallback(
    (item: SuggestionItem) => {
      // 1. Projects -> dedicated /projects/[slug] page
      if (isProjectSuggestion(item) && item.slug) {
        const params = new URLSearchParams();
        if (dealType !== "ALL") params.set("listing_type", dealType);
        const qs = params.toString();
        const projectUrl = `${langPrefix}/projects/${encodeURIComponent(item.slug)}${qs ? `?${qs}` : ""}`;
        setOpen(false);
        try {
          startProgress();
        } catch {}
        router.push(projectUrl);
        return;
      }

      // 2. Transit stations -> dedicated /near-station/[slug] page
      if (item.type === "transit" && item.slug) {
        const params = new URLSearchParams();
        if (dealType !== "ALL") params.set("listing_type", dealType);
        const qs = params.toString();
        const stationUrl = `${langPrefix}/near-station/${encodeURIComponent(item.slug)}${qs ? `?${qs}` : ""}`;
        setOpen(false);
        try {
          startProgress();
        } catch {}
        router.push(stationUrl);
        return;
      }

      executeSearch(getSuggestionDisplay(item).searchValue);
    },
    [dealType, executeSearch, getSuggestionDisplay, langPrefix, router],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredResults.length === 0 ? -1 : (prev + 1) % filteredResults.length,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredResults.length === 0
          ? -1
          : (prev - 1 + filteredResults.length) % filteredResults.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && filteredResults[activeIndex]) {
        handleSelectSuggestion(filteredResults[activeIndex]);
      } else {
        executeSearch(query);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const renderIcon = (item: SuggestionItem) => {
    const transitLogo = getTransitLogoPath(item);
    if (transitLogo) {
      return (
        <Image
          src={transitLogo}
          alt={item.text}
          width={20}
          height={20}
          className="h-5 w-5 object-contain"
        />
      );
    }
    if (isProjectSuggestion(item)) {
      return <Building2 className="h-4 w-4 text-indigo-600" />;
    }
    switch (item.type) {
      case "transit":
        return <TrainTrack className="h-4 w-4 text-sky-600" />;
      case "feature":
        return <Sparkles className="h-4 w-4 text-amber-500" />;
      default:
        return <MapPin className="h-4 w-4 text-blue-600" />;
    }
  };

  return (
    <>
      {/* Trigger Button (Zero clutter on PublicNav) */}
      {variant === "desktop" ? (
        <button
          type="button"
          onClick={openModal}
          onMouseEnter={ensureSuggestionsLoaded}
          onFocus={ensureSuggestionsLoaded}
          aria-label={copy.searchBtn}
          className="group inline-flex h-9 items-center gap-2 rounded-full border border-slate-200/90 bg-slate-50/80 px-2.5 text-xs font-medium text-slate-500 transition-all hover:border-blue-300 hover:bg-white hover:text-slate-800 hover:shadow-xs xl:px-3.5 cursor-pointer"
        >
          <Search className="h-4 w-4 shrink-0 text-slate-500 transition-colors group-hover:text-blue-600" />
          <span className="hidden xl:inline max-w-[140px] truncate">
            {copy.triggerShort}
          </span>
          <kbd className="hidden xl:inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-400">
            ⌘K
          </kbd>
        </button>
      ) : (
        <button
          type="button"
          onClick={openModal}
          onTouchStart={ensureSuggestionsLoaded}
          aria-label={copy.searchBtn}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100/80 text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-600 active:scale-95 cursor-pointer"
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={2.2} />
        </button>
      )}

      {/* Full-Viewport Portal Modal: Desktop Spotlight + Mobile Bottom Sheet */}
      {mounted &&
        open &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-md animate-in fade-in duration-150 sm:items-start sm:px-4 sm:pt-24"
            onClick={() => setOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label={copy.searchBtn}
          >
            <div
              className="flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200/90 bg-white shadow-[0_24px_70px_-20px_rgba(15,23,42,0.55)] animate-in slide-in-from-bottom duration-200 safe-bottom sm:max-h-[80vh] sm:max-w-2xl sm:rounded-3xl sm:slide-in-from-top-4 sm:zoom-in-95"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Mobile Bottom Sheet Drag Handle */}
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                <div className="h-1.5 w-11 rounded-full bg-slate-200" />
              </div>

              {/* Top Deal Type Tabs + Close */}
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2.5 sm:px-5 sm:py-3">
                <div className="inline-flex rounded-full border border-slate-200/80 bg-slate-50 p-0.5 text-xs font-semibold">
                  {(
                    [
                      { key: "ALL", label: copy.all },
                      { key: "SALE", label: copy.buy },
                      { key: "RENT", label: copy.rent },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setDealType(tab.key)}
                      className={cn(
                        "rounded-full px-3.5 py-1 transition-colors cursor-pointer",
                        dealType === tab.key
                          ? "bg-blue-600 text-white shadow-2xs"
                          : "text-slate-600 hover:text-blue-700",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-[11px] font-medium text-slate-400">
                    {copy.escHint}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Search Input Pill (Matches MagicAiSearch aesthetic) */}
              <div className="shrink-0 p-4 sm:p-5">
                <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50/60 p-1.5 pl-4 transition-all focus-within:border-blue-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-blue-500/10">
                  <Search className="h-5 w-5 shrink-0 text-slate-400" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIndex(-1);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={copy.placeholder}
                    className="w-full bg-transparent text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        inputRef.current?.focus();
                      }}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                      aria-label="Clear"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => executeSearch(query)}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-blue-600 px-4 sm:px-5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-blue-700 cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>{copy.searchBtn}</span>
                  </button>
                </div>
              </div>

              {/* Instant Client-Side Suggestions (Zero Supabase Egress) */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain border-t border-slate-100 px-3 py-3 pb-4 sm:px-5 sm:py-4">
                {!query.trim() && isLoadingSuggestions && suggestions.length === 0 ? (
                  <div className="space-y-4 animate-pulse" aria-busy="true">
                    {[0, 1, 2].map((sectionIdx) => (
                      <div key={sectionIdx}>
                        <div className="mb-2 h-3 w-24 rounded bg-slate-100 mx-2" />
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {[0, 1, 2, 3].map((itemIdx) => (
                            <div
                              key={itemIdx}
                              className="flex items-center gap-3 rounded-xl px-3 py-2"
                            >
                              <div className="h-8 w-8 shrink-0 rounded-lg bg-slate-100" />
                              <div className="flex-1 space-y-1.5">
                                <div className="h-3.5 w-28 rounded bg-slate-100" />
                                <div className="h-2.5 w-20 rounded bg-slate-100/80" />
                              </div>
                              <div className="h-4 w-12 rounded-full bg-slate-100" />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : !query.trim() ? (
                  <div className="space-y-4">
                    {[
                      {
                        key: "areas",
                        title: copy.areasTitle,
                        icon: <MapPin className="h-3.5 w-3.5 text-blue-500" />,
                        items: curatedShowcase.areas,
                        offset: 0,
                      },
                      {
                        key: "transits",
                        title: copy.transitsTitle,
                        icon: <TrainTrack className="h-3.5 w-3.5 text-sky-500" />,
                        items: curatedShowcase.transits,
                        offset: curatedShowcase.areas.length,
                      },
                      {
                        key: "projects",
                        title: copy.projectsTitle,
                        icon: <Building2 className="h-3.5 w-3.5 text-indigo-500" />,
                        items: curatedShowcase.projects,
                        offset: curatedShowcase.areas.length + curatedShowcase.transits.length,
                      },
                    ]
                      .filter((section) => section.items.length > 0)
                      .map((section) => (
                        <div key={section.key} className="min-w-0">
                          <p className="mb-1.5 flex items-center gap-1.5 px-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                            {section.icon}
                            {section.title}
                          </p>
                          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                            {section.items.map((item, idx) => {
                              const { primary, secondaryWithLabel } = getSuggestionDisplay(item);
                              const unitCount = getSuggestionCountForDeal(item, dealType);
                              const isActive = section.offset + idx === activeIndex;
                              return (
                                <li key={`${section.key}-${item.slug || item.text}-${idx}`} className="min-w-0 overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleSelectSuggestion(item)}
                                    className={cn(
                                      "flex w-full min-w-0 items-center gap-2.5 sm:gap-3 rounded-xl px-2.5 sm:px-3 py-2 text-left transition-colors cursor-pointer",
                                      isActive
                                        ? "bg-blue-50 text-blue-700"
                                        : "text-slate-700 hover:bg-slate-50 hover:text-blue-700",
                                    )}
                                  >
                                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/80">
                                      {renderIcon(item)}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-sm font-semibold text-slate-900">
                                        {primary}
                                      </span>
                                      {secondaryWithLabel && (
                                        <span className="block truncate text-[11px] text-slate-400">
                                          {secondaryWithLabel}
                                        </span>
                                      )}
                                    </span>
                                    {unitCount !== null && (
                                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                        {formatUnitCount(unitCount, language)}
                                      </span>
                                    )}
                                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                  </div>
                ) : (
                  <>
                    <p className="mb-2.5 flex items-center gap-1.5 px-2 text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                      <Compass className="h-3.5 w-3.5 text-blue-500" />
                      {copy.resultsTitle}
                    </p>

                    {filteredResults.length > 0 ? (
                      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {filteredResults.map((item, idx) => {
                          const { primary, secondaryWithLabel } = getSuggestionDisplay(item);
                          const unitCount = getSuggestionCountForDeal(item, dealType);
                          const isActive = idx === activeIndex;
                          return (
                            <li key={`${item.type}-${item.label}-${item.slug || item.text}-${idx}`} className="min-w-0 overflow-hidden">
                              <button
                                type="button"
                                onClick={() => handleSelectSuggestion(item)}
                                className={cn(
                                  "flex w-full min-w-0 items-center gap-2.5 sm:gap-3 rounded-xl px-2.5 sm:px-3 py-2.5 text-left transition-colors cursor-pointer",
                                  isActive
                                    ? "bg-blue-50 text-blue-700"
                                    : "text-slate-700 hover:bg-slate-50 hover:text-blue-700",
                                )}
                              >
                                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/80">
                                  {renderIcon(item)}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-semibold text-slate-900">
                                    {primary}
                                  </span>
                                  {secondaryWithLabel && (
                                    <span className="block truncate text-[11px] text-slate-400">
                                      {secondaryWithLabel}
                                    </span>
                                  )}
                                </span>
                                {unitCount !== null && (
                                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                    {formatUnitCount(unitCount, language)}
                                  </span>
                                )}
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <button
                        type="button"
                        onClick={() => executeSearch(query)}
                        className="flex w-full items-center justify-between rounded-xl border border-dashed border-blue-200 bg-blue-50/50 px-4 py-3 text-left text-sm font-medium text-blue-700 transition-colors hover:bg-blue-50 cursor-pointer"
                      >
                        <span>
                          {copy.noMatch} <strong className="font-bold">&ldquo;{query}&rdquo;</strong>
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </button>
                    )}
                  </>
                )}
              </div>

              {/* Compact Quick-Links Footer Bar (1-click jump to main search / map / stations / projects) */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 sm:px-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    {
                      label: copy.quickAllProps,
                      href: `${langPrefix}/properties${dealType !== "ALL" ? `?listing_type=${dealType}` : ""}#properties-list-section`,
                      icon: <LayoutGrid className="h-3.5 w-3.5 text-blue-600" />,
                    },
                    {
                      label: copy.quickMap,
                      href: `${langPrefix}/map`,
                      icon: <MapIcon className="h-3.5 w-3.5 text-emerald-600" />,
                    },
                    {
                      label: copy.quickStations,
                      href: `${langPrefix}/near-station`,
                      icon: <TrainTrack className="h-3.5 w-3.5 text-sky-600" />,
                    },
                    {
                      label: copy.quickProjects,
                      href: `${langPrefix}/projects`,
                      icon: <Building2 className="h-3.5 w-3.5 text-indigo-600" />,
                    },
                  ].map((link) => (
                    <button
                      key={link.href}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        try {
                          startProgress();
                        } catch {}
                        router.push(link.href);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700 cursor-pointer"
                    >
                      {link.icon}
                      <span>{link.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
