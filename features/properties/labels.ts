import type { Database } from "@/lib/database.types.generated";
import {
  Home,
  Building2,
  Hotel,
  Map as MapIcon,
  Briefcase,
  Warehouse,
  Store,
  Waves,
  Palmtree,
  MoreHorizontal,
  LucideIcon,
} from "lucide-react";

/** === ENUM TYPES === */
export type PropertyRow = Database["public"]["Tables"]["properties_core"]["Row"];
export type PropertyType = "CONDO" | "HOUSE" | "TOWNHOME" | "LAND" | "COMMERCIAL_BUILDING" | "WAREHOUSE" | "OFFICE_BUILDING" | "VILLA" | "POOL_VILLA" | "HOME_OFFICE" | "OTHER";
export type ListingType = "SALE" | "RENT" | "SALE_AND_RENT";
export type PropertyStatus = "DRAFT" | "ACTIVE" | "UNDER_OFFER" | "RESERVED" | "SOLD" | "RENTED" | "ARCHIVED";

type MultiLangLabel = { th: string; en: string; cn: string; ru: string };

/** 
 * === MASTER CONFIGURATION ===
 * Unified source for UI, Logic, and DB
 */
export const PROPERTY_TYPE_CONFIG: Record<PropertyType, {
  label: MultiLangLabel;
  dbValue: number;
  icon: LucideIcon;
  gradient: string;
  order: number;
}> = {
  HOUSE: {
    label: { th: "บ้านเดี่ยว", en: "House", cn: "独栋别墅", ru: "Дом" },
    dbValue: 2,
    icon: Home,
    gradient: "from-purple-500 to-purple-600",
    order: 1
  },
  CONDO: {
    label: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Конโด" },
    dbValue: 1,
    icon: Building2,
    gradient: "from-blue-500 to-blue-600",
    order: 2
  },
  VILLA: {
    label: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
    dbValue: 8,
    icon: Palmtree,
    gradient: "from-rose-500 to-rose-600",
    order: 3
  },
  POOL_VILLA: {
    label: { th: "พูลวิลล่า", en: "Pool Villa", cn: "带泳池别墅", ru: "Вилла с бассейном" },
    dbValue: 9,
    icon: Waves,
    gradient: "from-cyan-500 to-blue-600",
    order: 4
  },
  OFFICE_BUILDING: {
    label: { th: "ออฟฟิศ", en: "Office", cn: "写字楼", ru: "Офис" },
    dbValue: 7,
    icon: Briefcase,
    gradient: "from-sky-500 to-sky-600",
    order: 5
  },
  TOWNHOME: {
    label: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
    dbValue: 3,
    icon: Hotel,
    gradient: "from-orange-500 to-orange-600",
    order: 7
  },
  HOME_OFFICE: {
    label: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
    dbValue: 11,
    icon: Building2,
    gradient: "from-blue-600 to-indigo-600",
    order: 6
  },
  LAND: {
    label: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
    dbValue: 4,
    icon: MapIcon,
    gradient: "from-green-500 to-green-600",
    order: 8
  },
  WAREHOUSE: {
    label: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
    dbValue: 6,
    icon: Warehouse,
    gradient: "from-yellow-500 to-yellow-600",
    order: 9
  },
  COMMERCIAL_BUILDING: {
    label: { th: "อาคารพาณิชย์", en: "Commercial", cn: "商铺", ru: "Коммерция" },
    dbValue: 5,
    icon: Store,
    gradient: "from-indigo-500 to-indigo-600",
    order: 10
  },
  OTHER: {
    label: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" },
    dbValue: 10,
    icon: MoreHorizontal,
    gradient: "from-slate-500 to-slate-600",
    order: 11
  }
};

/** 
 * === STATIC DB MAPPING (ZERO RUNTIME COST) ===
 */
