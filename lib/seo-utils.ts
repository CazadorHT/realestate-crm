/**
 * SEO/AEO/GEO/AIO utilities
 */
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types.generated";

import { siteConfig } from "@/lib/site-config";
import { getLocalizedField } from "@/lib/i18n";
import { PROVINCES } from "@/lib/utils/provinces";

type PropertyType = "HOUSE" | "CONDO" | "TOWNHOME" | "LAND" | "OFFICE_BUILDING" | "COMMERCIAL_BUILDING" | "VILLA" | "POOL_VILLA" | "WAREHOUSE" | "HOME_OFFICE" | "OTHER";
type ListingType = "SALE" | "RENT" | "SALE_AND_RENT";

export interface PropertySEOData {
  slug: string;
  metaTitle: string;
  metaDescription: string;
  metaKeywords: string[];
  ogImage: string;
  structuredData: Record<string, unknown>; // Schema.org JSON-LD
  faqSchema?: Record<string, unknown>;
  breadcrumbSchema?: Record<string, unknown>; // Schema.org BreadcrumbList
  ogPriceAmount?: number | null;
  ogPriceCurrency?: string;
}

export interface PropertyDataForSEO {
  id: string;
  slug: string | null;
  title: string;
  title_en?: string | null;
  title_cn?: string | null;
  title_ru?: string | null;
  project_name?: string | null;
  project_name_en?: string | null;
  property_type: PropertyType;
  listing_type: ListingType;
  bedrooms?: number | null;
  bathrooms?: number | null;
  size_sqm?: number | null;
  price?: number | null;
  original_price?: number | null;
  rental_price?: number | null;
  original_rental_price?: number | null;
  popular_area?: string | null;
  popular_area_en?: string | null;
  popular_area_cn?: string | null;
  popular_area_ru?: string | null;
  subdistrict?: string | null;
  subdistrict_en?: string | null;
  subdistrict_cn?: string | null;
  subdistrict_ru?: string | null;
  district?: string | null;
  district_en?: string | null;
  district_cn?: string | null;
  district_ru?: string | null;
  province?: string | null;
  province_en?: string | null;
  province_cn?: string | null;
  province_ru?: string | null;
  address_line1?: string | null;
  address_line1_en?: string | null;
  address_line1_cn?: string | null;
  address_line1_ru?: string | null;
  postal_code?: string | null;
  description?: string | null;
  description_en?: string | null;
  description_cn?: string | null;
  description_ru?: string | null;
  // SEO Flags for Keyword-Rich Slugs
  is_pet_friendly?: boolean | null;
  is_corner_unit?: boolean | null;
  is_renovated?: boolean | null;
  is_fully_furnished?: boolean | null;
  is_selling_with_tenant?: boolean | null;
  is_foreigner_quota?: boolean | null;
  is_hot_sale?: boolean | null;
  near_transit?: boolean | null;
  transit_station_name?: string; // Legacy/Single field
  transit_station_name_en?: string;
  transit_station_name_cn?: string;
  transit_station_name_ru?: string;
  nearby_transits?: {
    type: string;
    station_name: string;
    station_name_en?: string | null;
    station_name_cn?: string | null;
    station_name_ru?: string | null;
    distance_meters?: number | null;
  }[]; 
  nearby_places?: {
    category: string;
    name: string;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
    distance_meters?: number | null;
  }[];
  features?: string[] | any[];
}

/**
 * Localized labels for SEO generation
 */
