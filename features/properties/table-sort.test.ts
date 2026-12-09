import { describe, it, expect } from "vitest";
import {
  parseSortParams,
  serializeSortParams,
  toggleMultiSortCriterion,
  resolveAgeDaysCutoff,
} from "./table-sort";

describe("table-sort", () => {
  it("parses multi-column sort param and deduplicates invalid fields", () => {
    const parsed = parseSortParams({
      sort: "price:desc,updated_at:asc,property_type:asc,invalid_col:desc,price:asc",
    });
    expect(parsed).toEqual([
      { field: "price", dir: "desc" },
      { field: "updated_at", dir: "asc" },
      { field: "property_type", dir: "asc" },
    ]);
    expect(serializeSortParams(parsed)).toBe(
      "price:desc,updated_at:asc,property_type:asc",
    );
  });

  it("falls back to legacy sortBy and sortOrder when sort param is absent", () => {
    expect(parseSortParams({ sortBy: "price", sortOrder: "asc" })).toEqual([
      { field: "price", dir: "asc" },
    ]);
    expect(parseSortParams({})).toEqual([{ field: "created_at", dir: "desc" }]);
  });

  it("cycles multi-sort columns: start fresh -> append -> flip -> remove", () => {
    // 1. From implicit default, click price -> starts with price:desc
    const s1 = toggleMultiSortCriterion(
      [{ field: "created_at", dir: "desc" }],
      "price",
      true,
    );
    expect(s1).toEqual([{ field: "price", dir: "desc" }]);

    // 2. Click updated_at -> appends updated_at:desc
    const s2 = toggleMultiSortCriterion(s1, "updated_at", false);
    expect(s2).toEqual([
      { field: "price", dir: "desc" },
      { field: "updated_at", dir: "desc" },
    ]);

    // 3. Click updated_at again -> flips to updated_at:asc (oldest first)
    const s3 = toggleMultiSortCriterion(s2, "updated_at", false);
    expect(s3).toEqual([
      { field: "price", dir: "desc" },
      { field: "updated_at", dir: "asc" },
    ]);

    // 4. Click property_type -> appends property_type:asc
    const s4 = toggleMultiSortCriterion(s3, "property_type", false);
    expect(s4).toEqual([
      { field: "price", dir: "desc" },
      { field: "updated_at", dir: "asc" },
      { field: "property_type", dir: "asc" },
    ]);

    // 5. Click updated_at a 3rd time -> removes updated_at while keeping price & property_type
    const s5 = toggleMultiSortCriterion(s4, "updated_at", false);
    expect(s5).toEqual([
      { field: "price", dir: "desc" },
      { field: "property_type", dir: "asc" },
    ]);
  });

  it("computes ageDays cutoffs for 7, 14, 30, 60, 90, and 90+", () => {
    const fixedNow = new Date("2026-12-09T00:00:00.000Z").getTime();

    const d7 = resolveAgeDaysCutoff("7", fixedNow);
    expect(d7?.operator).toBe("gte");
    expect(d7?.iso).toBe("2026-12-02T00:00:00.000Z");

    const d14 = resolveAgeDaysCutoff("14", fixedNow);
    expect(d14?.operator).toBe("gte");
    expect(d14?.iso).toBe("2026-11-25T00:00:00.000Z");

    const d90Plus = resolveAgeDaysCutoff("90+", fixedNow);
    expect(d90Plus?.operator).toBe("lt");
    expect(d90Plus?.iso).toBe("2026-09-10T00:00:00.000Z");

    expect(resolveAgeDaysCutoff("invalid", fixedNow)).toBeNull();
  });
});
