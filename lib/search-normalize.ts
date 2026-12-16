/**
 * Shared smart search normalization helpers for Thai/English real estate queries.
 *
 * Handles inconsistent punctuation (hyphens `-`, en/em dashes, slashes, dots, etc.),
 * inconsistent spacing, and letter↔digit boundaries so queries like:
 *   - "Niche Mono Sukhumvit-Bearing" vs "Niche Mono Sukhumvit Bearing"
 *   - "เดอะ ไลน์ สุขุมวิท-71" vs "เดอะ ไลน์ สุขุมวิท 71" vs "เดอะไลน์สุขุมวิท71"
 * match reliably in both client autocomplete and PostgreSQL `ilike` queries.
 */

const SEPARATOR_REGEX = /[-–—_/\\.,()[\]'"@&+:;!?|]+/g;

/**
 * Normalize text for token & substring comparison:
 * - lowercases
 * - turns hyphens/punctuation into spaces
 * - inserts spaces at letter↔digit boundaries (Thai + Latin)
 * - collapses whitespace
 */
export function normalizeSearchKey(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(SEPARATOR_REGEX, " ")
    .replace(/([ก-ฮ\u0E30-\u0E4Ea-z])(\d)/g, "$1 $2")
    .replace(/(\d)([ก-ฮ\u0E30-\u0E4Ea-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Fully compacted comparison key (all spaces & punctuation removed).
 * Ideal for matching "Sukhumvit-Bearing" ↔ "Sukhumvit Bearing" ↔ "SukhumvitBearing".
 */
export function compactSearchKey(text: string): string {
  return normalizeSearchKey(text).replace(/\s+/g, "");
}

/**
 * Splits normalized text into non-empty search tokens.
 */
export function tokenizeSearchKey(text: string): string[] {
  const normalized = normalizeSearchKey(text);
  return normalized ? normalized.split(" ").filter(Boolean) : [];
}

/**
 * Builds a PostgREST-safe fuzzy `ilike` pattern (without outer `%`) where
 * hyphens, punctuation, whitespace, and letter↔digit transitions become `%`.
 *
 * Example:
 *   "Niche Mono Sukhumvit-Bearing" -> "Niche%Mono%Sukhumvit%Bearing"
 *   "เดอะ ไลน์ สุขุมวิท-71"        -> "เดอะ%ไลน์%สุขุมวิท%71"
 */
export function buildFuzzyIlikePattern(text: string): string {
  if (!text) return "";
  return text
    .trim()
    .replace(/[%*]/g, "")
    .replace(SEPARATOR_REGEX, "%")
    .replace(/([ก-ฮ\u0E30-\u0E4Ea-zA-Z])(\d)/g, "$1%$2")
    .replace(/(\d)([ก-ฮ\u0E30-\u0E4Ea-zA-Z])/g, "$1%$2")
    .replace(/\s+/g, "%")
    .replace(/%+/g, "%")
    .replace(/^%|%$/g, "");
}

/**
 * Strips Thai tone marks & silent marks (ไม้ไต่คู้, ไม้เอก–ไม้จัตวา, การันต์)
 * so queries with missing/wrong tone marks still match.
 */
export function stripThaiDiacritics(text: string): string {
  if (!text) return "";
  return text.replace(/[\u0E47-\u0E4E]/g, "");
}

// Standard Thai Kedmanee ↔ QWERTY layout mapping for "forgot to switch keyboard language" fallback
const EN_TO_TH_MAP: Record<string, string> = {
  "1": "ๅ", "2": "/", "3": "-", "4": "ภ", "5": "ถ", "6": "ุ", "7": "ึ", "8": "ค", "9": "ต", "0": "จ",
  "-": "ข", "=": "ช",
  q: "ๆ", w: "ไ", e: "ำ", r: "พ", t: "ะ", y: "ั", u: "ี", i: "ร", o: "น", p: "ย",
  "[": "บ", "]": "ล", a: "ฟ", s: "ห", d: "ก", f: "ด", g: "เ", h: "้", j: "่", k: "า",
  l: "ส", ";": "ว", "'": "ง", z: "ผ", x: "ป", c: "แ", v: "อ", b: "ิ", n: "ื", m: "ท",
  ",": "ม", ".": "ใ", "/": "ฝ",
  Q: "๐", W: "\"", E: "ฎ", R: "ฑ", T: "ธ", Y: "ํ", U: "๊", I: "ณ", O: "ฯ", P: "ญ",
  A: "ฤ", S: "ฆ", D: "ฏ", F: "โ", G: "ฌ", H: "็", J: "๋", K: "ษ", L: "ศ", ":": "ซ",
  Z: "(", X: ")", C: "ฉ", V: "ฮ", B: "ฺ", N: "์", M: "?",
  "^": "ู",
};

const TH_TO_EN_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EN_TO_TH_MAP).map(([en, th]) => [th, en.toLowerCase()]),
);

/**
 * Converts text typed on the wrong keyboard layout (EN↔TH Kedmanee).
 * Returns empty string if input is pure digits/whitespace or mixed Thai+Latin.
 */
export function swapKeyboardLayout(text: string): string {
  if (!text) return "";
  const trimmed = text.trim();
  if (!trimmed || /^[\d\s\-.,/]+$/.test(trimmed)) return "";
  const hasThai = /[\u0E00-\u0E7F]/.test(trimmed);
  const hasLatin = /[a-zA-Z]/.test(trimmed);
  if (hasThai && !hasLatin) {
    return Array.from(trimmed)
      .map((ch) => TH_TO_EN_MAP[ch] ?? ch)
      .join("");
  }
  if (hasLatin && !hasThai) {
    return Array.from(trimmed)
      .map((ch) => EN_TO_TH_MAP[ch] ?? ch)
      .join("");
  }
  return "";
}

/**
 * Fast Damerau-Levenshtein distance with early exit when distance exceeds `maxDist`.
 * Supports adjacent character transpositions (e.g. "lnie" ↔ "line" = distance 1).
 */
export function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const d: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array(lenB + 1).fill(0),
  );
  for (let i = 0; i <= lenA; i++) d[i][0] = i;
  for (let j = 0; j <= lenB; j++) d[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1][j] + 1, // deletion
        d[i][j - 1] + 1, // insertion
        d[i - 1][j - 1] + cost, // substitution
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, d[i - 2][j - 2] + 1); // transposition
      }
      d[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return d[lenA][lenB];
}

