import { LOGO_PATHS } from "@/components/public/near-station/helpers/station-selector-helpers";
import { stripProximityPrefix } from "@/lib/search-config";

import { swapKeyboardLayout, damerauLevenshtein } from "@/lib/search-normalize";

export interface SuggestionItem {
  text: string;
  type: "landmark" | "transit" | "area" | "feature";
  label: string;
  slug?: string;
  transitType?: string;
  count?: number;
  saleCount?: number;
  rentCount?: number;
  translations?: {
    th?: string;
    en?: string;
    cn?: string;
    ru?: string;
  };
}

export type SearchDealType = "ALL" | "SALE" | "RENT";

const THAI_DIGIT_MAP: Record<string, string> = {
  "๐": "0",
  "๑": "1",
  "๒": "2",
  "๓": "3",
  "๔": "4",
  "๕": "5",
  "๖": "6",
  "๗": "7",
  "๘": "8",
  "๙": "9",
};

const EN_ALIAS_REPLACEMENTS: Array<[RegExp, string]> = [
  [/thonglor/g, "thonglo"],
  [/asoke/g, "asok"],
  [/ekkamai/g, "ekamai"],
  [/onnuch/g, "onnut"],
  [/phromphong/g, "prompong"],
  [/sathorn/g, "sathon"],
  [/latphrao/g, "ladprao"],
  [/ratchada/g, "rachada"],
  [/phayathai/g, "payathai"],
];

export function isProjectSuggestion(item: SuggestionItem): boolean {
  return (
    item.label === "โครงการ" ||
    /โครงการ|project/i.test(item.label || "")
  );
}

export function getTransitLogoPath(item: SuggestionItem): string | null {
  if (item.transitType) {
    const key = item.transitType.toUpperCase();
    if (LOGO_PATHS[key]) return LOGO_PATHS[key];
  }

  const combined = `${item.text} ${item.label || ""} ${item.translations?.th || ""} ${item.translations?.en || ""}`;
  const upper = combined.toUpperCase();

  if (/\bARL\b|AIRPORT\s*RAIL|แอร์พอร์ต/.test(upper)) return LOGO_PATHS.ARL;
  if (/\bBRT\b/.test(upper)) return LOGO_PATHS.BRT;
  if (/\bSRT\b|สายสีแดง|RED\s*LINE/.test(upper)) return LOGO_PATHS.SRT_RED;
  if (/สายสีเหลือง|YELLOW\s*LINE/.test(upper)) return LOGO_PATHS.MRT_YELLOW;
  if (/สายสีชมพู|PINK\s*LINE/.test(upper)) return LOGO_PATHS.MRT_PINK;
  if (/สายสีม่วง|PURPLE\s*LINE/.test(upper)) return LOGO_PATHS.MRT_PURPLE;
  if (/สายสีส้ม|ORANGE\s*LINE/.test(upper)) return LOGO_PATHS.MRT_ORANGE;
  if (/\bMRT\b/.test(upper)) return LOGO_PATHS.MRT;
  if (/\bBTS\b|สายสีทอง|GOLD\s*LINE/.test(upper)) return LOGO_PATHS.BTS;

  if (item.type === "transit" || /รถไฟฟ้า|สถานี/.test(item.label || "")) {
    return LOGO_PATHS.BTS;
  }
  return null;
}

export function normalizeSearchBase(value: string): string {
  return value
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/[๐-๙]/g, (d) => THAI_DIGIT_MAP[d] ?? d)
    .trim();
}

