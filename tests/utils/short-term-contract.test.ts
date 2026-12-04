import { describe, it, expect } from "vitest";
import {
  MAX_CONTRACT_OPTIONS,
  maxContractLabel,
  shortTermBadgeLabel,
} from "@/features/properties/labels";
import { detectSearchIntent } from "@/lib/search-config";
import { publicPropertyFilterSchema } from "@/features/public/schema";
import {
  normalizeAreaCanonical,
  getNeighboringAreas,
  compareAreas,
} from "@/lib/utils/nearby-areas";
import thLocale from "@/i18n/locales/th.json";
import enLocale from "@/i18n/locales/en.json";
import cnLocale from "@/i18n/locales/cn.json";
import ruLocale from "@/i18n/locales/ru.json";

describe("Short-Term Contract Labels & 4-Language Support", () => {
  it("provides localized labels for all contract options (1, 3, 6, 12) in TH/EN/CN/RU", () => {
    expect(MAX_CONTRACT_OPTIONS).toEqual(["1", "3", "6", "12"]);
    const langs = ["th", "en", "cn", "ru"] as const;
    for (const opt of MAX_CONTRACT_OPTIONS) {
      for (const lang of langs) {
        const lbl = maxContractLabel(opt, lang);
        expect(lbl.length).toBeGreaterThan(0);
      }
    }
    expect(maxContractLabel("ALL", "th")).toBe("");
    expect(maxContractLabel(null, "en")).toBe("");
  });

  it("generates short-term badge text only for 1-6 months in all 4 languages", () => {
    expect(shortTermBadgeLabel(1, "th")).toBe("รับ 1 เดือน");
    expect(shortTermBadgeLabel(3, "th")).toBe("ระยะสั้น 3 ด.+");
    expect(shortTermBadgeLabel(6, "en")).toBe("6 Mo+ Short-Term");
    expect(shortTermBadgeLabel(3, "cn")).toBe("短租 3个月起");
    expect(shortTermBadgeLabel(3, "ru")).toBe("От 3 мес.");

    expect(shortTermBadgeLabel(12, "th")).toBe("");
    expect(shortTermBadgeLabel(24, "en")).toBe("");
    expect(shortTermBadgeLabel(0, "th")).toBe("");
    expect(shortTermBadgeLabel(null, "th")).toBe("");
    expect(shortTermBadgeLabel(undefined, "en")).toBe("");
  });

  it("includes required search i18n keys in all 4 locale JSON files", () => {
    const locales = [thLocale, enLocale, cnLocale, ruLocale];
    for (const loc of locales) {
      expect(typeof loc.search.short_term).toBe("string");
      expect(loc.search.short_term.length).toBeGreaterThan(0);
      expect(typeof loc.search.contract_term).toBe("string");
      expect(loc.search.contract_term.length).toBeGreaterThan(0);
      expect(typeof loc.search.all_contracts).toBe("string");
      expect(loc.search.all_contracts.length).toBeGreaterThan(0);
    }
  });
});

describe("Natural Language Search Intent (detectSearchIntent)", () => {
  it("detects Thai short-term duration and implies RENT", () => {
    const res = detectSearchIntent(["คอนโด", "อโศก", "3", "เดือน"]);
    expect(res.targetCategories).toContain("CONDO");
    expect(res.targetMaxContract).toBe(3);
    expect(res.targetListing).toBe("RENT");
    expect(res.remainingTokens).toEqual(["อโศก"]);
  });

  it("detects Thai short-term phrase without explicit month count as 6 months", () => {
    const res = detectSearchIntent(["เช่าระยะสั้น", "ทองหล่อ"]);
    expect(res.targetMaxContract).toBe(6);
    expect(res.targetListing).toBe("RENT");
    expect(res.remainingTokens).toEqual(["ทองหล่อ"]);
  });

  it("detects English short-term duration and two-word 'short term'", () => {
    const r1 = detectSearchIntent(["condo", "asoke", "6", "months"]);
    expect(r1.targetCategories).toContain("CONDO");
    expect(r1.targetMaxContract).toBe(6);
    expect(r1.targetListing).toBe("RENT");
    expect(r1.remainingTokens).toEqual(["asoke"]);

    const r2 = detectSearchIntent(["short", "term", "thonglor"]);
    expect(r2.targetMaxContract).toBe(6);
    expect(r2.targetListing).toBe("RENT");
    expect(r2.remainingTokens).toEqual(["thonglor"]);
  });

  it("detects Chinese & Russian short-term queries", () => {
    const cn = detectSearchIntent(["短租", "3个月", "素坤逸"]);
    expect(cn.targetMaxContract).toBe(3);
    expect(cn.targetListing).toBe("RENT");
    expect(cn.remainingTokens).toEqual(["素坤逸"]);

    const ru = detectSearchIntent(["аренда", "3", "месяца"]);
    expect(ru.targetMaxContract).toBe(3);
    expect(ru.targetListing).toBe("RENT");
  });
});

describe("Public Property Filter Schema Validation (maxContract)", () => {
  it("accepts valid integer contract terms (1..36)", () => {
    for (const val of [1, 3, 6, 12, 24, 36]) {
      const parsed = publicPropertyFilterSchema.safeParse({ maxContract: val });
      expect(parsed.success).toBe(true);
    }
  });

  it("rejects invalid or malicious maxContract values", () => {
    for (const bad of [0, -3, 37, 999, "abc", 3.5]) {
      const parsed = publicPropertyFilterSchema.safeParse({ maxContract: bad });
      expect(parsed.success).toBe(false);
    }
  });
});

describe("Nearby Areas Helpers (normalizeAreaCanonical / getNeighboringAreas / compareAreas)", () => {
  it("normalizes Thai and English area names to canonical Thai keys", () => {
    expect(normalizeAreaCanonical("Thonglor")).toBe("ทองหล่อ");
    expect(normalizeAreaCanonical("ekkamai")).toBe("เอกมัย");
    expect(normalizeAreaCanonical("On Nut")).toBe("อ่อนนุช");
    expect(normalizeAreaCanonical("ทองหล่อ")).toBe("ทองหล่อ");
  });

  it("returns adjacent neighboring zones without including the queried zone itself", () => {
    const neighbors = getNeighboringAreas("ทองหล่อ");
    expect(neighbors).toContain("เอกมัย");
    expect(neighbors).toContain("พร้อมพงษ์");
    expect(neighbors).not.toContain("ทองหล่อ");
  });

  it("classifies exact, nearby, and unrelated areas accurately", () => {
    expect(compareAreas("Thonglor", "ทองหล่อ")).toBe("EXACT");
    expect(compareAreas("ทองหล่อ", "เอกมัย")).toBe("NEARBY");
    expect(compareAreas("Thonglor", "Phrom Phong")).toBe("NEARBY");
    expect(compareAreas("ทองหล่อ", "บางเทา")).toBeNull();
  });
});