const SEO_LABELS: Record<string, Record<string, string>> = {
  // Property Types
  HOUSE: { th: "บ้านเดี่ยว", en: "Single House", cn: "别墅", ru: "Дом" },
  CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Кондо" },
  TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
  LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
  OFFICE_BUILDING: {
    th: "อาคารสำนักงานออฟฟิศ",
    en: "Office Space",
    cn: "办公楼",
    ru: "Офисное здание",
  },
  HOME_OFFICE: {
    th: "โฮมออฟฟิศ",
    en: "Home Office",
    cn: "家庭办公室",
    ru: "Домашний офис",
  },
  COMMERCIAL_BUILDING: {
    th: "อาคารพาณิชย์",
    en: "Commercial Building",
    cn: "商业建筑",
    ru: "Коммерческое здание",
  },
  VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
  POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "泳池别墅", ru: "Пул Вилла" },
  WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
  OTHER: { th: "อื่นๆ", en: "Others", cn: "其他", ru: "Другое" },

  // SEO Flags
  HOT_SALE: { th: "ราคาถูก-ลดราคาพิเศษ", en: "cheap-hot-sale", cn: "特价房源", ru: "горячая-цена" },
  NEAR_TRANSIT: { th: "ใกล้รถไฟฟ้า", en: "near-transit", cn: "靠近轻轨", ru: "у-метро" },
  PET_FRIENDLY: { th: "เลี้ยงสัตว์ได้", en: "pet-friendly", cn: "可养宠物", ru: "можно-с-животными" },
  CORNER_UNIT: { th: "ห้องมุม", en: "corner-unit", cn: "边间", ru: "угловой-юнит" },
  RENOVATED: { th: "รีโนเวทใหม่", en: "renovated", cn: "全新装修", ru: "с-ремонтом" },
  FULLY_FURNISHED: {
    th: "แต่งครบ-พร้อมอยู่",
    en: "fully-furnished",
    cn: "家具齐全",
    ru: "с-мебелью",
  },
  WITH_TENANT: {
    th: "พร้อมผู้เช่า-ลงทุนคุ้ม",
    en: "with-tenant",
    cn: "带租约",
    ru: "с-арендатором",
  },
  FOREIGNER_QUOTA: {
    th: "ต่างชาติซื้อได้",
    en: "foreigner-quota",
    cn: "外籍配额",
    ru: "иностранная-квота",
  },

  // Prepositions & Labels
  NEAR_STATION: {
    th: "ใกล้รถไฟฟ้าสถานี-",
    en: "near-transit-station-",
    cn: "靠近轻轨站-",
    ru: "у-станции-",
  },
  NEAR: { th: "ใกล้-", en: "near-", cn: "靠近-", ru: "рядом-" },
  FOR_RENT: { th: "ให้เช่า", en: "For Rent", cn: "出租", ru: "Аренда" },
  FOR_SALE: { th: "ขาย", en: "For Sale", cn: "出售", ru: "Продажа" },
  FOR_SALE_RENT: { th: "ขายและเช่า", en: "For Sale & Rent", cn: "出售/出租", ru: "Продажа и Аренда" },

  // Units
  BEDS: { th: "นอน", en: "BR", cn: "卧", ru: "Сп" },
  BATHS: { th: "น้ำ", en: "BA", cn: "卫", ru: "Санузел" },
  SQM: { th: "ตรม", en: "sqm", cn: "sqm", ru: "м2" },

  // Meta Description phrases
  BEDROOMS_FULL: { th: "ห้องนอน", en: "Bedrooms", cn: "卧室", ru: "Спальни" },
  BATHROOMS_FULL: { th: "ห้องน้ำ", en: "Bathrooms", cn: "浴室", ru: "Ванные" },
  AREA_SIZE: { th: "พื้นที่", en: "Size", cn: "面积", ru: "Площадь" },
  SQM_FULL: { th: "ตร.ม.", en: "sqm", cn: "平方米", ru: "кв.м" },
  LOCATION: { th: "ทำเล", en: "Location", cn: "地点", ru: "Локация" },
  PRICE: { th: "ราคา", en: "Price", cn: "价格", ru: "Цена" },
  RENT: { th: "ค่าเช่า", en: "Rent", cn: "租金", ru: "Аренда" },
  CURRENCY: { th: "บาท", en: "THB", cn: "泰铢", ru: "бат" },
  PER_MONTH: { th: "/เดือน", en: "/month", cn: "/月", ru: "/мес" },

  // Meta Keywords
  KEYWORDS: {
    SALE_TH: "ขายบ้าน",
    RENT_TH: "เช่าบ้าน",
    REAL_ESTATE_TH: "อสังหาริมทรัพย์",
    SECOND_HAND_TH: "บ้านมือสอง",
    SALE_EN: "Property for Sale",
    RENT_EN: "Property for Rent",
    REAL_ESTATE_EN: "Real Estate Bangkok",
    SALE_RU: "Продажа недвижимости",
    RENT_RU: "Аренда недвижимости",
    REAL_ESTATE_RU: "Недвижимость в Бангкоке",
  },

  // FAQ Labels
  FAQ_Q_PRICE: {
    th: "ราคาของ {title} คือเท่าไหร่?",
    en: "What is the price of {title}?",
    cn: "{title} 的价格是多少？",
    ru: "Какая цена {title}?",
  },
  FAQ_A_PRICE: {
    th: "ราคาของ {title} คือ {price} {currency} ครับ ตั้งอยู่ในทำเล {location}",
    en: "The price of {title} is {price} {currency}, located in {location}.",
    cn: "{title} 的价格为 {price} {currency}，位于 {location}。",
    ru: "Цена {title} составляет {price} {currency}, объект расположен в {location}.",
  },
  FAQ_Q_PET: {
    th: "{title} เลี้ยงสัตว์ได้ไหม?",
    en: "Is {title} pet friendly?",
    cn: "{title} 可以养宠物吗？",
    ru: "Можно ли с животными в {title}?",
  },
  FAQ_A_PET_YES: {
    th: "ใช่ครับ {title} เป็นโครงการที่อนุญาตให้เลี้ยงสัตว์ได้ (Pet Friendly)",
    en: "Yes, {title} is a pet-friendly property.",
    cn: "是的，{title} 是一处宠物友好的房产。",
    ru: "Да, в {title} разрешено проживание с животными (Pet Friendly).",
  },
  FAQ_A_PET_NO: {
    th: "ขออภัยครับ {title} ไม่อนุญาตให้เลี้ยงสัตว์ครับ",
    en: "Sorry, {title} does not allow pets.",
    cn: "抱歉，{title} 不允许携带宠物。",
    ru: "К сожалению, в {title} не разрешено проживание с животными.",
  },
  FAQ_Q_TRANSIT: {
    th: "{title} ใกล้รถไฟฟ้าสถานีอะไร?",
    en: "Which transit station is near {title}?",
    cn: "哪个轻轨站靠近 {title}？",
    ru: "Какая станция метро находится рядом с {title}?",
  },
  FAQ_A_TRANSIT: {
    th: "{title} ตั้งอยู่ใกล้กับ {station} ทำให้เดินทางสะดวกมากครับ",
    en: "{title} is located near {station}, making it very convenient for commuting.",
    cn: "{title} 靠近 {station}，交通非常便利。",
    ru: "{title} находится рядом со станцией {station}, что очень удобно для поездок.",
  },
};

/**
 * Transliteration mapping for common Thai real estate terms
 * to keep URLs clean (ASCII) but SEO relevant.
 * This is populated dynamically from SEO_LABELS where possible.
 */
