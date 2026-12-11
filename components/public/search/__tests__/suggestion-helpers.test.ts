import { describe, it, expect } from "vitest";
import { LOGO_PATHS } from "@/components/public/near-station/helpers/station-selector-helpers";
import {
  stripProximityPrefix,
  compactSearchText,
  extractNearbyPlaceNames,
} from "@/lib/search-config";
import {
  type SuggestionItem,
  scoreSuggestionMatch,
  getSmartSuggestionDisplay,
  getTransitLogoPath,
  getSuggestionCountForDeal,
  formatUnitCount,
  isProjectSuggestion,
} from "../suggestion-helpers";

const FIXTURES: Record<string, SuggestionItem> = {
  theCity: {
    text: "เดอะ ซิตี้ บางนา",
    type: "area",
    label: "โครงการ",
    slug: "the-city-bangna",
    count: 5,
    saleCount: 2,
    rentCount: 4,
    translations: {
      th: "เดอะ ซิตี้ บางนา",
      en: "The City Bangna",
      cn: "The City Bangna",
      ru: "The City Bangna",
    },
  },
  ideoMobi: {
    text: "ไอดีโอ โมบิ สุขุมวิท อีสต์พอยต์",
    type: "area",
    label: "โครงการ",
    slug: "ideo-mobi-sukhumvit-eastpoint",
    count: 12,
    saleCount: 4,
    rentCount: 8,
    translations: {
      th: "ไอดีโอ โมบิ สุขุมวิท อีสต์พอยต์",
      en: "Ideo Mobi Sukhumvit Eastpoint",
    },
  },
  ideo93: {
    text: "ไอดีโอ สุขุมวิท 93",
    type: "area",
    label: "โครงการ",
    slug: "ideo-sukhumvit-93",
    count: 9,
    saleCount: 0,
    rentCount: 9,
    translations: {
      th: "ไอดีโอ สุขุมวิท 93",
      en: "Ideo Sukhumvit 93",
    },
  },
  theBase: {
    text: "เดอะ เบส เพชรบุรี - ทองหล่อ",
    type: "area",
    label: "โครงการ",
    slug: "the-base-phetchaburi-thong-lo",
    count: 7,
    translations: {
      th: "เดอะ เบส เพชรบุรี - ทองหล่อ",
      en: "THE BASE Phetchaburi - Thong Lo",
    },
  },
  pleno: {
    text: "พลีโน่ พระราม 9 – กรุงเทพกรีฑา 2",
    type: "area",
    label: "โครงการ",
    slug: "pleno-rama-9-krungthep-kreetha-2",
    count: 3,
    translations: {
      th: "พลีโน่ พระราม 9 – กรุงเทพกรีฑา 2",
      en: "Pleno Rama 9 - Krungthep Kreetha 2",
    },
  },
  theViva: {
    text: "เดอะ วีว่า คอนโด สาทร-ตากสิน",
    type: "area",
    label: "โครงการ",
    slug: "the-viva-condo-sathorn-taksin",
    count: 2,
    translations: {
      th: "เดอะ วีว่า คอนโด สาทร-ตากสิน",
      en: "The Viva Condo Sathon-Taksin",
    },
  },
  thongLo: {
    text: "ทองหล่อ",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 42,
    saleCount: 15,
    rentCount: 30,
    translations: { th: "ทองหล่อ", en: "Thong Lo", cn: "通罗", ru: "Тхонг Ло" },
  },
  rama9: {
    text: "พระราม 9",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 64,
    saleCount: 20,
    rentCount: 44,
    translations: { th: "พระราม 9", en: "Rama 9", cn: "拉玛九", ru: "Рама 9" },
  },
  asok: {
    text: "อโศก",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 28,
    translations: { th: "อโศก", en: "Asok", cn: "阿索克", ru: "Асок" },
  },
  ekamai: {
    text: "เอกมัย",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 19,
    translations: { th: "เอกมัย", en: "Ekamai" },
  },
  onNut: {
    text: "อ่อนนุช",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 35,
    translations: { th: "อ่อนนุช", en: "On Nut" },
  },
  ladprao: {
    text: "ลาดพร้าว",
    type: "area",
    label: "ย่านยอดนิยม",
    count: 21,
    translations: { th: "ลาดพร้าว", en: "Ladprao" },
  },
  btsAri: {
    text: "BTS อารีย์",
    type: "transit",
    label: "รถไฟฟ้า",
    count: 14,
    translations: { th: "BTS อารีย์", en: "BTS Ari", cn: "BTS 阿里", ru: "BTS Ари" },
  },
};