export const PROPERTY_TYPE_DB_VALUE: Record<PropertyType, number> = {
  CONDO: 1, HOUSE: 2, TOWNHOME: 3, LAND: 4, COMMERCIAL_BUILDING: 5, WAREHOUSE: 6, OFFICE_BUILDING: 7, VILLA: 8, POOL_VILLA: 9, HOME_OFFICE: 11, OTHER: 10
};

export const LISTING_TYPE_DB_VALUE: Record<ListingType, number> = {
  SALE: 0, RENT: 1, SALE_AND_RENT: 2
};

export const PROPERTY_STATUS_DB_VALUE: Record<PropertyStatus, number> = {
  DRAFT: 0,
  ACTIVE: 1,
  UNDER_OFFER: 2,
  RESERVED: 3,
  SOLD: 4,
  RENTED: 5,
  ARCHIVED: 6,
};

/** === REVERSE MAPPING (O(1)) === */
export const getStatusFromDb = (v: number | null): PropertyStatus => {
  if (v === 0) return "DRAFT";
  if (v === 1) return "ACTIVE";
  if (v === 2) return "UNDER_OFFER";
  if (v === 3) return "RESERVED";
  if (v === 4) return "SOLD";
  if (v === 5) return "RENTED";
  if (v === 6) return "ARCHIVED";
  return "DRAFT";
};

export const getPropertyTypeFromDb = (v: number | null): PropertyType => {
  const map: Record<number, PropertyType> = { 1: "CONDO", 2: "HOUSE", 3: "TOWNHOME", 4: "LAND", 5: "COMMERCIAL_BUILDING", 6: "WAREHOUSE", 7: "OFFICE_BUILDING", 8: "VILLA", 9: "POOL_VILLA", 10: "OTHER", 11: "HOME_OFFICE" };
  return map[v || 1] || "CONDO";
};

export const getListingTypeFromDb = (v: number | null): ListingType => (v === 1 ? "RENT" : v === 2 ? "SALE_AND_RENT" : "SALE");

/** === UI ORDERING (ZOD COMPATIBLE) === */
export const PROPERTY_TYPE_ORDER = ["HOUSE", "CONDO", "VILLA", "POOL_VILLA", "OFFICE_BUILDING", "HOME_OFFICE", "TOWNHOME", "LAND", "WAREHOUSE", "COMMERCIAL_BUILDING", "OTHER"] as const satisfies readonly [PropertyType, ...PropertyType[]];
export const LISTING_TYPE_ORDER = ["SALE", "RENT", "SALE_AND_RENT"] as const satisfies readonly [ListingType, ...ListingType[]];
export const PROPERTY_STATUS_ORDER = ["DRAFT", "ACTIVE", "ARCHIVED", "UNDER_OFFER", "RESERVED", "SOLD", "RENTED"] as const satisfies readonly [PropertyStatus, ...PropertyStatus[]];

export const PROPERTY_TYPE_ENUM = PROPERTY_TYPE_ORDER;
export const LISTING_TYPE_ENUM = LISTING_TYPE_ORDER;
export const PROPERTY_STATUS_ENUM = PROPERTY_STATUS_ORDER;

/** === LEGACY COMPATIBILITY === */
export const PROPERTY_TYPE_LABELS: Record<PropertyType, MultiLangLabel> = {
  HOUSE: { th: "บ้านเดี่ยว", en: "House", cn: "独栋别墅", ru: "Дом" },
  CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Конโด" },
  VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
  POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "带泳池别墅", ru: "Вилла с бассейном" },
  OFFICE_BUILDING: { th: "ออฟฟิศ", en: "Office", cn: "写字楼", ru: "Офис" },
  TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
  LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
  WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
  COMMERCIAL_BUILDING: { th: "อาคารพาณิชย์", en: "Commercial", cn: "商铺", ru: "Коммерция" },
  HOME_OFFICE: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
  OTHER: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" }
};

export const LISTING_TYPE_LABELS: Record<ListingType, MultiLangLabel> = {
  SALE: { th: "ขาย", en: "Sale", cn: "出售", ru: "Продажа" },
  RENT: { th: "เช่า", en: "Rent", cn: "出租", ru: "Аренда" },
  SALE_AND_RENT: { th: "ขาย/เช่า", en: "Sale/Rent", cn: "出售/出租", ru: "Продажа/Аренда" }
};

