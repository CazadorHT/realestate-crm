import { describe, expect, it, vi } from "vitest";
import {
  HAS_THAI_CHAR,
  type GeoDictEntry,
  findMatchingGeoEntries,
  formatGeoPromptHint,
  guardNonThaiSeoTitles,
  replaceThaiWithCrmDict,
  sanitizeSeoTitle,
  stripResidualThai,
} from "../seo-title-guard";

const MOCK_CRM_GEO: GeoDictEntry[] = [
  { kind: "station", transitType: "BTS", th: "ทองหล่อ", en: "Thong Lo", cn: "通罗", ru: "Тонглор" },
  { kind: "station", transitType: "BTS", th: "BTS อ่อนนุช", en: "BTS On Nut", cn: "BTS安努", ru: "" },
  { kind: "station", transitType: "MRT", th: "เพชรบุรี", en: "Phetchaburi", cn: "碧武里", ru: "" },
  { kind: "station", transitType: "BTS", th: "ห้าแยกลาดพร้าว", en: "Ha Yaek Lat Phrao", cn: "拉抛五岔路口", ru: "" },
  { kind: "station", transitType: "MRT", th: "ลาดพร้าว", en: "Lat Phrao", cn: "拉抛", ru: "" },
  { kind: "station", transitType: "ARL", th: "มักกะสัน", en: "Makkasan", cn: "玛卡萨", ru: "" },
  { kind: "station", transitType: "BTS", th: "บางนา", en: "Bang Na", cn: "", ru: "" }, // missing cn in CRM
  { kind: "area", th: "อโศก", en: "Asoke", cn: "阿索克", ru: "Асок" },
  { kind: "area", th: "พระราม 9", en: "Rama 9", cn: "拉玛九", ru: "" },
  { kind: "area", th: "พระราม", en: "Rama", cn: "拉玛", ru: "" },
  { kind: "area", th: "ลาดพร้าว", en: "Lat Phrao", cn: "拉抛", ru: "" },
  { kind: "project", th: "ศุภาลัย ไลท์ ท่าพระ", en: "Supalai Lite Thapra", cn: "素帕莱塔帕公寓", ru: "" },
  { kind: "project", th: "ลุมพินี เพลส รัชดา", en: "Lumpini Place Ratchada", cn: "", ru: "" },
];

