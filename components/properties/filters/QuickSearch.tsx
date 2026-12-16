"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { Search, Loader2, X, Building2, Compass } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import {
  getCrmSearchSuggestionsAction,
  type CrmSearchSuggestion,
} from "@/features/properties/actions/search-suggestions";
import {
  normalizeSearchKey,
  compactSearchKey,
  tokenizeSearchKey,
  stripThaiDiacritics,
  swapKeyboardLayout,
  scoreFuzzyField,
  type FuzzyCandidate,
} from "@/lib/search-normalize";

interface IndexedSuggestion extends CrmSearchSuggestion {
  normTh: string;
  normEn: string;
  normSlug: string;
  thCandidate: FuzzyCandidate;
  enCandidate: FuzzyCandidate;
  slugCandidate: FuzzyCandidate;
}

function buildCandidate(text: string): FuzzyCandidate {
  const norm = normalizeSearchKey(text);
  const compact = norm.replace(/\s+/g, "");
  return {
    norm,
    compact,
    tokens: norm ? norm.split(" ").filter(Boolean) : [],
    noToneCompact: stripThaiDiacritics(compact),
  };
}

// Module-level cache so suggestions load once per browser session
let cachedIndexedSuggestions: IndexedSuggestion[] | null = null;
let fetchSuggestionsPromise: Promise<IndexedSuggestion[]> | null = null;

function indexSuggestions(items: CrmSearchSuggestion[]): IndexedSuggestion[] {
  return items.map((item) => {
    const thCandidate = buildCandidate(item.th);
    const enCandidate = buildCandidate(item.en);
    const slugCandidate = buildCandidate(item.slug || "");
    return {
      ...item,
      normTh: thCandidate.norm,
      normEn: enCandidate.norm,
      normSlug: slugCandidate.norm,
      thCandidate,
      enCandidate,
      slugCandidate,
    };
  });
}

async function loadCrmSuggestions(): Promise<IndexedSuggestion[]> {
  if (cachedIndexedSuggestions) return cachedIndexedSuggestions;
  if (fetchSuggestionsPromise) return fetchSuggestionsPromise;

  fetchSuggestionsPromise = getCrmSearchSuggestionsAction()
    .then((items) => {
      const indexed = indexSuggestions(Array.isArray(items) ? items : []);
      cachedIndexedSuggestions = indexed;
      return indexed;
    })
    .catch((err) => {
      console.warn("[QuickSearch] Failed to load CRM suggestions:", err);
      fetchSuggestionsPromise = null;
      return [];
    });

  return fetchSuggestionsPromise;
}

interface QuickSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSearch: (qOverride?: string, projectIdOverride?: string) => void;
  isPending?: boolean;
}