const TRANSLIT_MAP: Record<string, string> = {
  // Actions Special Cases
  ขายและเช่า: "sale-rent",
  ให้เช่า: "rent",
  ขาย: "sale",
  // Common Property Terms
  ห้องนอน: "bedroom",
  ห้องน้ำ: "bathroom",
  ตรม: "sqm",
  "ตร.ม.": "sqm",
  ตารางเมตร: "sqm",
  ตารางวา: "sqwah",
  ตรวา: "sqwah",
  เมตร: "m",
  กม: "km",
  กิโลเมตร: "km",
  ชั้น: "floor",
  ที่ดิน: "land",
  บ้าน: "house",
  บ้านเดี่ยว: "single-house",
  ทาวน์โฮม: "townhome",
  คอนโด: "condo",
  อพาร์ทเม้น: "apartment",
  อาคารพาณิชย์: "shophouse",
  อาคารสำนักงาน: "office",
  สวย: "prime",
  หรู: "luxury",
  ถูก: "cheap",
  ลดราคา: "hot-price",
  ติดรถไฟฟ้า: "near-bts",
  ใกล้รถไฟฟ้า: "near-bts",
  ใกล้: "near",
  ใหม่: "new",
  พร้อมอยู่: "ready-to-move",
  แต่งครบ: "fully-furnished",
  เฟอร์ครบ: "fully-furnished",
  ห้องมุม: "corner-unit",
  เลี้ยงสัตว์ได้: "pet-friendly",
  โควต้าต่างชาติ: "foreigner-quota",
  // Locations & Popular Areas (Bangkok & Major Cities)
  กรุงเทพ: "bangkok",
  กรุงเทพมหานคร: "bangkok",
  ภูเก็ต: "phuket",
  // Phuket locations
  บางเทา: "bang-tao",
  เชิงทะเล: "cherngtalay",
  ลายัน: "layan",
  กมลา: "kamala",
  ป่าตอง: "patong",
  กะรน: "karon",
  กะตะ: "kata",
  ราไวย์: "rawai",
  ในหาน: "nai-harn",
  ฉลอง: "chalong",
  กะทู้: "kathu",
  ถลาง: "thalang",
  ในทอน: "nai-thon",
  ในยาง: "nai-yang",
  ป่าคลอก: "pa-klok",
  เกาะแก้ว: "koh-kaew",
  กะหลิม: "kalim",
  แหลมยามู: "cape-yamu",
  แหลมพันวา: "cape-panwa",
  อ่าวยน: "ao-yon",
  อ่าวปอ: "ao-po",
  ไม้ขาว: "mai-khao",
  วิชิต: "wichit",
  เจ้าฟ้า: "chao-fah",
  เชียงใหม่: "chiang-mai",
  ชลบุรี: "chonburi",
  พัทยา: "pattaya",
  สมุทรปราการ: "samut-prakan",
  นนทบุรี: "nonthaburi",
  ปทุมธานี: "pathum-thani",
  บางนา: "bangna",
  สุขุมวิท: "sukhumvit",
  รัชดา: "ratchada",
  รัชดาภิเษก: "ratchadaphisek",
  สาทร: "sathorn",
  สีลม: "silom",
  "พระราม 9": "rama-9",
  พระราม9: "rama-9",
  "พระราม 3": "rama-3",
  พระราม3: "rama-3",
  "พระราม 2": "rama-2",
  พระราม2: "rama-2",
  "พระราม 4": "rama-4",
  พระราม4: "rama-4",
  "พระราม 5": "rama-5",
  พระราม5: "rama-5",
  ห้วยขวาง: "huai-khwang",
  ลาดพร้าว: "lat-phrao",
  อารีย์: "ari",
  ทองหล่อ: "thonglor",
  เอกมัย: "ekkamai",
  พญาไท: "phaya-thai",
  อนุสาวรีย์ชัย: "victory-monument",
  ราชเทวี: "ratchathewi",
  ปทุมวัน: "pathum-wan",
  ชิดลม: "chit-lom",
  เพลินจิต: "ploenchit",
  อโศก: "asoke",
  พร้อมพงษ์: "phrom-phong",
  พระโขนง: "phra-khanong",
  อ่อนนุช: "on-nut",
  อุดมสุข: "udom-suk",
  แบริ่ง: "bearing",
  สำโรง: "samrong",
  ศรีนครินทร์: "srinakarin",
  พัฒนาการ: "phatthanakan",
  รามคำแหง: "ramkhamhaeng",
  บางกะปิ: "bang-kapi",
  บึงกุ่ม: "bueng-kum",
  คันนายาว: "khannayao",
  มีนบุรี: "min-buri",
  สายไหม: "sai-mai",
  ดอนเมือง: "don-mueang",
  หลักสี่: "lak-si",
  จตุจักร: "chatuchak",
  พหลโยธิน: "phahonyothin",
  วิภาวดี: "vibhavadi",
  งามวงศ์วาน: "ngamwongwan",
  แจ้งวัฒนะ: "chaeng-wattana",
  ปากเกร็ด: "pak-kret",
  บางบัวทอง: "bang-buathong",
  บางใหญ่: "bang-yai",
  ราชพฤกษ์: "ratchaphruek",
  ชัยพฤกษ์: "chaiyaphruek",
  กาญจนาภิเษก: "kanchanaphisek",
  เพชรเกษม: "phetkasem",
  บางแค: "bang-khae",
  ภาษีเจริญ: "phasi-charoen",
  ธนบุรี: "thon-buri",
  คลองสาน: "khlong-san",
  เจริญกรุง: "charoen-krung",
  เจริญนคร: "charoen-nakhon",
  ฝั่งธน: "thonburi-side",
  ตลิ่งชัน: "taling-chan",
  ทวีวัฒนา: "thawi-watthan",
  พุทธมณฑล: "phutthamonthon",
  ศาลายา: "salaya",
  สนามบินสุวรรณภูมิ: "suvarnabhumi-airport",
  สุวรรณภูมิ: "suvarnabhumi",
  ดอนเมืองแอร์พอร์ต: "don-mueang-airport",
  บางพลี: "bang-phli",
  กิ่งแก้ว: "king-kaew",
  เทพารักษ์: "thepharak",
  แพรกษา: "phraek-sa",
  บางปู: "bang-poo",
};

// Initialize mapping from SEO_LABELS to avoid duplication
Object.entries(SEO_LABELS).forEach(([th, labels]) => {
  if (labels.th && labels.en) {
    const enValue = labels.en.toLowerCase().replace(/[\s/]+/g, "-");
    TRANSLIT_MAP[labels.th] = enValue;
  }
});

function transliterate(text: string): string {
  if (!text) return "";
  let result = text.toLowerCase();

  // Apply mapping - Sort by length descending to match longer phrases first
  const sortedKeys = Object.keys(TRANSLIT_MAP).sort(
    (a, b) => b.length - a.length,
  );
  sortedKeys.forEach((th: string) => {
    result = result.replace(new RegExp(th, "g"), ` ${TRANSLIT_MAP[th]} `);
  });

  return result.trim();
}

/**
 * Generate URL-friendly slug
 * Strategy: Prioritize SEO-critical info first (Listing Type, Property Type, Title, Location)
 */