export interface FuzzyCandidate {
  norm: string;
  compact: string;
  tokens: string[];
  noToneCompact: string;
}

/**
 * Scores a single normalized query against a candidate field (TH, EN, or slug).
 * Returns 0 if no match; higher score = better match.
 */
export function scoreFuzzyField(
  qNorm: string,
  qCompact: string,
  qTokens: string[],
  qNoToneCompact: string,
  candidate: FuzzyCandidate,
): number {
  if (!candidate.norm && !candidate.compact) return 0;

  // 1. Exact / Prefix / Word-boundary / Substring (highest confidence)
  if (qNorm) {
    if (candidate.norm === qNorm) return 120;
    if (candidate.norm.startsWith(qNorm)) return 105;
    if (candidate.norm.includes(` ${qNorm}`)) return 88;
    if (candidate.norm.includes(qNorm)) return 72;
  }

  // 2. Compact match (ignores all spaces, hyphens, dashes, punctuation)
  if (qCompact.length >= 2 && candidate.compact.includes(qCompact)) {
    return candidate.compact.startsWith(qCompact) ? 95 : 68;
  }

  // 3. Thai diacritic-stripped compact match (missing or different tone marks / การันต์)
  if (
    qNoToneCompact.length >= 2 &&
    candidate.noToneCompact.includes(qNoToneCompact)
  ) {
    return 62;
  }

  // 4. Per-token exact, compact, or fuzzy typo match
  // Handles: "theline 71" ↔ "The Line Sukhumvit 71", "ideo moby" ↔ "Ideo Mobi", "the lnie 71" ↔ "The Line 71"
  if (qTokens.length > 0 && candidate.tokens.length > 0) {
    let matchedTokens = 0;
    let totalPenalty = 0;

    for (const qTok of qTokens) {
      if (!qTok) continue;
      // Exact token substring or compact match
      if (
        candidate.tokens.some((cTok) => cTok.includes(qTok)) ||
        (qTok.length >= 3 && candidate.compact.includes(qTok))
      ) {
        matchedTokens++;
        continue;
      }

      // Diacritic-stripped token match
      const qTokNoTone = stripThaiDiacritics(qTok);
      if (
        qTokNoTone.length >= 2 &&
        candidate.noToneCompact.includes(qTokNoTone)
      ) {
        matchedTokens++;
        totalPenalty += 4;
        continue;
      }

      // Typo-tolerant match (Damerau-Levenshtein) for words >= 3 chars
      if (qTok.length >= 3) {
        const allowedDist = qTok.length >= 7 ? 2 : 1;
        let bestDist = allowedDist + 1;
        for (const cTok of candidate.tokens) {
          // Compare against full token or prefix of same length for partial typing
          const distFull = damerauLevenshtein(qTok, cTok, allowedDist);
          if (distFull < bestDist) bestDist = distFull;
          if (cTok.length > qTok.length && qTok.length >= 4) {
            const distPrefix = damerauLevenshtein(
              qTok,
              cTok.slice(0, qTok.length),
              1,
            );
            if (distPrefix < bestDist) bestDist = distPrefix;
          }
          if (bestDist === 1) break;
        }
        if (bestDist <= allowedDist) {
          matchedTokens++;
          totalPenalty += bestDist * 10;
        }
      }
    }

    if (matchedTokens === qTokens.length) {
      return Math.max(25, 58 - totalPenalty);
    }
  }

  // 5. Whole-compact typo fallback for single-word queries with 1-2 typos (e.g. "rythm", "nobel")
  if (qTokens.length === 1 && qCompact.length >= 4) {
    const allowedDist = qCompact.length >= 7 ? 2 : 1;
    for (const cTok of candidate.tokens) {
      const dist = damerauLevenshtein(qCompact, cTok, allowedDist);
      if (dist <= allowedDist) {
        return Math.max(20, 48 - dist * 12);
      }
    }
  }

  return 0;
}
