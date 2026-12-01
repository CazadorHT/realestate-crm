import * as fuzz from "fuzzball";

export interface ProjectNameInput {
  nameTh?: string | null;
  nameEn?: string | null;
}

export interface ProjectSimilarityCandidate {
  id: string;
  nameTh: string;
  nameEn: string;
  slug?: string | null;
  developer?: string | null;
  province?: string | null;
  district?: string | null;
  subdistrict?: string | null;
  googleMapsUrl?: string | null;
  facilities?: string[] | null;
}

export interface SimilarProjectMatch extends ProjectSimilarityCandidate {
  score: number; // 0-100
  matchType: "exact" | "similar";
}

const THAI_DIGITS: Record<string, string> = {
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

const ROMAN_PHASE_MAP: Record<string, string> = {
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
};

const OPPOSITE_DIRECTION_PAIRS: Array<[RegExp, RegExp]> = [
  [/(?:east|อีสต์)/i, /(?:west|เวสต์)/i],
  [/(?:north|นอร์ธ|นอร์ท)/i, /(?:south|เซาท์|เซาธ์)/i],
];

function normalizeThaiDigits(str: string): string {
  return str.replace(/[๐-๙]/g, (d) => THAI_DIGITS[d] || d);
}

/**
 * Strips parenthetical English/Thai annotations such as "นายน์ บาย แสนสิริ (Nye by Sansiri)"
 * when computing pure-name similarity so redundant parens don't skew the score.
 */
function stripParentheses(str: string): string {
  return str.replace(/\([^)]*\)/g, " ");
}

/**
 * Compact normalization: lowercase, Thai digits -> Arabic digits,
 * remove all spaces, hyphens/en-dashes/em-dashes, and punctuation.
 */
export function normalizeProjectNameCompact(str?: string | null): string {
  if (!str) return "";
  return normalizeThaiDigits(stripParentheses(str))
    .toLowerCase()
    .replace(/[\s\-–—−_.,/\\@&'"`~!?:;+()[\]{}|]+/g, "")
    .trim();
}

/**
 * Extracts all distinguishing numbers (phase numbers, trailing 1/2/3/4, km numbers, soi numbers,
 * and standalone Roman numerals II-VI) in order.
 */
export function extractProjectNumberSignature(str?: string | null): string[] {
  if (!str) return [];
  const cleaned = normalizeThaiDigits(stripParentheses(str)).toLowerCase();
  const tokens = cleaned.match(/\d+|\b(?:ii|iii|iv|v|vi)\b/g) || [];
  return tokens.map((token) => {
    if (ROMAN_PHASE_MAP[token]) return ROMAN_PHASE_MAP[token];
    const parsed = Number(token);
    return Number.isFinite(parsed) ? String(parsed) : token;
  });
}

function hasOppositeDirection(a: string, b: string): boolean {
  return OPPOSITE_DIRECTION_PAIRS.some(
    ([p1, p2]) =>
      (p1.test(a) && p2.test(b)) || (p2.test(a) && p1.test(b)),
  );
}

/**
 * Calculates similarity (0-100) between an input project name (TH/EN) and an existing project.
 * Automatically returns 0 when:
 * - Numeric signatures differ (e.g. "The City Bangna" vs "The City Bangna 2" vs "3",
 *   "Mantana 1 KM.7" vs "Mantana 2 KM.7", "Centro Bangna" vs "Phase 2")
 * - Opposite directional wings are present (e.g. "Park East" vs "Park West")
 */
export function calculateProjectSimilarity(
  input: ProjectNameInput,
  candidate: ProjectNameInput,
): { score: number; matchType: "exact" | "similar" | "none" } {
  const inputTh = (input.nameTh || "").trim();
  const inputEn = (input.nameEn || "").trim();
  const candTh = (candidate.nameTh || "").trim();
  const candEn = (candidate.nameEn || "").trim();

  if (!inputTh && !inputEn) return { score: 0, matchType: "none" };
  if (!candTh && !candEn) return { score: 0, matchType: "none" };

  // Guard 1: Opposite directions (East vs West, North vs South)
  if (hasOppositeDirection(`${inputTh} ${inputEn}`, `${candTh} ${candEn}`)) {
    return { score: 0, matchType: "none" };
  }

  // Guard 2: Numeric / Phase signature must match when both sides have that language
  const inputNumsEn = extractProjectNumberSignature(inputEn);
  const candNumsEn = extractProjectNumberSignature(candEn);
  const inputNumsTh = extractProjectNumberSignature(inputTh);
  const candNumsTh = extractProjectNumberSignature(candTh);

  if (inputEn && candEn && inputNumsEn.join(",") !== candNumsEn.join(",")) {
    return { score: 0, matchType: "none" };
  }
  if (inputTh && candTh && inputNumsTh.join(",") !== candNumsTh.join(",")) {
    return { score: 0, matchType: "none" };
  }
  // Cross-language numeric guard when user only typed one language so far
  if (!inputEn && inputTh && candEn && !candTh && inputNumsTh.join(",") !== candNumsEn.join(",")) {
    return { score: 0, matchType: "none" };
  }
  if (!inputTh && inputEn && candTh && !candEn && inputNumsEn.join(",") !== candNumsTh.join(",")) {
    return { score: 0, matchType: "none" };
  }

  const compactInputTh = normalizeProjectNameCompact(inputTh);
  const compactCandTh = normalizeProjectNameCompact(candTh);
  const compactInputEn = normalizeProjectNameCompact(inputEn);
  const compactCandEn = normalizeProjectNameCompact(candEn);

  const scoreTh =
    compactInputTh.length >= 2 && compactCandTh.length >= 2
      ? fuzz.ratio(compactInputTh, compactCandTh)
      : 0;

  const scoreEn =
    compactInputEn.length >= 2 && compactCandEn.length >= 2
      ? fuzz.ratio(compactInputEn, compactCandEn)
      : 0;

  // Also check cross-match in case user typed English into the Thai box (or vice versa)
  const scoreCross1 =
    compactInputTh.length >= 2 && compactCandEn.length >= 2
      ? fuzz.ratio(compactInputTh, compactCandEn)
      : 0;
  const scoreCross2 =
    compactInputEn.length >= 2 && compactCandTh.length >= 2
      ? fuzz.ratio(compactInputEn, compactCandTh)
      : 0;

  const score = Math.max(scoreTh, scoreEn, scoreCross1, scoreCross2);

  if (score >= 100) {
    return { score: 100, matchType: "exact" };
  }
  if (score >= 88) {
    return { score, matchType: "similar" };
  }
  return { score, matchType: "none" };
}

export function findSimilarProjects(
  input: ProjectNameInput,
  candidates: readonly ProjectSimilarityCandidate[],
  options?: { threshold?: number; limit?: number; excludeId?: string },
): SimilarProjectMatch[] {
  const threshold = options?.threshold ?? 88;
  const limit = options?.limit ?? 5;
  const excludeId = options?.excludeId;

  const results: SimilarProjectMatch[] = [];

  for (const candidate of candidates) {
    if (excludeId && candidate.id === excludeId) continue;

    const { score, matchType } = calculateProjectSimilarity(input, candidate);
    if (score >= threshold && matchType !== "none") {
      results.push({
        ...candidate,
        score,
        matchType,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