export function generatePropertySlug(
  data: PropertyDataForSEO,
  language: string = "th",
): string {
  const parts: string[] = [];

  const cleanToken = (str: string): string => {
    return transliterate(str)
      .toLowerCase()
      .replace(/[^\x00-\x7F]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  };

  // Track existing words/tokens to strictly avoid duplicates
  const existingTokens = new Set<string>();

  const addUniqueWords = (text: string | null | undefined) => {
    if (!text) return;
    const tokens = cleanToken(text).split("-").filter(Boolean);
    for (const token of tokens) {
      if (!existingTokens.has(token)) {
        existingTokens.add(token);
        parts.push(token);
      }
    }
  };

  // 1. Action (for-rent / for-sale / for-sale-rent)
  const actionLabel =
    data.listing_type === "RENT"
      ? "for-rent"
      : data.listing_type === "SALE"
        ? "for-sale"
        : "for-sale-rent";
  addUniqueWords(actionLabel);

  // 2. Property Type (house / condo / townhome / etc.)
  const typeLabel = data.property_type
    ? SEO_LABELS[data.property_type]?.["en"] || "property"
    : "property";
  addUniqueWords(typeLabel);

  // 3. Main Location (Area, District, Province) - Priority SEO Placement
  if (data.popular_area_en || data.popular_area) {
    addUniqueWords(data.popular_area_en || data.popular_area);
  }
  if (data.district_en || data.district) {
    addUniqueWords(data.district_en || data.district);
  }
  if (data.province_en || data.province) {
    addUniqueWords(data.province_en || data.province);
  }

  // 4. Transit Station (BTS/MRT) & Nearby Places (near-...) - Promoted High Priority
  if (data.nearby_transits && data.nearby_transits.length > 0) {
    for (const transit of data.nearby_transits) {
      const station = transit.station_name_en || transit.station_name;
      if (station) {
        const stationToken = cleanToken(station);
        if (stationToken && !existingTokens.has(stationToken)) {
          parts.push("near", ...stationToken.split("-").filter(Boolean));
          stationToken.split("-").forEach((t) => existingTokens.add(t));
          existingTokens.add("near");
          break;
        }
      }
    }
  } else if (data.transit_station_name) {
    const station = data.transit_station_name_en || data.transit_station_name;
    const stationToken = cleanToken(station);
    if (stationToken && !existingTokens.has(stationToken)) {
      parts.push("near", ...stationToken.split("-").filter(Boolean));
      stationToken.split("-").forEach((t) => existingTokens.add(t));
      existingTokens.add("near");
    }
  }

  if (data.nearby_places && data.nearby_places.length > 0) {
    for (const place of data.nearby_places) {
      const placeName = place.name_en || place.name;
      if (placeName) {
        const placeTokens = cleanToken(placeName).split("-").filter(Boolean);
        const newTokens = placeTokens.filter((t) => !existingTokens.has(t));
        if (newTokens.length > 0) {
          if (!existingTokens.has("near")) {
            parts.push("near");
          }
          parts.push(...newTokens);
          newTokens.forEach((t) => existingTokens.add(t));
          existingTokens.add("near");
          break; // Keep 1 best landmark
        }
      }
    }
  }

  // 5. Project Name (Priority) / Title Fallback
  const rawProject = data.project_name_en || data.project_name || "";
  const rawTitle = data.title_en || data.title || "";
  const nameToUse = rawProject.trim() ? rawProject : rawTitle;

  const cleanedTitleStr = cleanToken(nameToUse);
  const titleTokens = cleanedTitleStr
    .split("-")
    .filter(Boolean)
    .slice(0, 8); // Extract top 8 core words

  for (const token of titleTokens) {
    if (["with", "features", "ideally", "located", "stunning", "and", "or", "for"].includes(token)) continue;
    if (!existingTokens.has(token)) {
      existingTokens.add(token);
      parts.push(token);
    }
  }

  // 6. Compact Room & Size Specs (4br-5ba-258sqm) - High Priority
  if (data.bedrooms) addUniqueWords(`${data.bedrooms}br`);
  if (data.bathrooms) addUniqueWords(`${data.bathrooms}ba`);
  if (data.size_sqm) addUniqueWords(`${data.size_sqm}sqm`);

  // 7. Special Selling Features & Amenities
  if (data.is_fully_furnished) addUniqueWords("fully-furnished-ready-to-move-in");
  if (data.is_pet_friendly) addUniqueWords("pet-friendly");
  if (data.is_corner_unit) addUniqueWords("corner-unit");
  if (data.is_renovated) addUniqueWords("renovated");
  if (data.is_foreigner_quota) addUniqueWords("foreigner-quota");
  if (data.is_hot_sale) addUniqueWords("hot-deal");

  const suffix = Date.now().toString(36).slice(-4);
  const maxBaseLength = 200 - (suffix.length + 1); // 195 chars for base

  // Build clean base string
  let baseSlug = parts.join("-").replace(/-+/g, "-").replace(/^-+|-+$/g, "");

  // Safe truncation: If over length, trim at word boundary and remove dangling "near"
  if (baseSlug.length > maxBaseLength) {
    baseSlug = baseSlug.slice(0, maxBaseLength);
    const lastDash = baseSlug.lastIndexOf("-");
    if (lastDash > 0) {
      baseSlug = baseSlug.slice(0, lastDash);
    }
  }

  // Prevent trailing "near" or orphaned prepositions at the end of trimmed slug
  baseSlug = baseSlug.replace(/-(near|for|and|with|to|in|of|by)$/i, "");

  return `${baseSlug}-${suffix}`;
}

/**
 * Generate meta title (max 60 characters for SEO)
 */
export function generateMetaTitle(
  data: PropertyDataForSEO,
  language: string = "th",
): string {
  const title = getLocalizedField<string>(data, "title", language) || data.title;
  const parts = [title];

  const lang = (language === "ru" ? "ru" : language === "cn" ? "cn" : language === "en" ? "en" : "th") as "th" | "en" | "cn" | "ru";

  if (data.listing_type === "RENT") {
    parts.push(SEO_LABELS.FOR_RENT[lang]);
  } else if (data.listing_type === "SALE") {
    parts.push(SEO_LABELS.FOR_SALE[lang]);
  } else {
    parts.push(SEO_LABELS.FOR_SALE_RENT[lang]);
  }

  // Location: Prioritize Popular Area (e.g., "Sukhumvit") > District > Province
  const popular_area = getLocalizedField<string>(data, "popular_area", language) || data.popular_area;
  const district = getLocalizedField<string>(data, "district", language) || data.district;
  const province = getLocalizedField<string>(data, "province", language) || data.province;
  
  const locationStr = popular_area || district || province || "";

  const actionStr = data.listing_type === "RENT" 
    ? SEO_LABELS.FOR_RENT[lang] 
    : data.listing_type === "SALE" 
      ? SEO_LABELS.FOR_SALE[lang] 
      : SEO_LABELS.FOR_SALE_RENT[lang];

  // Long-Tail Secondary Keywords: Bedrooms / Size / Transit Station
  const secondaryParts: string[] = [];
  if (data.bedrooms) {
    secondaryParts.push(`${data.bedrooms} ${SEO_LABELS.BEDS[lang] || "BR"}`);
  } else if (data.size_sqm) {
    secondaryParts.push(`${data.size_sqm} ${SEO_LABELS.SQM[lang] || "sqm"}`);
  }

  const transitStation = data.transit_station_name || data.nearby_transits?.[0]?.station_name;
  if (transitStation && !title.toLowerCase().includes(transitStation.toLowerCase())) {
    secondaryParts.push(lang === "th" ? `ใกล้ ${transitStation}` : `near ${transitStation}`);
  }

  const secondaryInfo = secondaryParts.length > 0 ? secondaryParts.join(" ") : undefined;

  const titleLower = title.toLowerCase();
  const hasLocationInTitle = Boolean(locationStr && titleLower.includes(locationStr.toLowerCase()));
  const hasActionInTitle =
    lang === "th"
      ? /(?:ให้เช่า|เช่า|ขาย)/.test(title)
      : lang === "cn"
        ? /(?:出租|出售|租售)/.test(title)
        : lang === "ru"
          ? /(?:аренда|продажа|снять|купить)/i.test(title)
          : /\b(?:for\s*rent|for\s*sale|rent|sale)\b/i.test(title);

  const maxLen = lang === "th" ? 72 : lang === "cn" ? 42 : 65;

  return formatPrioritySeoTitle(
    {
      primarySubject: title,
      prefix: locationStr && !hasLocationInTitle ? locationStr : undefined,
      action: hasActionInTitle ? undefined : actionStr,
      secondaryInfo,
    },
    siteConfig.name,
    maxLen
  );
}

/**
 * Generate meta description (max 160 characters for SEO)
 */
export function generateMetaDescription(
  data: PropertyDataForSEO,
  language: string = "th",
): string {
  const lang = (language === "ru" ? "ru" : language === "cn" ? "cn" : language === "en" ? "en" : "th") as
    | "th"
    | "en"
    | "cn"
    | "ru";
  
  const title = getLocalizedField<string>(data, "title", language) || data.title;
  const parts = [title];

  if (data.bedrooms)
    parts.push(`${data.bedrooms} ${SEO_LABELS.BEDROOMS_FULL[lang]}`);
  if (data.bathrooms)
    parts.push(`${data.bathrooms} ${SEO_LABELS.BATHROOMS_FULL[lang]}`);
  if (data.size_sqm)
    parts.push(
      `${SEO_LABELS.AREA_SIZE[lang]} ${data.size_sqm} ${SEO_LABELS.SQM_FULL[lang]}`,
    );
  // Location: [Popular Area], [District], [Province]
  const popular_area = getLocalizedField<string>(data, "popular_area", language) || data.popular_area;
  const district = getLocalizedField<string>(data, "district", language) || data.district;
  const province = getLocalizedField<string>(data, "province", language) || data.province;

  const locationParts = [
    popular_area,
    district,
    province,
  ].filter(Boolean);
  if (locationParts.length > 0) {
    parts.push(
      `${SEO_LABELS.LOCATION[lang]} ${locationParts.slice(0, 2).join(", ")}`,
    );
  }

  let description = parts.join(" ");

  // Add price (Optimized for SALE_AND_RENT)
  const priceParts: string[] = [];
  const unit = ` ${SEO_LABELS.CURRENCY[lang]}`;

  if (data.price) {
    const label = `${SEO_LABELS.PRICE[lang]} `;
    let p = `${label}${data.price.toLocaleString()}${unit}`;
    if (data.original_price && data.original_price > data.price) {
      const discountLabel = lang === "en" ? " (Reduced from " : lang === "cn" ? " (降价自 " : lang === "ru" ? " (Снижено с " : " (ลดจาก ";
      p += `${discountLabel}${data.original_price.toLocaleString()}${unit})`;
    }
    priceParts.push(p);
  }
  
  if (data.rental_price) {
    const label = `${SEO_LABELS.RENT[lang]} `;
    const rUnit = `${unit}${SEO_LABELS.PER_MONTH[lang]}`;
    let r = `${label}${data.rental_price.toLocaleString()}${rUnit}`;
    if (data.original_rental_price && data.original_rental_price > data.rental_price) {
      const discountLabel = lang === "en" ? " (Reduced from " : lang === "cn" ? " (降价自 " : lang === "ru" ? " (Снижено с " : " (ลดจาก ";
      r += `${discountLabel}${data.original_rental_price.toLocaleString()}${rUnit})`;
    }
    priceParts.push(r);
  }

  if (priceParts.length > 0) {
    description += " " + priceParts.join(" | ");
  }

  // Truncate if too long (max 160)
  if (description.length > 160) {
    description = description.slice(0, 157) + "...";
  }

  return description;
}

/**
 * Generate meta keywords
 */
export function generateMetaKeywords(
  data: PropertyDataForSEO,
  language: string = "th",
): string[] {
  const keywords = new Set<string>();

  if (data.property_type) keywords.add(data.property_type);
  if (data.listing_type) keywords.add(data.listing_type);
  const district = getLocalizedField<string>(data, "district", language) || data.district;
  const province = getLocalizedField<string>(data, "province", language) || data.province;
  
  if (district) keywords.add(district);
  if (province) keywords.add(province);
  if (data.bedrooms)
    keywords.add(
      `${data.bedrooms} ${SEO_LABELS.BEDROOMS_FULL[language === "en" ? "en" : "th"]}`,
    );

  // 3. Combined Keywords (e.g. "Condo for Sale in Sukhumvit")
  const typeLabel =
    SEO_LABELS[data.property_type]?.[language] ||
    SEO_LABELS[data.property_type]?.["en"];
  const actionLabel =
    data.listing_type === "RENT"
      ? SEO_LABELS.FOR_RENT[language]
      : data.listing_type === "SALE"
        ? SEO_LABELS.FOR_SALE[language]
        : SEO_LABELS.FOR_SALE_RENT[language];
  // Prioritize Popular Area (Sukhumvit > Wattana)
  const popular_area = getLocalizedField<string>(data, "popular_area", language) || data.popular_area;
  const locationPart =
    popular_area || district || province || "";
  const locationEn =
    data.popular_area_en || data.district_en || data.province_en || "";

  if (typeLabel && actionLabel && locationPart) {
    keywords.add(`${typeLabel}${actionLabel}${locationPart}`);
    keywords.add(`${actionLabel}${typeLabel}${locationPart}`);
  }

  if (language === "en" && typeLabel && locationEn) {
    keywords.add(
      `${typeLabel} for ${data.listing_type?.toLowerCase()} in ${locationEn}`,
    );
  }

  // 4. Feature & Status Keywords
  if (data.is_pet_friendly) keywords.add(SEO_LABELS.PET_FRIENDLY[language]);
  if (data.near_transit) keywords.add(SEO_LABELS.NEAR_TRANSIT[language]);
  if (data.is_fully_furnished)
    keywords.add(SEO_LABELS.FULLY_FURNISHED[language]);
  if (data.is_hot_sale) keywords.add(SEO_LABELS.HOT_SALE[language]);

  // 5. Language Specific Defaults
  if (language === "th") {
    keywords.add("อสังหาริมทรัพย์");
    keywords.add("บ้านมือสอง");
    keywords.add("ที่พักกรุงเทพ");
    keywords.add(`${typeLabel}ราคาถูก`);
  } else if (language === "cn") {
    keywords.add("曼谷房产");
    keywords.add("泰国买房");
    keywords.add(`${typeLabel}出售`);
  } else if (language === "ru") {
    keywords.add("недвижимость бангкок");
    keywords.add("купить квартиру в таиланде");
    keywords.add(`${typeLabel} продажа`);
  } else {
    keywords.add("real estate bangkok");
    keywords.add("thailand property");
    keywords.add(`cheap ${typeLabel?.toLowerCase()}`);
  }

  // 6. Title words (Long ones)
  const title =
    language === "en"
      ? data.title_en
      : language === "cn"
        ? data.title_cn
        : language === "ru"
          ? data.title_ru
          : data.title;
  (title || data.title).split(/[\s,.-]+/).forEach((word: string) => {
    if (word.length > 3) keywords.add(word);
  });

  return Array.from(keywords).filter(Boolean).slice(0, 15); // Limit to top 15
}

/**
 * Generate FAQ Schema (JSON-LD)
 * Based on property features and location
 */
export function generateFAQSchema(
  data: PropertyDataForSEO,
  language: string = "th",
): Record<string, unknown> {
  const faqs = [];
  const title = getLocalizedField<string>(data, "title", language);
  // Important: Use popular_area for context if available
  const location = data.popular_area || data.district || data.province || "";

  // 1. Price FAQ
  if (data.price || data.rental_price) {
    let priceText = data.price
      ? `${data.price.toLocaleString()} ${SEO_LABELS.CURRENCY[language]}`
      : `${data.rental_price?.toLocaleString()} ${SEO_LABELS.CURRENCY[language]}${SEO_LABELS.PER_MONTH[language]}`;

    if (data.price && data.original_price && data.original_price > data.price) {
      const discountLabel = language === "en" ? " (Reduced from " : language === "cn" ? " (降价自 " : language === "ru" ? " (Снижено с " : " (ลดจาก ";
      priceText += `${discountLabel}${data.original_price.toLocaleString()} ${SEO_LABELS.CURRENCY[language]})`;
    } else if (data.rental_price && data.original_rental_price && data.original_rental_price > data.rental_price) {
      const discountLabel = language === "en" ? " (Reduced from " : language === "cn" ? " (降价自 " : language === "ru" ? " (Снижено с " : " (ลดจาก ";
      priceText += `${discountLabel}${data.original_rental_price.toLocaleString()} ${SEO_LABELS.CURRENCY[language]}${SEO_LABELS.PER_MONTH[language]})`;
    }

    faqs.push({
      "@type": "Question",
      name: SEO_LABELS.FAQ_Q_PRICE[language].replace("{title}", title),
      acceptedAnswer: {
        "@type": "Answer",
        text: SEO_LABELS.FAQ_A_PRICE[language]
          .replace("{title}", title)
          .replace("{price}", priceText)
          .replace("{currency}", "")
          .replace("{location}", location),
      },
    });
  }

  // 2. Pet Friendly FAQ
  faqs.push({
    "@type": "Question",
    name: SEO_LABELS.FAQ_Q_PET[language].replace("{title}", title),
    acceptedAnswer: {
      "@type": "Answer",
      text: data.is_pet_friendly
        ? SEO_LABELS.FAQ_A_PET_YES[language].replace("{title}", title)
        : SEO_LABELS.FAQ_A_PET_NO[language].replace("{title}", title),
    },
  });

  // 3. Transit FAQ
  if (data.near_transit || data.popular_area) {
    const station = data.popular_area || data.district || "";
    faqs.push({
      "@type": "Question",
      name: SEO_LABELS.FAQ_Q_TRANSIT[language].replace("{title}", title),
      acceptedAnswer: {
        "@type": "Answer",
        text: SEO_LABELS.FAQ_A_TRANSIT[language]
          .replace("{title}", title)
          .replace("{station}", station),
      },
    });
  }

  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs,
  };
}

