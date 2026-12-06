import { describe, it, expect } from "vitest";
import {
  normalizeSearchKey,
  compactSearchKey,
  tokenizeSearchKey,
  buildFuzzyIlikePattern,
} from "../search-normalize";

describe("search-normalize", () => {
  it("normalizes hyphens, dashes, and spaces identically for EN project names", () => {
    expect(normalizeSearchKey("Niche Mono Sukhumvit-Bearing")).toBe(
      normalizeSearchKey("Niche Mono Sukhumvit Bearing"),
    );
    expect(compactSearchKey("Niche Mono Sukhumvit-Bearing")).toBe(
      compactSearchKey("NicheMono Sukhumvit Bearing"),
    );
  });

  it("normalizes hyphens and letter-digit boundaries for TH project names", () => {
    expect(normalizeSearchKey("เดอะ ไลน์ สุขุมวิท-71")).toBe("เดอะ ไลน์ สุขุมวิท 71");
    expect(normalizeSearchKey("เดอะ ไลน์ สุขุมวิท 71")).toBe("เดอะ ไลน์ สุขุมวิท 71");
    expect(compactSearchKey("เดอะไลน์สุขุมวิท71")).toBe(
      compactSearchKey("เดอะ ไลน์ สุขุมวิท-71"),
    );
  });

  it("tokenizes hyphenated names into separate tokens", () => {
    expect(tokenizeSearchKey("Life Asoke-Rama 9")).toEqual([
      "life",
      "asoke",
      "rama",
      "9",
    ]);
  });

  it("builds PostgREST-safe fuzzy ilike patterns ignoring hyphens and punctuation", () => {
    expect(buildFuzzyIlikePattern("Niche Mono Sukhumvit-Bearing")).toBe(
      "Niche%Mono%Sukhumvit%Bearing",
    );
    expect(buildFuzzyIlikePattern("เดอะ ไลน์ สุขุมวิท-71")).toBe(
      "เดอะ%ไลน์%สุขุมวิท%71",
    );
    expect(buildFuzzyIlikePattern("Rama9, Sukhumvit (BTS)")).toBe(
      "Rama%9%Sukhumvit%BTS",
    );
  });
});