export const PROPERTY_STATUS_LABELS: Record<PropertyStatus, MultiLangLabel> = {
  DRAFT: { th: "ร่าง", en: "Draft", cn: "草稿", ru: "Черновик" },
  ACTIVE: { th: "ใช้งาน", en: "Active", cn: "发布中", ru: "Активно" },
  ARCHIVED: { th: "เก็บถาวร", en: "Archived", cn: "已归档", ru: "В архиве" },
  UNDER_OFFER: { th: "ติดจอง", en: "Under Offer", cn: "预订中", ru: "Под предложением" },
  RESERVED: { th: "จองแล้ว", en: "Reserved", cn: "已预订", ru: "Забронировано" },
  SOLD: { th: "ขายแล้ว", en: "Sold", cn: "已售出", ru: "Продано" },
  RENTED: { th: "เช่าแล้ว", en: "Rented", cn: "已出租", ru: "Сдано" }
};

export const PROPERTY_TYPE_ICONS: Record<PropertyType, LucideIcon> = { HOUSE: Home, CONDO: Building2, VILLA: Palmtree, POOL_VILLA: Waves, OFFICE_BUILDING: Briefcase, HOME_OFFICE: Building2, TOWNHOME: Hotel, LAND: MapIcon, WAREHOUSE: Warehouse, COMMERCIAL_BUILDING: Store, OTHER: MoreHorizontal };
export const PROPERTY_TYPE_GRADIENTS: Record<PropertyType, string> = { HOUSE: "from-purple-500 to-purple-600", CONDO: "from-blue-500 to-blue-600", VILLA: "from-rose-500 to-rose-600", POOL_VILLA: "from-cyan-500 to-blue-600", OFFICE_BUILDING: "from-sky-500 to-sky-600", HOME_OFFICE: "from-blue-600 to-indigo-600", TOWNHOME: "from-orange-500 to-orange-600", LAND: "from-green-500 to-green-600", WAREHOUSE: "from-yellow-500 to-yellow-600", COMMERCIAL_BUILDING: "from-indigo-500 to-indigo-600", OTHER: "from-slate-500 to-slate-600" };

interface StatusStyle {
  dot: string;
  bg: string;
  hover: string;
  border: string;
  text: string;
}

export const PROPERTY_STATUS_STYLES: Record<PropertyStatus, StatusStyle> = {
  DRAFT: { dot: "bg-slate-400", bg: "bg-slate-50", hover: "hover:bg-slate-100", border: "border-slate-200", text: "text-slate-600" },
  ACTIVE: { dot: "bg-emerald-500", bg: "bg-emerald-50", hover: "hover:bg-emerald-100", border: "border-emerald-200", text: "text-emerald-700" },
  RESERVED: { dot: "bg-purple-500", bg: "bg-purple-50", hover: "hover:bg-purple-100", border: "border-purple-200", text: "text-purple-700" },
  UNDER_OFFER: { dot: "bg-amber-500", bg: "bg-amber-50", hover: "hover:bg-amber-100", border: "border-amber-200", text: "text-amber-700" },
  RENTED: { dot: "bg-sky-500", bg: "bg-sky-50", hover: "hover:bg-sky-100", border: "border-sky-200", text: "text-sky-700" },
  SOLD: { dot: "bg-rose-500", bg: "bg-rose-50", hover: "hover:bg-rose-100", border: "border-rose-200", text: "text-rose-700" },
  ARCHIVED: { dot: "bg-slate-600", bg: "bg-slate-100", hover: "hover:bg-slate-200", border: "border-slate-300", text: "text-slate-700" }
};