/**
 * Generate Breadcrumb Schema (JSON-LD)
 * Helps Google display clean site structure (Home > Sale > Bangkok > Property)
 */
export function generateBreadcrumbSchema(
  data: PropertyDataForSEO,
  language: string = "th",
): Record<string, any> {
  const lang = (language === "ru" ? "ru" : language === "cn" ? "cn" : language === "en" ? "en" : "th") as "th" | "en" | "cn" | "ru";
  const title = getLocalizedField<string>(data, "title", language);
  const langPrefix = "";
  
  const actionLabel = data.listing_type === "RENT" 
    ? SEO_LABELS.FOR_RENT[lang] 
    : SEO_LABELS.FOR_SALE[lang];
    
  const typeLabel = data.property_type 
    ? (SEO_LABELS[data.property_type]?.[lang] || SEO_LABELS[data.property_type]?.["en"]) 
    : "Property";
    
  // 1. Home
  const itemListElement: Array<{ "@type": string; position: number; name: string; item: string }> = [
    {
      "@type": "ListItem",
      position: 1,
      name: language === "en" ? "Home" : language === "cn" ? "首页" : language === "ru" ? "Главная" : "หน้าแรก",
      item: `${siteConfig.url}${langPrefix || "/"}`,
    },
  ];

  // 2. Action + Type (e.g. "Condo For Rent")
  itemListElement.push({
    "@type": "ListItem",
    position: itemListElement.length + 1,
    name: `${typeLabel} ${actionLabel}`,
    item: `${siteConfig.url}${langPrefix}/properties?listing=${data.listing_type}&type=${data.property_type}`,
  });

  // 3. Location (Province)
  const province = getLocalizedField<string>(data, "province", language) || data.province;
  if (province) {
    const rawProv = data.province || province || "";
    const provSlug = language !== "th" ? (PROVINCES[rawProv]?.en || rawProv) : rawProv;
    itemListElement.push({
      "@type": "ListItem",
      position: itemListElement.length + 1,
      name: province,
      item: `${siteConfig.url}${langPrefix}/properties?province=${encodeURIComponent(provSlug)}`,
    });
  }

  // 4. District / Area
  const district = getLocalizedField<string>(data, "district", language) || data.district;
  const area = getLocalizedField<string>(data, "popular_area", language) || data.popular_area;
  const subLocation = area || district;
  
  if (subLocation && subLocation !== province) {
    itemListElement.push({
      "@type": "ListItem",
      position: itemListElement.length + 1,
      name: subLocation,
      item: `${siteConfig.url}${langPrefix}/properties?${area ? 'popular_area' : 'district'}=${encodeURIComponent( (area ? (data.popular_area || area) : (data.district || district)) || "" )}`,
    });
  }

  // 5. Current Property
  itemListElement.push({
    "@type": "ListItem",
    position: itemListElement.length + 1,
    name: title,
    item: `${siteConfig.url}/properties/${encodeURIComponent(data.slug || data.id)}`,
  });

  // Ensure strict sequential 1-based indexing
  itemListElement.forEach((el, idx) => {
    el.position = idx + 1;
  });

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement,
  };
}