export function normalizeSearchCompact(value: string): string {
  let out = normalizeSearchBase(value).replace(/[\s\-–—._/()'",:&+]+/g, "");
  for (const [pattern, replacement] of EN_ALIAS_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function normalizeSearchNoTones(value: string): string {
  // Strip Thai tone marks & karan (่ ้ ๊ ๋ ์) so typing without tone marks still matches
  return normalizeSearchCompact(value).replace(/[\u0E48-\u0E4C]/g, "");
}

function scoreSuggestionRaw(values: string[], rawQuery: string): number {
  const cleanedQuery = stripProximityPrefix(rawQuery);
  const qBase = normalizeSearchBase(cleanedQuery);
  const qCompact = normalizeSearchCompact(cleanedQuery);
  const qNoTones = normalizeSearchNoTones(cleanedQuery);
  if (!qBase) return 0;

  let best = 0;

  for (const val of values) {
    const vBase = normalizeSearchBase(val);
    const vCompact = normalizeSearchCompact(val);

    if (vBase === qBase || (qCompact && vCompact === qCompact)) {
      best = Math.max(best, 110);
      continue;
    }
    if (vBase.startsWith(qBase) || (qCompact && vCompact.startsWith(qCompact))) {
      best = Math.max(best, 100);
      continue;
    }
    if (vBase.includes(` ${qBase}`) || vBase.includes(`-${qBase}`) || vBase.includes(`(${qBase}`)) {
      best = Math.max(best, 90);
      continue;
    }
    if (vBase.includes(qBase)) {
      best = Math.max(best, 85);
      continue;
    }
    if (qCompact && vCompact.includes(qCompact)) {
      best = Math.max(best, 75);
      continue;
    }
    if (qNoTones.length >= 2) {
      const vNoTones = normalizeSearchNoTones(val);
      if (vNoTones.startsWith(qNoTones)) {
        best = Math.max(best, 65);
      } else if (vNoTones.includes(qNoTones)) {
        best = Math.max(best, 55);
      }
    }
  }

  // Multi-token match across all translations combined (e.g. "ideo 93", "เดอะ บางนา", "city บางนา")
  if (best === 0) {
    const tokens = qBase.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      const combinedCompact = values.map(normalizeSearchCompact).join(" ");
      const combinedNoTones = values.map(normalizeSearchNoTones).join(" ");
      const allCompactMatch = tokens.every((t) => {
        const tc = normalizeSearchCompact(t);
        return !tc || combinedCompact.includes(tc);
      });
      if (allCompactMatch) {
        best = 60;
      } else {
        const allNoTonesMatch = tokens.every((t) => {
          const tn = normalizeSearchNoTones(t);
          return !tn || combinedNoTones.includes(tn);
        });
        if (allNoTonesMatch) {
          best = 45;
        }
      }
    }
  }

  // Typo-tolerant token fallback (Damerau-Levenshtein: handles "ideo moby", "rythm asok", "the lnie 71")
  if (best === 0 && qCompact.length >= 4) {
    const qTokens = qBase.split(/\s+/).filter(Boolean);
    const vTokens = Array.from(
      new Set(
        values
          .flatMap((v) => normalizeSearchBase(v).split(/\s+/))
          .filter((t) => t.length >= 2),
      ),
    );
    if (qTokens.length > 0 && vTokens.length > 0) {
      let matched = 0;
      let penalty = 0;
      for (const qt of qTokens) {
        if (vTokens.some((vt) => vt.includes(qt))) {
          matched++;
          continue;
        }
        if (qt.length >= 4) {
          const maxDist = qt.length >= 7 ? 2 : 1;
          let bestDist = maxDist + 1;
          for (const vt of vTokens) {
            const d = damerauLevenshtein(qt, vt, maxDist);
            if (d < bestDist) bestDist = d;
            if (bestDist === 1) break;
          }
          if (bestDist <= maxDist) {
            matched++;
            penalty += bestDist * 8;
          }
        }
      }
      if (matched === qTokens.length) {
        best = Math.max(25, 42 - penalty);
      }
    }
  }

  return best;
}

export function scoreSuggestionMatch(item: SuggestionItem, rawQuery: string): number {
  const trimmed = rawQuery.trim();
  if (!trimmed) return 0;

  const values: string[] = [item.text];
  if (item.translations) {
    for (const val of Object.values(item.translations)) {
      if (typeof val === "string" && val.trim()) values.push(val);
    }
  }

  let best = scoreSuggestionRaw(values, trimmed);

  // Keyboard layout swap fallback (Kedmanee TH ↔ EN, e.g. "รกำน" -> "ideo", "mvwlsj" -> "ทองหล่อ")
  if (best === 0 && trimmed.length >= 2) {
    const swapped = swapKeyboardLayout(trimmed);
    if (swapped) {
      const swappedScore = scoreSuggestionRaw(values, swapped);
      if (swappedScore > 0) {
        best = Math.max(20, swappedScore - 15);
      }
    }
  }

  if (best === 0) return 0;

  // Gentle tie-breaker boost for higher inventory count & shorter cleaner labels
  if (typeof item.count === "number" && item.count > 0) {
    best += Math.min(Math.log10(item.count + 1) * 3, 6);
  }
  best -= Math.min(item.text.length * 0.05, 3);

  return best;
}

export interface SmartSuggestionDisplay {
  primary: string;
  secondaryName: string | null;
  secondaryWithLabel: string;
  searchValue: string;
}

const LOCALIZED_LABEL_MAP: Record<string, { en: string; cn: string; ru: string }> = {
  "ย่านยอดนิยม": { en: "Popular Area", cn: "热门区域", ru: "Популярный район" },
  "ทำเลย่อย": { en: "Neighborhood", cn: "子区域", ru: "Микрорайон" },
  "โครงการ": { en: "Project", cn: "楼盘", ru: "ЖК" },
  "สถานที่ใกล้เคียง": { en: "Landmark", cn: "周边地标", ru: "Ориентир" },
  "ทำเลใกล้เคียง": { en: "Nearby Area", cn: "周边区域", ru: "Рядом" },
  "เงื่อนไขพิเศษ": { en: "Special Feature", cn: "特色房源", ru: "Особенность" },
  "รถไฟฟ้า BTS": { en: "BTS Skytrain", cn: "BTS 轻轨", ru: "BTS" },
  "รถไฟฟ้าสายสีทอง": { en: "Gold Line", cn: "金线", ru: "Золотая линия" },
  "รถไฟฟ้า MRT": { en: "MRT Blue Line", cn: "MRT 蓝线", ru: "MRT" },
  "MRT สายสีม่วง": { en: "MRT Purple Line", cn: "MRT 紫线", ru: "MRT Фиолетовая" },
  "MRT สายสีเหลือง": { en: "MRT Yellow Line", cn: "MRT 黄线", ru: "MRT Жёлтая" },
  "MRT สายสีชมพู": { en: "MRT Pink Line", cn: "MRT 粉线", ru: "MRT Розовая" },
  "MRT สายสีส้ม": { en: "MRT Orange Line", cn: "MRT 橙线", ru: "MRT Оранжевая" },
  "รถไฟฟ้าสายสีแดง": { en: "SRT Red Line", cn: "SRT 红线", ru: "SRT Красная" },
  "แอร์พอร์ต เรลลิงก์": { en: "Airport Rail Link", cn: "机场快线", ru: "Аэропорт Линк" },
  "รถไฟฟ้า": { en: "Transit Station", cn: "轨交站点", ru: "Станция" },
  "สถานีรถไฟฟ้า": { en: "Transit Station", cn: "轨交站点", ru: "Станция" },
  "BRT": { en: "BRT", cn: "BRT", ru: "BRT" },
};

export function localizeSuggestionLabel(label: string, language: string): string {
  if (!label || language === "th") return label;
  const mapped = LOCALIZED_LABEL_MAP[label.trim()];
  if (!mapped) return label;
  if (language === "cn") return mapped.cn;
  if (language === "ru") return mapped.ru;
  return mapped.en;
}

/**
 * Removes redundant parenthetical suffixes such as:
 * - "BTS 东罗 (Thong Lo)" -> "BTS 东罗"
 * - "SRT 拉席 (红线) (Lak Si (Red Line))" -> "SRT 拉席"
 * - "ARL 目甲讪 (ARL) (Makkasan (ARL))" -> "ARL 目甲讪"
 * - "เดอะ โมนูเมนต์ ทองหล่อ (The Monument Thong Lo)" -> "เดอะ โมนูเมนต์ ทองหล่อ"
 */
export function cleanRedundantParens(value: string): string {
  let out = value.trim();
  // Iteratively strip parenthetical suffixes (including nested parens like "(Lak Si (Red Line))")
  for (let i = 0; i < 4; i++) {
    const next = out.replace(/\s*\([^()]*\)/g, "").trim();
    if (!next || next === out) break;
    out = next;
  }
  return out;
}

export function getSmartSuggestionDisplay(
  item: SuggestionItem,
  language: string,
  rawQuery: string,
): SmartSuggestionDisplay {
  const thRaw = (item.translations?.th || item.text || "").trim();
  const enRaw = (item.translations?.en || "").trim();
  const localizedRaw = (
    item.translations?.[language as keyof NonNullable<SuggestionItem["translations"]>] ||
    item.text ||
    ""
  ).trim();

  const th = cleanRedundantParens(thRaw);
  const en = cleanRedundantParens(enRaw);
  const localized = cleanRedundantParens(localizedRaw);

  const hasDistinctEn = Boolean(en) && en.toLowerCase() !== th.toLowerCase();
  const trimmedQuery = rawQuery.trim();
  const isThaiQuery = trimmedQuery.length > 0 && /[\u0E00-\u0E7F]/.test(trimmedQuery);
  const isEnglishQuery =
    trimmedQuery.length > 0 && /[a-zA-Z]/.test(trimmedQuery) && !isThaiQuery;

  const localizedLabel = localizeSuggestionLabel(item.label, language);

  const buildResult = (
    primary: string,
    secondaryName: string | null,
    searchValue: string,
  ): SmartSuggestionDisplay => {
    const cleanSecondary =
      secondaryName && secondaryName.toLowerCase() !== primary.toLowerCase()
        ? secondaryName
        : null;
    const subParts: string[] = [];
    if (cleanSecondary) subParts.push(cleanSecondary);
    if (localizedLabel) subParts.push(localizedLabel);
    return {
      primary,
      secondaryName: cleanSecondary,
      secondaryWithLabel: subParts.join(" · "),
      searchValue,
    };
  };

  // Projects:
  // - Non-Thai locale (en/cn/ru): show EN primary and HIDE Thai secondary name (unless user typed Thai)
  // - Thai locale: EN primary by default, flip to TH primary when user actively types Thai
  if (isProjectSuggestion(item)) {
    if (isThaiQuery && th) {
      return buildResult(th, hasDistinctEn ? en : null, th);
    }
    const primary = en || th || item.text;
    const showThaiSecondary = language === "th" && hasDistinctEn;
    return buildResult(primary, showThaiSecondary ? th : null, primary);
  }

  // Areas & Transit:
  // - If user is actively typing English on Thai locale, flip EN to primary and TH to secondary
  if (language === "th" && isEnglishQuery && en) {
    return buildResult(en, hasDistinctEn ? th : null, en);
  }

  if (language === "th") {
    return buildResult(th || en, hasDistinctEn ? en : null, th || en);
  }

  // Non-Thai locales (en / cn / ru): show localized primary + EN secondary (only if distinct), NEVER leak Thai
  const primary = localized || en || th;
  const secondary =
    en && primary.toLowerCase() !== en.toLowerCase() ? en : null;

  return buildResult(primary, secondary, en || primary);
}

export function getSuggestionCountForDeal(
  item: SuggestionItem,
  dealType: SearchDealType = "ALL",
): number | null {
  const val =
    dealType === "SALE"
      ? item.saleCount
      : dealType === "RENT"
        ? item.rentCount
        : item.count;
  return typeof val === "number" && val > 0 ? val : null;
}

export function formatUnitCount(count: number, language: string): string {
  const formatted = count.toLocaleString();
  switch (language) {
    case "en":
      return `${formatted} ${count === 1 ? "unit" : "units"}`;
    case "cn":
      return `${formatted} 套`;
    case "ru":
      return `${formatted} объ.`;
    default:
      return `${formatted} ยูนิต`;
  }
}