/** Helpers */
export const propertyTypeLabel = (v: PropertyType, lang: keyof MultiLangLabel = "th") => PROPERTY_TYPE_CONFIG[v]?.label[lang] || v;
export const propertyStatusLabel = (v: PropertyStatus, lang: keyof MultiLangLabel = "th"): string => PROPERTY_STATUS_LABELS[v]?.[lang] || v;
export const listingTypeLabel = (v: ListingType, lang: keyof MultiLangLabel = "th") => LISTING_TYPE_LABELS[v]?.[lang] || v;
export const safeEnumLabel = (map: Record<string, string>, v: string | null | undefined) => v ? (map[v] ?? String(v)) : "-";

/** === TRANSIT LABELS (NOW DYNAMIC IN V3) === 
 * These are kept for legacy styles, but the list is now fetched from `ref_master_data`
 */
export const TRANSIT_TYPE_ENUM = [
  "BTS",
  "MRT",
  "MRT_PURPLE",
  "MRT_YELLOW",
  "MRT_PINK",
  "ARL",
  "SRT_RED",
  "GOLD",
  "BRT",
  "EXPRESSWAY",
  "MAIN_ROAD",
  "OTHER"
] as const;
export type TransitType = (typeof TRANSIT_TYPE_ENUM)[number];

export const TRANSIT_TYPE_LABELS: Record<TransitType, MultiLangLabel> = {
  BTS: { th: "รถไฟฟ้า BTS (สายสีเขียว)", en: "BTS Skytrain", cn: "曼谷大众运输系统 (BTS)", ru: "Надземное metro BTS" },
  MRT: { th: "รถไฟฟ้า MRT (สายสีน้ำเงิน)", en: "MRT Blue Line", cn: "曼谷地铁蓝线", ru: "Метро MRT (Синяя линия)" },
  MRT_PURPLE: { th: "รถไฟฟ้า MRT (สายสีม่วง)", en: "MRT Purple Line", cn: "曼谷地铁紫线", ru: "Метро MRT (Фиолетовая линия)" },
  MRT_YELLOW: { th: "รถไฟฟ้า MRT (สายสีเหลือง)", en: "MRT Yellow Line", cn: "曼谷地铁黄线", ru: "Метро MRT (Желтая линия)" },
  MRT_PINK: { th: "รถไฟฟ้า MRT (สายสีชมพู)", en: "MRT Pink Line", cn: "曼谷地铁粉红线", ru: "Метро MRT (Розовая линия)" },
  ARL: { th: "Airport Rail Link", en: "Airport Rail Link", cn: "机场快铁 (ARL)", ru: "Аэроэкспресс ARL" },
  SRT_RED: { th: "รถไฟฟ้าสายสีแดง", en: "SRT Red Line", cn: "泰国国家铁路红线", ru: "Красная линия SRT" },
  GOLD: { th: "รถไฟฟ้าสายสีทอง", en: "Gold Line", cn: "金线", ru: "Золотая линия" },
  BRT: { th: "รถโดยสารด่วนพิเศษ BRT", en: "BRT Bus", cn: "快速公交系统 BRT", ru: "Автобус BRT" },
  EXPRESSWAY: { th: "จุดขึ้นลงทางด่วน", en: "Expressway Connection", cn: "高速公路", ru: "Шоссе" },
  MAIN_ROAD: { th: "ถนนหลัก", en: "Main Road", cn: "主干道", ru: "Главная дорога" },
  OTHER: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" }
};