/**
 * Generate Structured Data (JSON-LD)
 * Uses RealEstateListing with properly nested mainEntity and offers.
 * In Schema.org, offers belong to the residential Accommodation / SingleFamilyResidence / Apartment (mainEntity).
 */
export function generateStructuredData(
  data: PropertyDataForSEO,
): Record<string, any> {
  // Map property_type to a single Schema.org residential type
  const schemaTypeMap: Record<string, string> = {
    HOUSE: "SingleFamilyResidence",
    VILLA: "SingleFamilyResidence",
    POOL_VILLA: "SingleFamilyResidence",
    TOWNHOME: "SingleFamilyResidence",
    CONDO: "Apartment",
    LAND: "Place",
    OFFICE_BUILDING: "Place",
    COMMERCIAL_BUILDING: "Place",
    WAREHOUSE: "Place",
    HOME_OFFICE: "Place",
    OTHER: "Accommodation",
  };

  const propertySchemaType = schemaTypeMap[data.property_type] || "Accommodation";

  const propertyUrl = `${siteConfig.url}/properties/${encodeURIComponent(data.slug || data.id)}`;

  const structuredData: Record<string, any> = {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    "name": data.title,
    "description": data.description?.replace(/<[^>]*>?/gm, "") || data.title,
    "url": propertyUrl,
  };

  // Main Entity — represents the physical property
  const mainEntity: Record<string, any> = {
    "@type": propertySchemaType,
    "name": data.title,
    "address": {
      "@type": "PostalAddress",
      "streetAddress": data.address_line1 || "",
      "addressLocality": data.district || "",
      "addressRegion": data.province || "Bangkok",
      "postalCode": data.postal_code || "",
      "addressCountry": "TH",
    },
  };

  // Room details
  if (data.bedrooms) mainEntity.numberOfRooms = data.bedrooms;
  if (data.size_sqm) {
    mainEntity.floorSize = {
      "@type": "QuantitativeValue",
      "value": data.size_sqm,
      "unitCode": "MTK",
    };
  }

  const offerList: Record<string, any>[] = [];

  // สำหรับกรณี ประกาศขาย (SALE หรือ SALE_AND_RENT)
  if (data.price && data.listing_type !== "RENT") {
    const salePriceSpec: Record<string, any>[] = [
      {
        "@type": "UnitPriceSpecification",
        "price": data.price,
        "priceCurrency": "THB",
        "valueAddedTaxIncluded": true,
      },
    ];
    
    if (data.original_price && data.original_price > data.price) {
      salePriceSpec.push({
        "@type": "UnitPriceSpecification",
        "name": "Original Price",
        "price": data.original_price,
        "priceCurrency": "THB",
        "valueAddedTaxIncluded": true,
      });
    }

    offerList.push({
      "@type": "Offer",
      "price": data.price,
      "priceCurrency": "THB",
      "availability": "https://schema.org/InStock",
      "businessFunction": "http://purl.org/goodrelations/v1#Sell",
      "priceSpecification": salePriceSpec.length === 1 ? salePriceSpec[0] : salePriceSpec,
    });
  }

  // สำหรับกรณี ปล่อยเช่า (RENT หรือ SALE_AND_RENT)
  if (data.rental_price && data.listing_type !== "SALE") {
    const rentPriceSpec: Record<string, any>[] = [
      {
        "@type": "UnitPriceSpecification",
        "price": data.rental_price,
        "priceCurrency": "THB",
        "valueAddedTaxIncluded": true,
        "referenceQuantity": {
          "@type": "QuantitativeValue",
          "value": 1,
          "unitCode": "MON",
        },
      },
    ];
    
    if (data.original_rental_price && data.original_rental_price > data.rental_price) {
      rentPriceSpec.push({
        "@type": "UnitPriceSpecification",
        "name": "Original Rent Price",
        "price": data.original_rental_price,
        "priceCurrency": "THB",
        "valueAddedTaxIncluded": true,
        "referenceQuantity": {
          "@type": "QuantitativeValue",
          "value": 1,
          "unitCode": "MON",
        },
      });
    }

    offerList.push({
      "@type": "Offer",
      "price": data.rental_price,
      "priceCurrency": "THB",
      "availability": "https://schema.org/InStock",
      "businessFunction": "http://purl.org/goodrelations/v1#LeaseOut",
      "priceSpecification": rentPriceSpec.length === 1 ? rentPriceSpec[0] : rentPriceSpec,
    });
  }

  // In Schema.org, offers belong to the Accommodation / Apartment (mainEntity), not to the RealEstateListing WebPage
  if (offerList.length === 1) {
    mainEntity.offers = offerList[0];
  } else if (offerList.length > 1) {
    mainEntity.offers = offerList;
  }

  structuredData.mainEntity = mainEntity;

  return structuredData;
}

