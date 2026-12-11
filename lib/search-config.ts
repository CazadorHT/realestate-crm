/**
 * [Diamond-Grade] Centralized Search Configuration
 * Shared between Server (Supabase/SQL) and Client (React Hooks).
 * Ensures consistency across multi-language search intents.
 */

export const SEARCH_SYNONYMS = {
  CATEGORIES: {
    OFFICE_BUILDING: ["ออฟฟิศ", "ออฟฟิส", "ออฟฟิต", "สำนักงาน", "office", "办公室", "辦公室", "офис", "workplace"],
    CONDO: ["คอนโด", "condo", "公寓", "квартира", "апартаменты"],
    HOUSE: ["บ้าน", "house", "房子", "дом", "коттедж", "особняк"],
    TOWNHOME: ["ทาวน์", "town", "联排", "聯排", "таун", "таунхаус"],
    VILLA: ["วิลล่า", "villa", "别墅", "別墅", "вилла"],
    LAND: ["ที่ดิน", "land", "土地", "земля"],
    COMMERCIAL_BUILDING: ["พาณิชย์", "ตึกแถว", "shophouse", "商铺", "商鋪", "коммерция"]
  },
  LISTING_TYPES: {
    SALE: ["ขาย", "sale", "出售", "продажа", "купить", "продам"],
    RENT: ["เช่า", "rent", "出租", "租房", "аренда", "снять"]
  },
  UNITS: {
    BEDROOMS: ["นอน", "bed", "卧室", "臥室", "室", "спальня", "спальни", "сп"],
    BATHROOMS: ["น้ำ", "bath", "浴室", "卫", "衛", "ванная", "санузел", "ванн"],
    SIZE: ["ตรม", "ตร.ม", "sqm", "平方米", "кв.ม", "квม"],
    LAND_SIZE: ["วา", "ตร.ว", "sqwah", "平方哇"],
    MONTHS: ["เดือน", "month", "months", "mo", "个月", "個月", "месяц", "месяца", "месяцев", "мес"]
  },
  FEATURES: {
    POOL: ["พูล", "pool", "游泳池", "бассейн"],
    SHORT_TERM: ["ระยะสั้น", "เช่าระยะสั้น", "รายเดือน", "short-term", "shortterm", "monthly", "短租", "краткосрочн"]
  }
};

/**
 * Utility to detect intent from tokens with strict consumption
 */
export function detectSearchIntent(tokens: string[]) {
  const targetCategories: string[] = [];
  const consumedIndices = new Set<number>();

  // 1. Match categories (Strict order: longer synonyms first could be better, but we use strict loop)
  tokens.forEach((token, index) => {
    const lowerToken = token.toLowerCase();
    for (const [cat, synonyms] of Object.entries(SEARCH_SYNONYMS.CATEGORIES)) {
      if (synonyms.some(s => lowerToken === s || (lowerToken.includes(s) && s.length > 2))) {
        if (!targetCategories.includes(cat)) targetCategories.push(cat);
        consumedIndices.add(index);
        break;
      }
    }
  });

  // 2. Match Listing Types (Consume ALL occurrences)
  let hasSale = false;
  let hasRent = false;
  tokens.forEach((t, i) => {
    const lowerT = t.toLowerCase();
    const isSale = SEARCH_SYNONYMS.LISTING_TYPES.SALE.some(s => lowerT.includes(s));
    const isRent = SEARCH_SYNONYMS.LISTING_TYPES.RENT.some(s => lowerT.includes(s));
    if (isSale) { hasSale = true; consumedIndices.add(i); }
    if (isRent) { hasRent = true; consumedIndices.add(i); }
  });

  let targetListing: "SALE" | "RENT" | "SALE_AND_RENT" | null = null;
  if (hasSale && hasRent) targetListing = "SALE_AND_RENT";
  else if (hasSale) targetListing = "SALE";
  else if (hasRent) targetListing = "RENT";

  // 3. Match Features (Consume ALL)
  const isSearchingPool = tokens.some((t, i) => {
    const match = SEARCH_SYNONYMS.FEATURES.POOL.some(s => t.toLowerCase().includes(s));
    if (match) consumedIndices.add(i);
    return match;
  });

  // 4. Match Numbers & Units (Context-aware consumption)
  let targetBeds: number | null = null;
  let targetBaths: number | null = null;
  let targetMinSize: number | null = null;
  let targetLandSize: number | null = null;
  let targetMaxContract: number | null = null;

  // Detect short-term rental phrases (e.g. "ระยะสั้น", "short-term", "短租")
  tokens.forEach((t, i) => {
    const lowerT = t.toLowerCase();
    if (SEARCH_SYNONYMS.FEATURES.SHORT_TERM.some(s => lowerT.includes(s))) {
      targetMaxContract = targetMaxContract ?? 6;
      if (!targetListing) targetListing = "RENT";
      consumedIndices.add(i);
    }
    // Two-word "short term"
    if (lowerT === "short" && (tokens[i + 1] || "").toLowerCase().startsWith("term")) {
      targetMaxContract = targetMaxContract ?? 6;
      if (!targetListing) targetListing = "RENT";
      consumedIndices.add(i);
      consumedIndices.add(i + 1);
    }
  });

  tokens.forEach((token, index) => {
    const numMatch = token.match(/(\d+)/);
    if (numMatch) {
      const num = parseInt(numMatch[1]);
      const prev = (tokens[index - 1] || "").toLowerCase();
      const curr = token.toLowerCase();
      const next = (tokens[index + 1] || "").toLowerCase();
      const context = prev + curr + next;
      
      // Bedroom detection
      if (SEARCH_SYNONYMS.UNITS.BEDROOMS.some(u => context.includes(u))) {
        targetBeds = num;
        consumedIndices.add(index);
        // Consume the unit word if it's a separate token
        if (next && SEARCH_SYNONYMS.UNITS.BEDROOMS.some(u => next.includes(u))) consumedIndices.add(index + 1);
        if (prev && SEARCH_SYNONYMS.UNITS.BEDROOMS.some(u => prev.includes(u))) consumedIndices.add(index - 1);
      } 
      // Bathroom detection
      else if (SEARCH_SYNONYMS.UNITS.BATHROOMS.some(u => context.includes(u))) {
        targetBaths = num;
        consumedIndices.add(index);
        if (next && SEARCH_SYNONYMS.UNITS.BATHROOMS.some(u => next.includes(u))) consumedIndices.add(index + 1);
        if (prev && SEARCH_SYNONYMS.UNITS.BATHROOMS.some(u => prev.includes(u))) consumedIndices.add(index - 1);
      } 
      // Size detection
      else if (SEARCH_SYNONYMS.UNITS.SIZE.some(u => context.includes(u))) {
        targetMinSize = num;
        consumedIndices.add(index);
        if (next && SEARCH_SYNONYMS.UNITS.SIZE.some(u => next.includes(u))) consumedIndices.add(index + 1);
      }
      // Land size detection
      else if (SEARCH_SYNONYMS.UNITS.LAND_SIZE.some(u => context.includes(u))) {
        targetLandSize = num;
        consumedIndices.add(index);
        if (next && SEARCH_SYNONYMS.UNITS.LAND_SIZE.some(u => next.includes(u))) consumedIndices.add(index + 1);
      }
      // Contract duration in months (e.g. "1 เดือน", "3 เดือน", "6 months", "3个月", "3 mo")
      // Use word-boundary matching for short ASCII tokens like "mo" so "BTS Mochit 1" / "Atmoz 1" don't false-match!
      else if (
        num >= 1 &&
        num <= 24 &&
        SEARCH_SYNONYMS.UNITS.MONTHS.some((u) =>
          /^[a-z]+$/i.test(u) ? new RegExp(`(?:^|[^a-z])${u}\\.?(?:$|[^a-z])`, "i").test(context) : context.includes(u),
        )
      ) {
        const matchesMonthUnit = (tok: string) =>
          SEARCH_SYNONYMS.UNITS.MONTHS.some((u) =>
            /^[a-z]+$/i.test(u) ? new RegExp(`^(?:\\d+)?${u}\\.?$`, "i").test(tok) : tok.includes(u),
          );
        targetMaxContract = num;
        if (!targetListing) targetListing = "RENT";
        consumedIndices.add(index);
        if (next && matchesMonthUnit(next)) consumedIndices.add(index + 1);
        if (prev && matchesMonthUnit(prev)) consumedIndices.add(index - 1);
      }
    }
  });

  return {
    targetCategories,
    targetListing,
    targetBeds,
    targetBaths,
    targetMinSize,
    targetLandSize,
    targetMaxContract,
    isSearchingPool,
    remainingTokens: tokens.filter((_, i) => !consumedIndices.has(i))
  };
}