export const TRANSIT_TYPE_STYLES: Record<TransitType, { bg: string; text: string; icon: string }> = {
  BTS: { bg: "bg-green-50", text: "text-green-700", icon: "text-green-500" },
  MRT: { bg: "bg-blue-50", text: "text-blue-700", icon: "text-blue-500" },
  MRT_PURPLE: { bg: "bg-purple-50", text: "text-purple-700", icon: "text-purple-500" },
  MRT_YELLOW: { bg: "bg-yellow-50", text: "text-yellow-700", icon: "text-yellow-500" },
  MRT_PINK: { bg: "bg-pink-50", text: "text-pink-700", icon: "text-pink-500" },
  ARL: { bg: "bg-red-50", text: "text-red-700", icon: "text-red-500" },
  SRT_RED: { bg: "bg-rose-50", text: "text-rose-700", icon: "text-rose-500" },
  GOLD: { bg: "bg-amber-50", text: "text-amber-700", icon: "text-amber-500" },
  BRT: { bg: "bg-cyan-50", text: "text-cyan-700", icon: "text-cyan-500" },
  EXPRESSWAY: { bg: "bg-orange-50", text: "text-orange-700", icon: "text-orange-500" },
  MAIN_ROAD: { bg: "bg-violet-50", text: "text-violet-700", icon: "text-violet-500" },
  OTHER: { bg: "bg-slate-50", text: "text-slate-700", icon: "text-slate-500" },
};

export const DEFAULT_TRANSIT_TYPES = [
  {
    code: "BTS",
    label: { th: "BTS (สายสีเขียว)", en: "BTS Skytrain", cn: "曼谷大众运输系统 (BTS)", ru: "Надземное метро BTS" },
    metadata: { color: "#22c55e", bg_color: "bg-green-500" }
  },
  {
    code: "MRT",
    label: { th: "MRT (สายสีน้ำเงิน)", en: "MRT Blue Line", cn: "曼谷地铁蓝线", ru: "Метро MRT (Синяя линия)" },
    metadata: { color: "#3b82f6", bg_color: "bg-blue-600" }
  },
  {
    code: "MRT_PURPLE",
    label: { th: "MRT (สายสีม่วง)", en: "MRT Purple Line", cn: "曼谷地铁紫线", ru: "Метро MRT (Фиолетовая линия)" },
    metadata: { color: "#a855f7", bg_color: "bg-purple-600" }
  },
  {
    code: "MRT_YELLOW",
    label: { th: "MRT (สายสีเหลือง)", en: "MRT Yellow Line", cn: "曼谷地铁黄线", ru: "Метро MRT (Желтая линия)" },
    metadata: { color: "#eab308", bg_color: "bg-yellow-400" }
  },
  {
    code: "MRT_PINK",
    label: { th: "MRT (สายสีชมพู)", en: "MRT Pink Line", cn: "曼谷地铁粉红线", ru: "Метро MRT (Розовая линия)" },
    metadata: { color: "#ec4899", bg_color: "bg-pink-400" }
  },
  {
    code: "ARL",
    label: { th: "Airport Rail Link", en: "Airport Rail Link", cn: "机场快铁 (ARL)", ru: "Аэроэкспресс ARL" },
    metadata: { color: "#ef4444", bg_color: "bg-red-900" }
  },
  {
    code: "SRT_RED",
    label: { th: "รถไฟฟ้าสายสีแดง", en: "SRT Red Line", cn: "泰国国家铁路红线", ru: "Красная линия SRT" },
    metadata: { color: "#f43f5e", bg_color: "bg-red-600" }
  },
  {
    code: "GOLD",
    label: { th: "MRT (สายสีทอง)", en: "Gold Line", cn: "金线", ru: "Золотая линия" },
    metadata: { color: "#d97706", bg_color: "bg-amber-600" }
  },
  {
    code: "BRT",
    label: { th: "รถโดยสารด่วนพิเศษ BRT", en: "BRT Bus", cn: "快速公交系统 BRT", ru: "Автобус BRT" },
    metadata: { color: "#06b6d4", bg_color: "bg-yellow-600" }
  },
  {
    code: "MRT_ORANGE",
    label: { th: "MRT (สายสีส้ม)", en: "MRT Orange Line", cn: "曼谷地铁 MRT (橙线)", ru: "Метро MRT (Оранжевая линия)" },
    metadata: { color: "#ff961f", bg_color: "bg-orange-500" }
  },
  {
    code: "OTHER",
    label: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" },
    metadata: { color: "#64748b", bg_color: "bg-slate-500" }
  }
];