describe("scoreSuggestionMatch — weird & real-world typing behaviors", () => {
  it("matches Thai & English typed without spaces or with extra spaces", () => {
    expect(scoreSuggestionMatch(FIXTURES.theCity, "เดอะซิตี้")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "   เดอะ   ซิตี้   ")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "thecity")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "THECITYBANGNA")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.rama9, "พระราม9")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.rama9, "rama9")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.btsAri, "btsอารีย์")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.btsAri, "btsari")).toBeGreaterThan(0);
  });

  it("ignores hyphens, en-dashes, slashes, and punctuation differences", () => {
    expect(scoreSuggestionMatch(FIXTURES.theViva, "สาทรตากสิน")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theViva, "สาทร - ตากสิน")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theBase, "phetchaburi thonglo")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.pleno, "พระราม9-กรุงเทพกรีฑา")).toBeGreaterThan(0);
  });

  it("matches when users omit or mistype Thai tone marks / karan (่ ้ ๊ ๋ ์)", () => {
    expect(scoreSuggestionMatch(FIXTURES.theCity, "เดอะซิตี")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "เดอะซิตี่")).toBeGreaterThan(0); // wrong tone mark (ไม้เอก แทน ไม้โท)
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "ทองหลอ")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "ทองหล้อ")).toBeGreaterThan(0); // wrong tone mark (ไม้โท แทน ไม้เอก)
    expect(scoreSuggestionMatch(FIXTURES.btsAri, "อารีย")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.pleno, "พลีโน")).toBeGreaterThan(0);
  });

  it("handles invisible zero-width spaces pasted from LINE / Facebook / PDFs", () => {
    expect(scoreSuggestionMatch(FIXTURES.theCity, "เดอะ\u200Bซิตี้\uFEFF")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "\u200Bทอง\u200Cหล่อ\u200D")).toBeGreaterThan(0);
  });

  it("converts Thai numerals (๐-๙) to Arabic numerals", () => {
    expect(scoreSuggestionMatch(FIXTURES.rama9, "พระราม๙")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.ideo93, "สุขุมวิท๙๓")).toBeGreaterThan(0);
  });

  it("handles common Thai-to-English transliteration aliases", () => {
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "thonglor")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.asok, "asoke")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.ekamai, "ekkamai")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.onNut, "onnuch")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theViva, "sathorn")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.ladprao, "latphrao")).toBeGreaterThan(0);
  });

  it("supports multi-token queries with skipped words, reversed order, or mixed TH+EN", () => {
    expect(scoreSuggestionMatch(FIXTURES.ideo93, "ideo 93")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "เดอะ บางนา")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "บางนา ซิตี้")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theCity, "city บางนา")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.theBase, "base ทองหล่อ")).toBeGreaterThan(0);
  });

  it("matches Chinese (CN) and Russian (RU) queries", () => {
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "通罗")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.rama9, "Рама 9")).toBeGreaterThan(0);
  });

  it("ranks exact/prefix matches higher than compact or tone-stripped matches", () => {
    const exactScore = scoreSuggestionMatch(FIXTURES.thongLo, "ทองหล่อ");
    const prefixScore = scoreSuggestionMatch(FIXTURES.thongLo, "ทองห");
    const toneStrippedScore = scoreSuggestionMatch(FIXTURES.thongLo, "ทองหลอ");

    expect(exactScore).toBeGreaterThan(prefixScore);
    expect(prefixScore).toBeGreaterThan(toneStrippedScore);
    expect(toneStrippedScore).toBeGreaterThan(0);
  });

  it("strips leading proximity prefixes (ใกล้/ติด/แถว/near) for landmark & area search", () => {
    const centralLadprao: SuggestionItem = {
      text: "เซ็นทรัล ลาดพร้าว",
      type: "landmark",
      label: "สถานที่ใกล้เคียง",
      count: 6,
      translations: { th: "เซ็นทรัล ลาดพร้าว", en: "Central Ladprao" },
    };

    expect(stripProximityPrefix("ใกล้เซ็นทรัลลาดพร้าว")).toBe("เซ็นทรัลลาดพร้าว");
    expect(stripProximityPrefix("ติด BTS ทองหล่อ")).toBe("BTS ทองหล่อ");
    expect(stripProximityPrefix("near Central Ladprao")).toBe("Central Ladprao");
    expect(compactSearchText("เซ็นทรัลลาดพร้าว")).toBe(compactSearchText("เซ็นทรัล ลาดพร้าว"));

    expect(scoreSuggestionMatch(centralLadprao, "ใกล้เซ็นทรัลลาดพร้าว")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(centralLadprao, "near centralladprao")).toBeGreaterThan(0);
    expect(scoreSuggestionMatch(FIXTURES.thongLo, "แถวทองหล่อ")).toBeGreaterThan(0);

    expect(
      extractNearbyPlaceNames([
        { name: "เซ็นทรัล ลาดพร้าว", name_en: "Central Ladprao" },
        "เมกา บางนา",
      ]),
    ).toEqual(["เซ็นทรัล ลาดพร้าว", "Central Ladprao", "เมกา บางนา"]);
  });

  it("never crashes on adversarial, empty, emoji, or regex-special inputs", () => {
    const weirdInputs = ["", "   ", "---...///", "🏠🚆✨", ".*+?^${}()|[]\\", "'; DROP TABLE properties;--"];
    for (const input of weirdInputs) {
      expect(() => scoreSuggestionMatch(FIXTURES.theCity, input)).not.toThrow();
      expect(scoreSuggestionMatch(FIXTURES.theCity, input)).toBe(0);
    }
  });
});