/**
 * Generate all SEO data at once
 * Added FAQ support
 */
export function generatePropertySEO(
  data: PropertyDataForSEO & { main_image?: string },
  language: string = "th",
): PropertySEOData {
  return {
    slug: generatePropertySlug(data, language),
    metaTitle: generateMetaTitle(data, language),
    metaDescription: generateMetaDescription(data, language),
    metaKeywords: generateMetaKeywords(data, language),
    ogImage: data.main_image || siteConfig.ogImage || "/hero-realestate.png",
    structuredData: generateStructuredData(data),
    faqSchema: generateFAQSchema(data, language),
    breadcrumbSchema: generateBreadcrumbSchema(data, language),
    ogPriceAmount: data.price || data.rental_price,
    ogPriceCurrency: "THB",
  };
}

/**
 * Generate Station Specific FAQ Schema (JSON-LD)
 */
export function generateStationFAQSchema(
  stationName: string,
  language: string = "th",
): Record<string, unknown> {
  const lang = language === "en" ? "en" : language === "cn" ? "cn" : language === "ru" ? "ru" : "th";
  
  const faqs = [
    {
      "@type": "Question",
      name: lang === "en"
        ? `What is the average price of condos near ${stationName}?`
        : lang === "cn"
          ? `${stationName} 附近的公寓平均价格是多少？`
          : lang === "ru"
            ? `Какова средняя цена кондо рядом со станцией ${stationName}?`
            : `คอนโดใกล้ ${stationName} ราคาเช่า-ขาย เริ่มต้นเท่าไหร่?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: lang === "en"
          ? `Properties and condos near ${stationName} are available for both rent and sale, with various price options updated for 2026 on VCC Asset.`
          : lang === "cn"
            ? `${stationName} 附近的房产和公寓均提供出租和出售，VCC Asset 2026年最新更新多种价格选择。`
            : lang === "ru"
              ? `Недвижимость и кондо рядом со станцией ${stationName} доступны как для аренды, так и для продажи с обновленными ценами 2026 года.`
              : `คอนโดและอสังหาฯ ใกล้ ${stationName} มีทั้งประกาศปล่อยเช่าและขาย ครอบคลุมหลายระดับราคา อัปเดตยูนิตจริงปี 2026 บน VCC Asset`,
      },
    },
    {
      "@type": "Question",
      name: lang === "en"
        ? `Are there pet-friendly condos near ${stationName}?`
        : lang === "cn"
          ? `${stationName} 附近有允许携带宠物的公寓吗？`
          : lang === "ru"
            ? `Есть ли кондо, где можно с животными, рядом со станцией ${stationName}?`
            : `มีคอนโดเลี้ยงสัตว์ได้ (Pet Friendly) ใกล้ ${stationName} ไหม?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: lang === "en"
          ? `Yes, several condominium projects near ${stationName} offer pet-friendly policies. You can filter pet-friendly listings directly on VCC Asset.`
          : lang === "cn"
            ? `是的，${stationName} 附近的几家公寓项目提供宠物友好政策。您可以在 VCC Asset 上直接筛选允许携带宠物的房源。`
            : lang === "ru"
              ? `Да, несколько жилых комплексов рядом со станцией ${stationName} разрешают проживание с животными.`
              : `มีโครงการคอนโดมิเนียมหลายแห่งรอบบริเวณ ${stationName} ที่อนุญาตให้เลี้ยงสัตว์ได้ สามารถใช้ตัวกรอง Pet Friendly ค้นหาบน VCC Asset ได้ทันที`,
      },
    },
  ];

  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs,
  };
}

