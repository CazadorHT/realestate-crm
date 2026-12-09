export type SortDir = "asc" | "desc";

export interface SortCriterion {
  field: string;
  dir: SortDir;
}

export type AgeDaysFilter = "7" | "14" | "30" | "60" | "90" | "90+";

export const VALID_AGE_DAYS: readonly AgeDaysFilter[] = [
  "7",
  "14",
  "30",
  "60",
  "90",
  "90+",
] as const;

export const VALID_TABLE_SORT_FIELDS = new Set([
  "created_at",
  "updated_at",
  "title",
  "price",
  "rental_price",
  "bedrooms",
  "status",
  "property_type",
]);

export const DEFAULT_DESC_SORT_FIELDS = new Set([
  "created_at",
  "updated_at",
  "price",
  "rental_price",
]);

/**
 * Parse multi-sort query param (`sort=price:desc,updated_at:asc,property_type:asc`)
 * with backward-compatible fallback to legacy `sortBy` + `sortOrder`.
 */
export function parseSortParams(params: {
  sort?: string | null;
  sortBy?: string | null;
  sortOrder?: string | null;
}): SortCriterion[] {
  const rawSort = params.sort?.trim();
  if (rawSort) {
    const seen = new Set<string>();
    const parsed: SortCriterion[] = [];

    for (const part of rawSort.split(",")) {
      const [rawField, rawDir] = part.trim().split(":");
      const field = rawField?.trim();
      if (!field || !VALID_TABLE_SORT_FIELDS.has(field) || seen.has(field)) {
        continue;
      }
      const dir: SortDir = rawDir?.trim().toLowerCase() === "asc" ? "asc" : "desc";
      seen.add(field);
      parsed.push({ field, dir });
    }

    if (parsed.length > 0) {
      return parsed;
    }
  }

  const fallbackField =
    params.sortBy && VALID_TABLE_SORT_FIELDS.has(params.sortBy)
      ? params.sortBy
      : "created_at";
  const fallbackDir: SortDir = params.sortOrder === "asc" ? "asc" : "desc";

  return [{ field: fallbackField, dir: fallbackDir }];
}

/**
 * Serialize sort criteria into compact query param string (`field:dir,field2:dir2`).
 */
export function serializeSortParams(criteria: SortCriterion[]): string {
  return criteria.map((c) => `${c.field}:${c.dir}`).join(",");
}

/**
 * Toggle a column in multi-column sort:
 * - If implicit default only (no explicit `sort` param and no explicit `sortBy` param): start fresh with this column.
 * - If not in active criteria: append with default direction.
 * - If in active criteria with its initial default direction: flip direction in place.
 * - If in active criteria with the flipped direction: remove it from criteria.
 */
export function toggleMultiSortCriterion(
  current: SortCriterion[],
  sortKey: string,
  isImplicitDefault: boolean,
): SortCriterion[] {
  const initialDir: SortDir = DEFAULT_DESC_SORT_FIELDS.has(sortKey)
    ? "desc"
    : "asc";

  if (isImplicitDefault) {
    // Clicking the already-implicit default column flips it; clicking another column starts with that column
    if (current.length === 1 && current[0].field === sortKey) {
      return [{ field: sortKey, dir: current[0].dir === "desc" ? "asc" : "desc" }];
    }
    return [{ field: sortKey, dir: initialDir }];
  }

  const idx = current.findIndex((c) => c.field === sortKey);
  if (idx === -1) {
    return [...current, { field: sortKey, dir: initialDir }];
  }

  const existing = current[idx];
  if (existing.dir === initialDir) {
    const flipped: SortDir = initialDir === "desc" ? "asc" : "desc";
    return current.map((c, i) => (i === idx ? { ...c, dir: flipped } : c));
  }

  // Already flipped once → remove this criterion
  return current.filter((_, i) => i !== idx);
}

/**
 * Compute ISO cutoff timestamp for ageDays filter ("14" | "30" | "60" | "90" | "90+").
 * - "14" / "30" / "60" / "90": updated_at >= cutoff (within N days)
 * - "90+": updated_at < cutoff (older than 90 days)
 */
export function resolveAgeDaysCutoff(
  ageDays?: string | null,
  nowMs: number = Date.now(),
): { operator: "gte" | "lt"; iso: string } | null {
  if (!ageDays) return null;
  const trimmed = ageDays.trim();
  if (trimmed === "90+") {
    const cutoff = new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString();
    return { operator: "lt", iso: cutoff };
  }
  const days = Number(trimmed);
  if (![7, 14, 30, 60, 90].includes(days)) return null;
  const cutoff = new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString();
  return { operator: "gte", iso: cutoff };
}