const THAI_DIGITS_TO_ARABIC: Record<string, string> = {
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

/**
 * Strips leading proximity words ("ใกล้", "ติด", "แถว", "ย่าน", "บริเวณ", "near", "close to")
 * even when typed without a space (e.g. "ใกล้เซ็นทรัลลาดพร้าว" -> "เซ็นทรัลลาดพร้าว").
 */
export function stripProximityPrefix(raw: string): string {
  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!cleaned) return "";
  const stripped = cleaned
    .replace(/^(ใกล้ๆ|ใกล้|ติดกับ|ติด|แถวๆ|แถว|ย่าน|บริเวณ|รอบๆ|รอบ)\s*/i, "")
    .replace(/^(near\s+to|close\s+to|next\s+to|near|around|by)\s+/i, "")
    .trim();
  return stripped || cleaned;
}

/**
 * Compact search normalizer: strips zero-width chars, spaces, hyphens, and punctuation,
 * and converts Thai digits to Arabic numerals so "เซ็นทรัลลาดพร้าว" matches "เซ็นทรัล ลาดพร้าว".
 */
export function compactSearchText(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/[๐-๙]/g, (d) => THAI_DIGITS_TO_ARABIC[d] ?? d)
    .replace(/[\s\-–—._/()'",:&+]+/g, "");
}

/**
 * Tone-insensitive compact normalizer for Thai fallback matching.
 */
export function compactSearchTextNoTones(raw: string): string {
  return compactSearchText(raw).replace(/[\u0E48-\u0E4C]/g, "");
}

/**
 * Extracts clean searchable landmark names (TH + EN) from a property's `nearby_places` JSONB array.
 */
export function extractNearbyPlaceNames(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return raw.trim() ? [raw.trim()] : [];
    }
  }
  if (!Array.isArray(list)) return [];

  const seen = new Set<string>();
  const results: string[] = [];

  const pushName = (val: unknown) => {
    if (typeof val !== "string") return;
    const trimmed = val.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
    if (!trimmed || trimmed.length > 100) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push(trimmed);
  };

  for (const item of list) {
    if (typeof item === "string") {
      pushName(item);
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      pushName(obj.name);
      pushName(obj.name_th);
      pushName(obj.name_en);
      pushName(obj.title);
      pushName(obj.label);
      if (obj.name && typeof obj.name === "object") {
        const nObj = obj.name as Record<string, unknown>;
        pushName(nObj.th);
        pushName(nObj.en);
      }
      if (obj.label && typeof obj.label === "object") {
        const lObj = obj.label as Record<string, unknown>;
        pushName(lObj.th);
        pushName(lObj.en);
      }
    }
  }

  return results;
}