describe("seo-title-guard (weird & edge cases)", () => {
  it("strips emojis, hashtags, FOR RENT prefix, and zero-width spaces from Facebook copy-paste", () => {
    const raw = "🔥 FOR RENT | 曼谷Life Asoke公寓出租 近MRT\u200Bเพชรบุรี #คอนโดให้เช่า #อโศก ✨";
    expect(sanitizeSeoTitle(raw)).toBe("曼谷Life Asoke公寓出租 近MRTเพชรบุรี");
  });

  it("handles zero-width spaces & missing space between transit prefix and Thai station name without duplicating prefix", () => {
    const t1 = replaceThaiWithCrmDict("曼谷Life Asoke公寓出租 近MRT\u200Bเพชรบุรี 1房35㎡", "cn", MOCK_CRM_GEO);
    expect(t1).toBe("曼谷Life Asoke公寓出租 近MRT碧武里 1房35㎡");
    expect(HAS_THAI_CHAR.test(t1)).toBe(false);

    // CRM entry already has "BTS安努" AND title has "bts อ่อนนุช" -> must NOT produce "BTS BTS安努"
    const t2 = replaceThaiWithCrmDict("曼谷The Line公寓出租 近bts อ่อนนุช 1房", "cn", MOCK_CRM_GEO);
    expect(t2).toBe("曼谷The Line公寓出租 近BTS安努 1房");
    expect(t2).not.toContain("BTS BTS");
  });

  it("matches longest Thai name first to avoid substring collision (ห้าแยกลาดพร้าว vs ลาดพร้าว, พระราม 9 vs พระราม)", () => {
    const t1 = replaceThaiWithCrmDict("曼谷The Line公寓出租 近BTSห้าแยกลาดพร้าว 1房", "cn", MOCK_CRM_GEO);
    expect(t1).toBe("曼谷The Line公寓出租 近BTS拉抛五岔路口 1房");
    expect(HAS_THAI_CHAR.test(t1)).toBe(false);

    const t2 = replaceThaiWithCrmDict("曼谷Rhythm公寓出租 近พระราม 9 2房", "cn", MOCK_CRM_GEO);
    expect(t2).toBe("曼谷Rhythm公寓出租 近拉玛九 2房");
  });

  it("handles 'สถานี' prefix and 'Airport Rail Link' prefix cleanly", () => {
    const t1 = replaceThaiWithCrmDict("曼谷Ideo Q公寓出租 近BTSสถานีทองหล่อ 1房", "cn", MOCK_CRM_GEO);
    expect(t1).toBe("曼谷Ideo Q公寓出租 近BTS通罗 1房");
    expect(HAS_THAI_CHAR.test(t1)).toBe(false);

    const t2 = replaceThaiWithCrmDict("曼谷Ashton公寓出租 近Airport Rail Link มักกะสัน 1房", "cn", MOCK_CRM_GEO);
    expect(t2).toBe("曼谷Ashton公寓出租 近ARL玛卡萨 1房");
    expect(HAS_THAI_CHAR.test(t2)).toBe(false);
  });

  it("converts Thai numerals (๐-๙) into Arabic digits instead of stripping them away", () => {
    const t1 = replaceThaiWithCrmDict("曼谷Life Asoke公寓出租 近MRTเพชรบุรี ๑房๓๕㎡", "cn", MOCK_CRM_GEO);
    expect(t1).toBe("曼谷Life Asoke公寓出租 近MRT碧武里 1房35㎡");
    expect(HAS_THAI_CHAR.test(t1)).toBe(false);

    const t2 = stripResidualThai("曼谷公寓出租 ๒房๕๐㎡");
    expect(t2).toBe("曼谷公寓出租 2房50㎡");
  });

  it("cleans up empty parentheses (ASCII & full-width) and dangling '近' / 'near' when unknown Thai is stripped", () => {
    expect(stripResidualThai("曼谷Life Asoke (ไลฟ์ อโศก)公寓出租 近บางบัวทอง 1房35㎡")).toBe(
      "曼谷Life Asoke公寓出租 1房35㎡",
    );
    expect(stripResidualThai("曼谷Life Asoke（ไลฟ์ อโศก）公寓出租 近BTSบางบัวทอง 1房")).toBe(
      "曼谷Life Asoke公寓出租 1房",
    );
    expect(stripResidualThai("The Base Condo for Rent near BTS บางบัวทอง, 1 Bed")).toBe(
      "The Base Condo for Rent, 1 Bed",
    );
  });

  it("fixes station/area Thai leaks using CRM dict in 0 AI calls (no unnecessary AI repair)", async () => {
    const mockAi = vi.fn().mockResolvedValue("{}");
    const result = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า คอนโด Life Asoke MRT เพชรบุรี 1 นอน 35 ตร.ม.",
      titleEn: "Life Asoke Condo for Rent near MRT เพชรบุรี, 1 Bed",
      titleCn: "曼谷Life Asoke公寓出租 近MRTเพชรบุรี 1房35㎡",
      titleRu: "Аренда кондо Life Asoke Бангкок, MRT เพชรบุรี, 1 сп.",
      matchedGeo: MOCK_CRM_GEO,
      rewriteWithAi: mockAi,
    });

    expect(mockAi).not.toHaveBeenCalled();
    expect(result.aiRepairCalled).toBe(false);
    expect(result.titleEn).toBe("Life Asoke Condo for Rent near MRT Phetchaburi, 1 Bed");
    expect(result.titleCn).toBe("曼谷Life Asoke公寓出租 近MRT碧武里 1房35㎡");
    // Russian falls back to EN when RU is empty in CRM
    expect(result.titleRu).toBe("Аренда кондо Life Asoke Бангкок, MRT Phetchaburi, 1 сп.");
  });

  it("calls AI repair when Thai project name or untranslated station remains, and parses markdown-fenced JSON", async () => {
    const mockAi = vi.fn().mockResolvedValue(
      '```json\n{"title_cn": "曼谷Supalai素帕莱公寓出租 近BTS班纳 1房35㎡"}\n```',
    );
    const result = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า คอนโด ศุภาลัย BTS บางนา 1 นอน 35 ตร.ม.",
      titleEn: "Supalai Condo for Rent near BTS Bang Na, 1 Bed",
      titleCn: "曼谷ศุภาลัย公寓出租 近BTSบางนา 1房35㎡", // บางนา has cn:"" in CRM + ศุภาลัย is Thai
      titleRu: "Аренда кондо Supalai Бангкок, BTS Bang Na, 1 сп.",
      matchedGeo: MOCK_CRM_GEO,
      projectNameEn: "Supalai",
      rewriteWithAi: mockAi,
    });

    expect(mockAi).toHaveBeenCalledTimes(1);
    expect(result.aiRepairCalled).toBe(true);
    expect(result.titleCn).toBe("曼谷Supalai素帕莱公寓出租 近BTS班纳 1房35㎡");
    expect(HAS_THAI_CHAR.test(result.titleCn)).toBe(false);
  });

  it("still guarantees ZERO Thai characters if AI repair throws an error or returns still-tainted Thai", async () => {
    // Case A: AI throws
    const throwingAi = vi.fn().mockRejectedValue(new Error("429 Quota exceeded"));
    const resThrow = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า คอนโด ศุภาลัย บางบัวทอง",
      titleEn: "Supalai (ศุภาลัย) Condo for Rent near บางบัวทอง",
      titleCn: "曼谷Supalai（ศุภาลัย）公寓出租 近บางบัวทอง 1房",
      titleRu: "Аренда кондо Supalai (ศุภาลัย) Бангкок",
      matchedGeo: MOCK_CRM_GEO,
      rewriteWithAi: throwingAi,
    });
    expect(HAS_THAI_CHAR.test(resThrow.titleEn)).toBe(false);
    expect(HAS_THAI_CHAR.test(resThrow.titleCn)).toBe(false);
    expect(HAS_THAI_CHAR.test(resThrow.titleRu)).toBe(false);
    expect(resThrow.titleCn).toBe("曼谷Supalai公寓出租 1房");

    // Case B: AI returns garbage / still has Thai inside
    const badAi = vi.fn().mockResolvedValue('{"title_cn": "曼谷ศุภาลัย公寓出租 近BTSทองหล่อ 1房"}');
    const resBad = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า ศุภาลัย",
      titleEn: "Supalai Condo for Rent",
      titleCn: "曼谷ศุภาลัย公寓出租 1房",
      titleRu: "Аренда Supalai",
      matchedGeo: MOCK_CRM_GEO,
      rewriteWithAi: badAi,
    });
    expect(HAS_THAI_CHAR.test(resBad.titleCn)).toBe(false);
    // CRM dict still rescues BTSทองหล่อ -> BTS通罗 before residual strip removes ศุภาลัย cleanly without stray space!
    expect(resBad.titleCn).toBe("曼谷公寓出租 近BTS通罗 1房");
  });

  it("handles 'รถไฟฟ้า' prefix, slash-separated stations, and dangling '-' after stripping unknown Thai", () => {
    expect(replaceThaiWithCrmDict("曼谷Ideo Q公寓出租 近รถไฟฟ้า BTS ทองหล่อ 1房", "cn", MOCK_CRM_GEO)).toBe(
      "曼谷Ideo Q公寓出租 近BTS通罗 1房",
    );
    expect(replaceThaiWithCrmDict("曼谷Ideo Q公寓出租 近รถไฟฟ้าทองหล่อ 1房", "cn", MOCK_CRM_GEO)).toBe(
      "曼谷Ideo Q公寓出租 近通罗 1房",
    );
    expect(replaceThaiWithCrmDict("曼谷Life公寓出租 近BTSทองหล่อ/MRTเพชรบุรี", "cn", MOCK_CRM_GEO)).toBe(
      "曼谷Life公寓出租 近BTS通罗/MRT碧武里",
    );
    expect(stripResidualThai("曼谷Ideo Q - บางบัวทอง")).toBe("曼谷Ideo Q");
  });

  it("does NOT miss the 10th station in a long post when fullGeoDict is provided (no 8-station cap loss)", async () => {
    const manyStations: GeoDictEntry[] = Array.from({ length: 12 }, (_, idx) => ({
      kind: "station",
      transitType: "BTS",
      th: `สถานีทดสอบ${idx + 1}`,
      en: `Test Station ${idx + 1}`,
      cn: `测试站${idx + 1}`,
      ru: "",
    }));
    // Add a realistic 12th station
    manyStations.push({
      kind: "station",
      transitType: "BTS",
      th: "เอกมัย",
      en: "Ekkamai",
      cn: "伊卡迈",
      ru: "",
    });
    const matchedSubset = manyStations.slice(0, 8); // simulates 8-station cap for prompt hint
    const mockAi = vi.fn().mockResolvedValue("{}");

    const res = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า คอนโด BTS เอกมัย",
      titleEn: "Condo near BTS เอกมัย",
      titleCn: "曼谷公寓出租 近BTSเอกมัย 1房",
      titleRu: "Аренда BTS เอกมัย",
      fullGeoDict: manyStations,
      matchedGeo: matchedSubset,
      rewriteWithAi: mockAi,
    });

    expect(mockAi).not.toHaveBeenCalled();
    expect(res.titleCn).toBe("曼谷公寓出租 近BTS伊卡迈 1房");
    expect(res.titleEn).toBe("Condo near BTS Ekkamai");
  });

  it("findMatchingGeoEntries matches Thai & English text (even with zero-width chars) and formats CRM prompt hint", () => {
    const matched = findMatchingGeoEntries(
      "ให้เช่าคอนโดใกล้ BTS\u200Bห้าแยกลาดพร้าว ย่านอโศก เดินไป MRT Phetchaburi ได้",
      MOCK_CRM_GEO,
    );
    const thNames = matched.map((m) => m.th);
    expect(thNames).toContain("ห้าแยกลาดพร้าว");
    expect(thNames).toContain("เพชรบุรี");
    expect(thNames).toContain("อโศก");

    const hint = formatGeoPromptHint(matched);
    expect(hint).toContain('CN="BTS拉抛五岔路口"');
    expect(hint).toContain('CN="MRT碧武里"');
    expect(hint).toContain('CN="阿索克"');
  });

  it("replaces CRM Thai project names with official CN (deduping 公寓公寓) or EN fallback in 0 AI calls", async () => {
    const mockAi = vi.fn().mockResolvedValue("{}");
    const res = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า ศุภาลัย ไลท์ ท่าพระ 1 นอน",
      titleEn: "ศุภาลัย ไลท์ ท่าพระ Condo for Rent",
      titleCn: "曼谷ศุภาลัย ไลท์ ท่าพระ公寓出租 1房",
      titleRu: "Аренда ลุมพินี เพลส รัชดา Бангкок",
      fullGeoDict: MOCK_CRM_GEO,
      matchedGeo: MOCK_CRM_GEO,
      rewriteWithAi: mockAi,
    });

    expect(mockAi).not.toHaveBeenCalled();
    expect(res.titleEn).toBe("Supalai Lite Thapra Condo for Rent");
    expect(res.titleCn).toBe("曼谷素帕莱塔帕公寓出租 1房");
    expect(res.titleRu).toBe("Аренда Lumpini Place Ratchada Бангкок");

    // Project with empty cn falls back to official EN name in Chinese title
    const cnFallback = replaceThaiWithCrmDict("曼谷ลุมพินี เพลส รัชดา公寓出租 1房", "cn", MOCK_CRM_GEO);
    expect(cnFallback).toBe("曼谷Lumpini Place Ratchada公寓出租 1房");
    expect(HAS_THAI_CHAR.test(cnFallback)).toBe(false);
  });

  it("handles non-Bangkok provinces/cities (Phuket, Pattaya, Chiang Mai, Hua Hin) in prompt hints and replacement", () => {
    const matched = findMatchingGeoEntries("ขายพูลวิลล่า ภูเก็ต ใกล้หาดบางเทา และ พัทยา", []);
    const hint = formatGeoPromptHint(matched);
    expect(hint).toContain('CN="普吉"');
    expect(hint).toContain('RU="Пхукет"');
    expect(hint).toContain('CN="芭提雅"');
    expect(hint).toContain('RU="Паттайя"');

    expect(replaceThaiWithCrmDict("ภูเก็ตPool Villa别墅出售 3房", "cn", [])).toBe("普吉Pool Villa别墅出售 3房");
    expect(replaceThaiWithCrmDict("Аренда виллы เชียงใหม่, 3 сп.", "ru", [])).toBe("Аренда виллы Чиангмай, 3 сп.");
    expect(replaceThaiWithCrmDict("หัวหิน Pool Villa for Sale", "en", [])).toBe("Hua Hin Pool Villa for Sale");
  });

  it("ignores dirty Thai text accidentally saved inside CRM cn/en/ru columns instead of polluting prompt/output", async () => {
    const dirtyDict: GeoDictEntry[] = [
      { kind: "area", th: "บางนา", en: "Bang Na", cn: "บางนา", ru: "" }, // dirty Thai in cn!
      { kind: "project", th: "เดอะ พาร์ค", en: "เดอะ พาร์ค", cn: "เดอะ พาร์ค", ru: "" }, // dirty Thai everywhere!
    ];
    const hint = formatGeoPromptHint(dirtyDict);
    expect(hint).toContain('EN="Bang Na"');
    expect(hint).not.toContain('CN="บางนา"');
    expect(hint).not.toContain('CN="เดอะ พาร์ค"');

    const mockAi = vi.fn().mockResolvedValue('{"title_cn": "曼谷The Park公寓出租 近班纳 1房"}');
    const res = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า เดอะ พาร์ค บางนา",
      titleEn: "The Park Condo Bang Na",
      titleCn: "曼谷เดอะ พาร์ค公寓出租 近บางนา 1房",
      titleRu: "Аренда The Park",
      fullGeoDict: dirtyDict,
      matchedGeo: dirtyDict,
      rewriteWithAi: mockAi,
    });
    expect(mockAi).toHaveBeenCalledTimes(1);
    expect(res.titleCn).toBe("曼谷The Park公寓出租 近班纳 1房");
    expect(HAS_THAI_CHAR.test(res.titleCn)).toBe(false);
  });

  it("handles 'กรุงเทพฯ' (with paiyannoi ฯ), regex special chars in project names, and villa/office suffix dedup", () => {
    expect(replaceThaiWithCrmDict("กรุงเทพฯIdeo Q公寓出租", "cn", [])).toBe("曼谷Ideo Q公寓出租");
    expect(replaceThaiWithCrmDict("กรุงเทพมหานครIdeo Q公寓出租", "cn", [])).toBe("曼谷Ideo Q公寓出租");
    expect(HAS_THAI_CHAR.test(replaceThaiWithCrmDict("กรุงเทพฯIdeo Q公寓出租", "cn", []))).toBe(false);

    const specialDict: GeoDictEntry[] = [
      { kind: "project", th: "เดอะ ไลน์ (อโศก-รัชดา)+", en: "The Line Asoke-Ratchada", cn: "The Line 别墅", ru: "" },
    ];
    expect(replaceThaiWithCrmDict("曼谷เดอะ ไลน์ (อโศก-รัชดา)+别墅出售", "cn", specialDict)).toBe(
      "曼谷The Line 别墅出售",
    );
  });

  it("handles combo mashup (city + project + station + area + Thai digits) in 0 AI calls and null/empty inputs safely", async () => {
    const mockAi = vi.fn().mockResolvedValue("{}");
    const res = await guardNonThaiSeoTitles({
      titleTh: "ให้เช่า ศุภาลัย ไลท์ ท่าพระ ภูเก็ต",
      titleEn: "ศุภาลัย ไลท์ ท่าพระ ภูเก็ต near BTS ห้าแยกลาดพร้าว พระราม 9",
      titleCn: "ภูเก็ตศุภาลัย ไลท์ ท่าพระ公寓出租 近BTSห้าแยกลาดพร้าว พระราม 9 ๑房๓๕㎡",
      titleRu: "Аренда ศุภาลัย ไลท์ ท่าพระ ภูเก็ต",
      fullGeoDict: MOCK_CRM_GEO,
      matchedGeo: MOCK_CRM_GEO,
      rewriteWithAi: mockAi,
    });

    expect(mockAi).not.toHaveBeenCalled();
    expect(res.titleCn).toBe("普吉素帕莱塔帕公寓出租 近BTS拉抛五岔路口 拉玛九 1房35㎡");
    expect(HAS_THAI_CHAR.test(res.titleCn)).toBe(false);
    expect(HAS_THAI_CHAR.test(res.titleEn)).toBe(false);
    expect(HAS_THAI_CHAR.test(res.titleRu)).toBe(false);

    expect(sanitizeSeoTitle(null)).toBe("");
    expect(sanitizeSeoTitle(undefined)).toBe("");
    expect(sanitizeSeoTitle(12345)).toBe("");
    expect(replaceThaiWithCrmDict("", "cn", MOCK_CRM_GEO)).toBe("");
    expect(findMatchingGeoEntries("", MOCK_CRM_GEO)).toEqual([]);
  });
});