export function QuickSearch({
  value,
  onChange,
  onSearch,
  isPending,
}: QuickSearchProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const [suggestions, setSuggestions] = useState<IndexedSuggestion[]>(
    () => cachedIndexedSuggestions || [],
  );
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const ensureSuggestionsLoaded = useCallback(() => {
    if (cachedIndexedSuggestions) {
      if (suggestions.length === 0) setSuggestions(cachedIndexedSuggestions);
      return;
    }
    loadCrmSuggestions().then((data) => {
      setSuggestions(data);
    });
  }, [suggestions.length]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredSuggestions = useMemo(() => {
    if (suggestions.length === 0) return [];

    const rawQuery = value.trim();
    if (!rawQuery) {
      // Show a clean initial list of projects + areas when focused with empty input
      const topProjects = suggestions.filter((s) => s.type === "project").slice(0, 8);
      const topAreas = suggestions.filter((s) => s.type === "area").slice(0, 4);
      return [...topProjects, ...topAreas];
    }

    const qNorm = normalizeSearchKey(rawQuery);
    const qCompact = compactSearchKey(rawQuery);
    const qTokens = tokenizeSearchKey(rawQuery);
    const qNoToneCompact = stripThaiDiacritics(qCompact);

    // Optional keyboard layout swap (e.g. "รกำน" -> "ideo", "lkmy" -> "สาทร")
    const swapped = rawQuery.length >= 2 ? swapKeyboardLayout(rawQuery) : "";
    const swappedNorm = swapped ? normalizeSearchKey(swapped) : "";
    const swappedCompact = swapped ? compactSearchKey(swapped) : "";
    const swappedTokens = swapped ? tokenizeSearchKey(swapped) : [];
    const swappedNoTone = swapped ? stripThaiDiacritics(swappedCompact) : "";

    if (!qNorm && !qCompact && !swappedCompact) return [];

    const scored: { item: IndexedSuggestion; score: number }[] = [];

    for (const item of suggestions) {
      let bestFieldScore = Math.max(
        scoreFuzzyField(qNorm, qCompact, qTokens, qNoToneCompact, item.thCandidate),
        scoreFuzzyField(qNorm, qCompact, qTokens, qNoToneCompact, item.enCandidate),
        scoreFuzzyField(qNorm, qCompact, qTokens, qNoToneCompact, item.slugCandidate),
      );

      // Try swapped keyboard layout as a fallback (slightly lower weight)
      if (bestFieldScore === 0 && swappedCompact.length >= 2) {
        const swappedScore = Math.max(
          scoreFuzzyField(swappedNorm, swappedCompact, swappedTokens, swappedNoTone, item.thCandidate),
          scoreFuzzyField(swappedNorm, swappedCompact, swappedTokens, swappedNoTone, item.enCandidate),
          scoreFuzzyField(swappedNorm, swappedCompact, swappedTokens, swappedNoTone, item.slugCandidate),
        );
        if (swappedScore > 0) {
          bestFieldScore = Math.max(15, swappedScore - 15);
        }
      }

      if (bestFieldScore === 0) continue;

      let score = bestFieldScore;

      // Prioritize projects over areas for CRM workflow
      if (item.type === "project") {
        score += 35;
      }

      // Slightly prefer shorter, more exact names
      const shortestLen = Math.min(
        item.th.length || 999,
        item.en.length || 999,
      );
      score -= Math.min(shortestLen * 0.15, 10);

      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 20).map((s) => s.item);
  }, [suggestions, value]);

  const getDisplayInfo = useCallback(
    (item: IndexedSuggestion) => {
      const qNorm = normalizeSearchKey(value);
      const hasDifferentEn =
        Boolean(item.en) && item.en.toLowerCase() !== item.th.toLowerCase();
      const isInputEnglish = Boolean(
        value.trim() && /^[a-z0-9\s\-–—_,&().'/]+$/i.test(value.trim()),
      );
      const matchesEn = Boolean(qNorm && item.normEn && item.normEn.includes(qNorm));
      const preferEn = isEn || matchesEn || (isInputEnglish && hasDifferentEn);

      if (preferEn) {
        return {
          primary: item.en || item.th,
          secondary: hasDifferentEn ? item.th : null,
          valueToSelect: item.en || item.th,
        };
      }
      return {
        primary: item.th || item.en,
        secondary: hasDifferentEn ? item.en : null,
        valueToSelect: item.th || item.en,
      };
    },
    [value, isEn],
  );

  const executeSearch = useCallback(
    (overrideVal?: string, projectIdOverride?: string) => {
      const nextVal = typeof overrideVal === "string" ? overrideVal : value;
      setIsOpen(false);
      setHighlightedIndex(-1);
      onSearch(nextVal.trim(), projectIdOverride ?? "");
    },
    [value, onSearch],
  );

  const handleSelectSuggestion = (item: IndexedSuggestion) => {
    const info = getDisplayInfo(item);
    onChange(info.valueToSelect);
    executeSearch(info.valueToSelect, item.type === "project" ? item.projectId || "" : "");
  };

  const handleClear = () => {
    onChange("");
    setHighlightedIndex(-1);
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("q") || urlParams.get("projectId")) {
      executeSearch("", "");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (!isOpen) {
        setIsOpen(true);
        ensureSuggestionsLoaded();
        return;
      }
      if (filteredSuggestions.length > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev < filteredSuggestions.length - 1 ? prev + 1 : 0,
        );
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (isOpen && filteredSuggestions.length > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : filteredSuggestions.length - 1,
        );
      }
      return;
    }

    if (e.key === "Escape") {
      setIsOpen(false);
      setHighlightedIndex(-1);
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      if (isOpen && highlightedIndex >= 0 && filteredSuggestions[highlightedIndex]) {
        handleSelectSuggestion(filteredSuggestions[highlightedIndex]);
      } else {
        executeSearch();
      }
    }
  };

  const hasText = Boolean(value.trim());

  return (
    <div ref={containerRef} className="relative flex-1 group">
      <div className="relative flex items-center h-9 rounded-full bg-white border border-slate-200 shadow-xs transition-all duration-200 focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-400 pl-3 pr-1">
        <div className="text-slate-400 group-focus-within:text-blue-600 transition-colors shrink-0 pointer-events-none">
          <Search className="h-3.5 w-3.5" />
        </div>

        <Input
          autoComplete="off"
          placeholder={
            isEn
              ? "Search project (TH/EN), title, location, ID..."
              : "ค้นหาชื่อโครงการ (ไทย/อังกฤษ), ชื่อทรัพย์, ทำเล, รหัส..."
          }
          value={value}
          onFocus={() => {
            setIsOpen(true);
            ensureSuggestionsLoaded();
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
            ensureSuggestionsLoaded();
          }}
          onKeyDown={handleKeyDown}
          className="border-none shadow-none focus-visible:ring-0 h-full flex-1 min-w-0 bg-transparent text-xs font-medium px-2 placeholder:text-slate-400"
        />

        <div className="flex items-center gap-1 shrink-0 h-full py-1">
          {Boolean(value) && (
            <button
              type="button"
              onClick={handleClear}
              className="h-6 w-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title={isEn ? "Clear search" : "ล้างคำค้นหา"}
              aria-label={isEn ? "Clear search" : "ล้างคำค้นหา"}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => executeSearch()}
            disabled={isPending}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 px-3 h-full rounded-full font-semibold text-[11px] transition-all duration-200 cursor-pointer shrink-0 border-0",
              hasText
                ? "bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 text-white shadow-xs"
                : "bg-slate-100 hover:bg-slate-200/80 text-slate-600",
            )}
          >
            {isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Search className="h-3 w-3" />
            )}
            <span>{isEn ? "Search" : "ค้นหา"}</span>
          </button>
        </div>
      </div>

      {/* Smart Autocomplete Dropdown (TH/EN + Hyphen-tolerant) */}
      {isOpen && filteredSuggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200/90 rounded-2xl shadow-xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-1 duration-150 p-1.5 flex flex-col">
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between gap-2 border-b border-slate-100 mb-1 shrink-0">
            <span className="truncate">
              {hasText
                ? isEn
                  ? "Matching Projects & Areas"
                  : "โครงการและทำเลที่ตรงกัน"
                : isEn
                  ? "Projects & Popular Areas"
                  : "โครงการและทำเลในระบบ"}
            </span>
            <span className="text-blue-600 font-normal shrink-0">
              {isEn ? "Click or Enter" : "คลิกเลือก หรือกด Enter"}
            </span>
          </div>

          <div className="max-h-[300px] overflow-y-auto overscroll-contain pr-0.5 space-y-0.5">
            {filteredSuggestions.map((item, idx) => {
              const info = getDisplayInfo(item);
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    // Prevent input blur before click registers
                    e.preventDefault();
                  }}
                  onClick={() => handleSelectSuggestion(item)}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl transition-colors text-left cursor-pointer group/item",
                    isHighlighted
                      ? "bg-blue-50 text-blue-950"
                      : "hover:bg-slate-50 text-slate-700",
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0 mr-2 flex-1">
                    {item.type === "project" ? (
                      <Building2 className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    ) : (
                      <Compass className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs truncate font-medium text-slate-800 group-hover/item:text-blue-950 leading-tight">
                        {info.primary}
                      </span>
                      {info.secondary && (
                        <span className="text-[11px] text-slate-400 truncate leading-tight mt-0.5">
                          {info.secondary}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      "text-[10px] px-2 py-0.5 rounded-md font-semibold shrink-0",
                      item.type === "project"
                        ? "bg-indigo-50 text-indigo-700"
                        : "bg-blue-50 text-blue-700",
                    )}
                  >
                    {item.type === "project"
                      ? isEn
                        ? "Project"
                        : "โครงการ"
                      : isEn
                        ? "Area"
                        : "ทำเล"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