export const FACILITY_SYNONYMS: Record<string, string[]> = {
  pool: ["สระว่ายน้ำ", "swimming pool", "pool", "สระส่วนกลาง", "สระ"],
  fitness: ["ฟิตเนส", "fitness", "gym", "โรงยิม", "ห้องออกกำลังกาย", "ออกกำลังกาย"],
  security: ["ระบบรักษาความปลอดภัย", "รปภ", "security", "รักษาความปลอดภัย", "24/7", "24 ชม."],
  cctv: ["กล้องวงจรปิด", "cctv", "วงจรปิด"],
  parking: ["ที่จอดรถ", "parking", "car park", "จอดรถ"],
  elevator: ["ลิฟต์", "ลิฟต์โดยสาร", "elevator", "lift"],
  keycard: ["คีย์การ์ด", "keycard", "key card", "เข้า-ออกด้วยคีย์การ์ด", "access card"],
  garden: ["สวน", "สวนหย่อม", "garden", "สวนส่วนกลาง", "สวนดาดฟ้า", "park"],
  library: ["ห้องสมุด", "library", "co-working", "coworking"],
  playground: ["สนามเด็กเล่น", "playground"],
  sauna: ["ซาวน่า", "sauna", "ห้องอบไอน้ำ", "steam"],
  lobby: ["ล็อบบี้", "lobby", "reception", "แผนกต้อนรับ"],
  clubhouse: ["คลับเฮ้าส์", "clubhouse", "club house", "เลานจ์", "lounge"],
  ev: ["ev charger", "ev charging", "ชาร์จรถยนต์ไฟฟ้า", "จุดชาร์จ", "รถยนต์ไฟฟ้า"],
};

export const NEARBY_PLACE_CATEGORIES = [
  { value: "School", label: "โรงเรียน / มหาวิทยาลัย" }, { value: "Mall", label: "ห้างสรรพสินค้า / ตลาด" }, { value: "Hospital", label: "โรงพยาบาล" }, { value: "Airport", label: "สนามบิน" }, { value: "Transport", label: "ทางด่วน" }, { value: "Park", label: "สวนสาธารณะ" }, { value: "Office", label: "สถานที่ทำงาน" }, { value: "Other", label: "อื่นๆ" }
] as const;

export const POPULAR_AREAS = [
  "อ่อนนุช", "บางนา", "ลาดพร้าว", "พระราม 9", "สุขุมวิท", "อารีย์", "ทองหล่อ", "เอกมัย", "สยาม", "รัชดา", "ปิ่นเกล้า", "นนทบุรี", "รามอินทรา", "สาทร", "สีลม", "พญาไท", "ราชเทวี", "สะพานควาย", "พหลโยธิน", "เจริญกรุง", "พัฒนาการ", "ศรีนครินทร์", "เพชรบุรี", "พร้อมพงษ์", "นานา", "อโศก"
] as const;

export const UNIT_LAYOUT_ENUM = [
  "STUDIO",
  "SIMPLEX",
  "ONE_BED_PLUS",
  "DUPLEX",
  "LOFT",
  "PENTHOUSE",
  "COMBINE",
  "TWIN_HOUSE",
  "SERVICED_OFFICE",
] as const;

export type UnitLayout = (typeof UNIT_LAYOUT_ENUM)[number];

export const UNIT_LAYOUT_CONFIG: Record<
  UnitLayout,
  {
    label: MultiLangLabel;
    propertyTypes: PropertyType[];
  }