describe("getSmartSuggestionDisplay — dynamic EN/TH swapping", () => {
  it("shows EN primary for projects by default or when typing English", () => {
    const idle = getSmartSuggestionDisplay(FIXTURES.theCity, "th", "");
    expect(idle.primary).toBe("The City Bangna");
    expect(idle.secondaryName).toBe("เดอะ ซิตี้ บางนา");
    expect(idle.secondaryWithLabel).toBe("เดอะ ซิตี้ บางนา · โครงการ");

    const enTyping = getSmartSuggestionDisplay(FIXTURES.ideoMobi, "th", "ideo");
    expect(enTyping.primary).toBe("Ideo Mobi Sukhumvit Eastpoint");
    expect(enTyping.secondaryName).toBe("ไอดีโอ โมบิ สุขุมวิท อีสต์พอยต์");
  });

  it("flips projects to TH primary when user actively types Thai", () => {
    const thTyping = getSmartSuggestionDisplay(FIXTURES.ideoMobi, "th", "ไอดี");
    expect(thTyping.primary).toBe("ไอดีโอ โมบิ สุขุมวิท อีสต์พอยต์");
    expect(thTyping.secondaryName).toBe("Ideo Mobi Sukhumvit Eastpoint");
    expect(thTyping.secondaryWithLabel).toBe("Ideo Mobi Sukhumvit Eastpoint · โครงการ");
    expect(thTyping.searchValue).toBe("ไอดีโอ โมบิ สุขุมวิท อีสต์พอยต์");
  });

  it("shows TH primary for areas/transit by default or when typing Thai", () => {
    const idle = getSmartSuggestionDisplay(FIXTURES.thongLo, "th", "");
    expect(idle.primary).toBe("ทองหล่อ");
    expect(idle.secondaryName).toBe("Thong Lo");
    expect(idle.secondaryWithLabel).toBe("Thong Lo · ย่านยอดนิยม");

    const thTyping = getSmartSuggestionDisplay(FIXTURES.thongLo, "th", "ทอง");
    expect(thTyping.primary).toBe("ทองหล่อ");
    expect(thTyping.secondaryName).toBe("Thong Lo");
  });

  it("flips areas/transit to EN primary when user actively types English", () => {
    const enArea = getSmartSuggestionDisplay(FIXTURES.thongLo, "th", "thong");
    expect(enArea.primary).toBe("Thong Lo");
    expect(enArea.secondaryName).toBe("ทองหล่อ");
    expect(enArea.secondaryWithLabel).toBe("ทองหล่อ · ย่านยอดนิยม");

    const enTransit = getSmartSuggestionDisplay(FIXTURES.btsAri, "th", "ari");
    expect(enTransit.primary).toBe("BTS Ari");
    expect(enTransit.secondaryName).toBe("BTS อารีย์");
  });

  it("omits secondaryName when EN and TH names are identical", () => {
    const sameNameProject: SuggestionItem = {
      text: "Oka Haus",
      type: "area",
      label: "โครงการ",
      translations: { th: "Oka Haus", en: "Oka Haus" },
    };
    const res = getSmartSuggestionDisplay(sameNameProject, "th", "");
    expect(res.primary).toBe("Oka Haus");
    expect(res.secondaryName).toBeNull();
    expect(res.secondaryWithLabel).toBe("โครงการ");
  });

  it("respects non-Thai locales (en / cn / ru), hides Thai names, localizes labels, and strips redundant parens", () => {
    const cnArea = getSmartSuggestionDisplay(FIXTURES.thongLo, "cn", "");
    expect(cnArea.primary).toBe("通罗");
    expect(cnArea.secondaryName).toBe("Thong Lo");
    expect(cnArea.secondaryWithLabel).toBe("Thong Lo · 热门区域");

    const ruArea = getSmartSuggestionDisplay(FIXTURES.rama9, "ru", "");
    expect(ruArea.primary).toBe("Рама 9");
    expect(ruArea.secondaryName).toBe("Rama 9");
    expect(ruArea.secondaryWithLabel).toBe("Rama 9 · Популярный район");

    // Projects in non-Thai locale hide Thai secondary name and localize label
    const cnProject = getSmartSuggestionDisplay(FIXTURES.theCity, "cn", "");
    expect(cnProject.primary).toBe("The City Bangna");
    expect(cnProject.secondaryName).toBeNull();
    expect(cnProject.secondaryWithLabel).toBe("楼盘");

    const enProject = getSmartSuggestionDisplay(FIXTURES.theCity, "en", "");
    expect(enProject.primary).toBe("The City Bangna");
    expect(enProject.secondaryName).toBeNull();
    expect(enProject.secondaryWithLabel).toBe("Project");

    // Redundant parenthetical suffixes in CN station names are stripped cleanly
    const noisyCnStation: SuggestionItem = {
      text: "SRT หลักสี่",
      type: "transit",
      label: "รถไฟฟ้าสายสีแดง",
      transitType: "SRT_RED",
      translations: {
        th: "SRT หลักสี่ (สายสีแดง)",
        en: "SRT Lak Si (Red Line)",
        cn: "SRT 拉席 (红线) (Lak Si (Red Line))",
      },
    };
    const cnStation = getSmartSuggestionDisplay(noisyCnStation, "cn", "");
    expect(cnStation.primary).toBe("SRT 拉席");
    expect(cnStation.secondaryName).toBe("SRT Lak Si");
    expect(cnStation.secondaryWithLabel).toBe("SRT Lak Si · SRT 红线");
  });
});

