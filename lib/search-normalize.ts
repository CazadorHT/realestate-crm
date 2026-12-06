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