> = {
  STUDIO: {
    label: { th: "สตูดิโอ", en: "Studio", cn: "开间 Studio", ru: "Студия" },
    propertyTypes: ["CONDO"],
  },
  SIMPLEX: {
    label: { th: "ห้องชั้นเดียวปกติ", en: "Simplex", cn: "平层公寓", ru: "Обычная" },
    propertyTypes: ["CONDO"],
  },
  ONE_BED_PLUS: {
    label: { th: "1 ห้องนอนพลัส", en: "1 Bed Plus", cn: "1卧+多功能房", ru: "1 Спальня Плюс" },
    propertyTypes: ["CONDO"],
  },
  DUPLEX: {
    label: { th: "ดูเพล็กซ์ 2 ชั้น", en: "Duplex", cn: "复式 Duplex", ru: "Дуплекс" },
    propertyTypes: ["CONDO"],
  },
  LOFT: {
    label: { th: "ลอฟท์ เพดานสูง", en: "Loft", cn: "挑高 Loft", ru: "Лофт" },
    propertyTypes: ["CONDO"],
  },
  PENTHOUSE: {
    label: { th: "เพนท์เฮาส์", en: "Penthouse", cn: "顶层豪宅 Penthouse", ru: "Пентхаус" },
    propertyTypes: ["CONDO"],
  },
  COMBINE: {
    label: { th: "ห้อง Combine", en: "Combined Unit", cn: "打通大户型", ru: "Объединённая" },
    propertyTypes: ["CONDO"],
  },
  TWIN_HOUSE: {
    label: { th: "บ้านแฝด", en: "Twin House", cn: "双拼别墅", ru: "Таунхаус / Дуплекс дом" },
    propertyTypes: ["HOUSE", "TOWNHOME"],
  },
  SERVICED_OFFICE: {
    label: { th: "Serviced Office", en: "Serviced Office", cn: "服务式办公室", ru: "Сервисный офис" },
    propertyTypes: ["OFFICE_BUILDING", "HOME_OFFICE"],
  },
};

export const getUnitLayoutsForPropertyType = (propertyType?: string | null): UnitLayout[] => {
  const pt = (propertyType || "CONDO").toUpperCase() as PropertyType;
  return UNIT_LAYOUT_ENUM.filter((key) => UNIT_LAYOUT_CONFIG[key].propertyTypes.includes(pt));
};

export const unitLayoutLabel = (v: string | null | undefined, lang: keyof MultiLangLabel = "th"): string => {
  if (!v) return "";
  const cfg = UNIT_LAYOUT_CONFIG[v.toUpperCase() as UnitLayout];
  return cfg?.label[lang] || v;
};

/**
 * Shared unit layout inference from Thai/EN/CN real-estate market text for properties
 * missing an explicit `unit_layout` tag.
 */
export function inferUnitLayoutFromText(
  text: string,
  options?: { propertyType?: string | null; bedrooms?: number | null; defaultCondoSimplex?: boolean },
): UnitLayout | null {
  const pt = (options?.propertyType || "CONDO").toUpperCase();
  if (pt === "HOUSE" || pt === "TOWNHOME") {
    if (/บ้านแฝด|แฝดอิสระ|twin\s*house|twin\s*home|semi[\s-]*detached|duplex\s*house/i.test(text)) {
      return "TWIN_HOUSE";
    }
    return null;
  }
  if (pt === "OFFICE_BUILDING" || pt === "HOME_OFFICE") {
    if (/serviced?\s*office|ออฟฟิศพร้อมใช้|ออฟฟิศสำเร็จรูป|สำนักงานพร้อมใช้|private\s*office/i.test(text)) {
      return "SERVICED_OFFICE";
    }
    return null;
  }
  if (pt !== "CONDO") return null;

  if (/penthouse|เพนท์?เฮ้า?ส์?|เพ้นท์?เฮ้า?ส์?|sky\s*villa|สกายวิลล่า|ห้องชั้นบนสุด/i.test(text)) {
    return "PENTHOUSE";
  }
  if (/\bduplex\b|ดูเพล็?กซ์?|ดูเพ็?กซ์?|คอนโด\s*(?:2|สอง)\s*ชั้น|ห้อง\s*(?:2|สอง)\s*ชั้น|(?:2|two)[\s-]*(?:story|storey|floor)s?\s*(?:condo|unit|room)/i.test(text)) {
    return "DUPLEX";
  }
  if (/\bloft\b|ลอฟท์?|ลอฟต์?|double\s*volume|high\s*ceiling|เพดานสูง|ฝ้าสูง|โถงสูง|ชั้นลอย|mezzanine|duo\s*space|ดูโอ\s*สเปซ|vertiplex|เวอร์ติเพล็กซ์?/i.test(text)) {
    return "LOFT";
  }
  if (/1\s*(?:bed(?:room)?|br|b\b|ห้องนอน|นอน)\s*(?:\+|plus|พลัส|พลาส)|1\s*\+\s*1\s*(?:bed|br|นอน|ห้อง)?|1\s*(?:ห้องนอน|นอน)\s*(?:[+&และ,/\s]|มี)*\s*(?:1\s*)?(?:ห้องทำงาน|ห้องอเนกประสงค์|ห้องหนังสือ|อเนกประสงค์|study|office|multipurpose)|1\s*(?:bed(?:room)?|br)\s*(?:with|\+|and)\s*(?:study|office|multipurpose)|ห้องพลัส/i.test(text)) {
    return "ONE_BED_PLUS";
  }
  if (/\bcombine(?:d)?\b|คอมบายน์?|ห้องตีทะลุ|ตีทะลุ|ห้องเชื่อมกัน|รวม\s*2\s*ห้อง/i.test(text)) {
    return "COMBINE";
  }
  if (
    options?.bedrooms === 0 ||
    ((options?.bedrooms == null || options.bedrooms === 0) &&
      /สตูดิโอ|ห้องสตู|\bสตู\b|\bstudio\b/i.test(text))
  ) {
    return "STUDIO";
  }
  return options?.defaultCondoSimplex ? "SIMPLEX" : null;
}