describe("getTransitLogoPath & isProjectSuggestion", () => {
  it("resolves official transit SVG logos for all major Bangkok transit lines", () => {
    const makeTransit = (text: string): SuggestionItem => ({
      text,
      type: "transit",
      label: "สถานีรถไฟฟ้า",
    });

    expect(getTransitLogoPath(makeTransit("BTS อารีย์"))).toBe(LOGO_PATHS.BTS);
    expect(getTransitLogoPath(makeTransit("MRT พระราม 9"))).toBe(LOGO_PATHS.MRT);
    expect(getTransitLogoPath(makeTransit("MRT สายสีม่วง เตาปูน"))).toBe(LOGO_PATHS.MRT_PURPLE);
    expect(getTransitLogoPath(makeTransit("MRT สายสีเหลือง ลาดพร้าว"))).toBe(LOGO_PATHS.MRT_YELLOW);
    expect(getTransitLogoPath(makeTransit("MRT สายสีชมพู แจ้งวัฒนะ"))).toBe(LOGO_PATHS.MRT_PINK);
    expect(getTransitLogoPath(makeTransit("MRT สายสีส้ม รามคำแหง"))).toBe(LOGO_PATHS.MRT_ORANGE);
    expect(getTransitLogoPath(makeTransit("ARL มักกะสัน"))).toBe(LOGO_PATHS.ARL);
    expect(getTransitLogoPath(makeTransit("Airport Rail Link หัวหมาก"))).toBe(LOGO_PATHS.ARL);
    expect(getTransitLogoPath(makeTransit("SRT สายสีแดง บางซื่อ"))).toBe(LOGO_PATHS.SRT_RED);
    expect(getTransitLogoPath(makeTransit("BRT สาทร"))).toBe(LOGO_PATHS.BRT);
    expect(
      getTransitLogoPath({
        text: "MRT ศรีเอี่ยม",
        type: "transit",
        label: "MRT สายสีเหลือง",
        transitType: "MRT_YELLOW",
      }),
    ).toBe(LOGO_PATHS.MRT_YELLOW);
  });

  it("returns null for non-transit areas and projects", () => {
    expect(getTransitLogoPath(FIXTURES.thongLo)).toBeNull();
    expect(getTransitLogoPath(FIXTURES.theCity)).toBeNull();
  });

  it("identifies project suggestions accurately", () => {
    expect(isProjectSuggestion(FIXTURES.theCity)).toBe(true);
    expect(isProjectSuggestion(FIXTURES.thongLo)).toBe(false);
    expect(isProjectSuggestion(FIXTURES.btsAri)).toBe(false);
  });
});

describe("getSuggestionCountForDeal & formatUnitCount", () => {
  it("returns accurate counts per deal tab and hides zero/missing counts", () => {
    expect(getSuggestionCountForDeal(FIXTURES.theCity, "ALL")).toBe(5);
    expect(getSuggestionCountForDeal(FIXTURES.theCity, "SALE")).toBe(2);
    expect(getSuggestionCountForDeal(FIXTURES.theCity, "RENT")).toBe(4);

    // ideo93 has 0 sale units → should return null so UI hides "0 ยูนิต"
    expect(getSuggestionCountForDeal(FIXTURES.ideo93, "SALE")).toBeNull();
    expect(getSuggestionCountForDeal(FIXTURES.ideo93, "RENT")).toBe(9);
  });

  it("formats unit counts across th, en, cn, ru locales", () => {
    expect(formatUnitCount(12, "th")).toBe("12 ยูนิต");
    expect(formatUnitCount(1, "en")).toBe("1 unit");
    expect(formatUnitCount(1200, "en")).toBe("1,200 units");
    expect(formatUnitCount(8, "cn")).toBe("8 套");
    expect(formatUnitCount(5, "ru")).toBe("5 объ.");
  });
});