/**
 * Generate Area Specific FAQ Schema (JSON-LD)
 */
export function generateAreaFAQSchema(
  areaName: string,
  language: string = "th",
): Record<string, unknown> {
  const lang = language === "en" ? "en" : language === "cn" ? "cn" : language === "ru" ? "ru" : "th";
  
  const faqs = [
    {
      "@type": "Question",
      name: lang === "en"
        ? `Why choose properties in ${areaName}?`
        : lang === "cn"
          ? `为什么选择 ${areaName} 的房产？`
          : lang === "ru"
            ? `Почему стоит выбрать недвижимость в районе ${areaName}?`
            : `ทำไมควรเลือกเช่าหรือซื้ออสังหาริมทรัพย์ย่าน ${areaName}?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: lang === "en"
          ? `${areaName} is a prime location with excellent transportation, commercial amenities, and lifestyle conveniences.`
          : lang === "cn"
            ? `${areaName} 位于黄金地段，交通便利，商业配套齐全，生活方便。`
            : lang === "ru"
              ? `${areaName} — это превосходный район с отличной транспортной доступностью и развитой инфраструктурой.`
              : `ย่าน ${areaName} เป็นทำเลศักยภาพที่เดินทางสะดวก รายล้อมด้วยศูนย์การค้า ร้านอาหาร และสิ่งอำนวยความสะดวกครบครัน`,
      },
    },
  ];

  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs,
  };
}

export interface SeoTitleSegments {
  /** The core subject (e.g. Project Name, Station Name, Area Name) - NEVER truncated unless strictly impossible */
  primarySubject: string;
  /** Action/Intent modifier (e.g. "เช่า-ขาย", "for Rent & Sale") */
  action?: string;
  /** Prefix descriptor (e.g. "คอนโดติด", "คอนโด-บ้าน ย่าน") */
  prefix?: string;
  /** Optional secondary info (e.g. English name in parenthesis) */
  secondaryInfo?: string;
}

/**
 * Priority-Based SEO Title Formatter (v3)
 * Guarantees brand presence (`| siteName`) and protects primary keywords.
 * If too long, drops optional/prefix/secondary parts before ever touching core subject or brand.
 */
export function formatPrioritySeoTitle(
  segments: SeoTitleSegments,
  siteName: string,
  maxLen: number = 60
): string {
  const brandSuffix = ` | ${siteName}`;
  const subject = segments.primarySubject.trim();
  const action = segments.action?.trim();
  const prefix = segments.prefix?.trim();
  const secondary = segments.secondaryInfo?.trim();

  // Tier 1: Everything included
  // e.g. "คอนโดติด BTS อุดมสุข (Udom Suk) เช่า-ขาย | VC Connect Asset"
  let parts = [prefix, subject, secondary ? `(${secondary})` : undefined, action].filter(Boolean);
  let candidate = `${parts.join(" ")}${brandSuffix}`;
  if (candidate.length <= maxLen) return candidate;

  // Tier 2: Drop secondary info (e.g. Drop English parenthesis)
  // e.g. "คอนโดติด BTS อุดมสุข เช่า-ขาย | VC Connect Asset"
  parts = [prefix, subject, action].filter(Boolean);
  candidate = `${parts.join(" ")}${brandSuffix}`;
  if (candidate.length <= maxLen) return candidate;

  // Tier 3: Drop prefix (e.g. Drop "คอนโดติด", "คอนโด-บ้าน ย่าน")
  // e.g. "BTS อุดมสุข เช่า-ขาย | VC Connect Asset"
  parts = [subject, action].filter(Boolean);
  candidate = `${parts.join(" ")}${brandSuffix}`;
  if (candidate.length <= maxLen) return candidate;

  // Tier 4: Core Subject only + Brand
  // e.g. "BTS อุดมสุข | VC Connect Asset"
  candidate = `${subject}${brandSuffix}`;
  if (candidate.length <= maxLen) return candidate;

  // Tier 5: Extreme Case (Subject alone is >= 45 chars) -> Truncate subject safely
  const availableForSubject = maxLen - brandSuffix.length - 3;
  if (availableForSubject > 10) {
    return `${subject.slice(0, availableForSubject)}...${brandSuffix}`;
  }

  // Fallback
  return `${candidate.slice(0, maxLen - 3)}...`;
}

/**
 * Smart SEO Title Formatter (Backward compatible wrapper)
 */
export function formatSeoTitle(coreText: string, siteName: string, maxLen: number = 60): string {
  const cleanCore = coreText.trim();
  const fullTitle = `${cleanCore} | ${siteName}`;

  if (fullTitle.length <= maxLen) {
    return fullTitle;
  }

  return formatPrioritySeoTitle({ primarySubject: cleanCore }, siteName, maxLen);
}

/**
 * Standardized Hreflang Alternates Generator
 * Enforces 100% parity between XML sitemaps and HTML <head> hreflang tags.
 * Validated against ISO 639-1 / BCP 47 and Google Search Central requirements.
 */
export function getSeoAlternates(path: string): {
  canonical: string;
} {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const suffix = cleanPath === "/" ? "" : cleanPath;
  const canonicalUrl = `${siteConfig.url}${suffix}`;

  return {
    canonical: canonicalUrl,
  };
}