/** === MINIMUM CONTRACT / SHORT-TERM RENTAL OPTIONS === */
export const MAX_CONTRACT_OPTIONS = ["1", "3", "6", "12", "24", "36"] as const;
export type MaxContractOption = (typeof MAX_CONTRACT_OPTIONS)[number];

export const MAX_CONTRACT_LABELS: Record<MaxContractOption, MultiLangLabel> = {
  "1": {
    th: "1 เดือนขึ้นไป",
    en: "1+ Month",
    cn: "1个月起租",
    ru: "От 1 месяца",
  },
  "3": {
    th: "3 เดือนขึ้นไป",
    en: "3+ Months",
    cn: "3个月起租",
    ru: "От 3 месяцев",
  },
  "6": {
    th: "6 เดือนขึ้นไป",
    en: "6+ Months",
    cn: "6个月起租",
    ru: "От 6 месяцев",
  },
  "12": {
    th: "1 ปีขึ้นไป",
    en: "1+ Year",
    cn: "1年起租",
    ru: "От 1 года",
  },
  "24": {
    th: "2 ปีขึ้นไป",
    en: "2+ Years",
    cn: "2年起租",
    ru: "От 2 лет",
  },
  "36": {
    th: "3 ปีขึ้นไป",
    en: "3+ Years",
    cn: "3年起租",
    ru: "От 3 лет",
  },
};

export const maxContractLabel = (
  v: string | null | undefined,
  lang: keyof MultiLangLabel = "th",
): string => {
  if (!v || v === "ALL") return "";
  const cfg = MAX_CONTRACT_LABELS[v as MaxContractOption];
  return cfg ? cfg[lang] : `${v} ${lang === "en" ? "Mo" : lang === "cn" ? "个月" : lang === "ru" ? "мес" : "เดือน"}`;
};

export const shortTermBadgeLabel = (
  months: number | null | undefined,
  lang: keyof MultiLangLabel = "th",
): string => {
  if (!months || months <= 0 || months > 6) return "";
  if (lang === "en") return months === 1 ? "1 Mo+ Short-Term" : `${months} Mo+ Short-Term`;
  if (lang === "cn") return `短租 ${months}个月起`;
  if (lang === "ru") return `От ${months} мес.`;
  return months === 1 ? "รับ 1 เดือน" : `ระยะสั้น ${months} ด.+`;
};
