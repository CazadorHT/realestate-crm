import { siteConfig } from "@/lib/site-config";
import {
  propertyTypeLabel,
  LISTING_TYPE_LABELS,
  type PropertyType,
  type ListingType,
} from "@/features/properties/labels";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { getProvinceName, translateLocation, PROVINCES } from "@/lib/utils/provinces";

import {
  type BotLang,
  type FlexBubble,
  type FlexMessage,
  type QuickReplyItem,
  type QuickReply,
} from "@/types/line";

export type {
  BotLang,
  FlexBubble,
  FlexMessage,
  QuickReplyItem,
  QuickReply, PropertyForFlex,
};


interface PropertyForFlex {
  id: string;
  slug?: string | null;
  title: string;
  title_en?: string | null;
  title_cn?: string | null;
  title_ru?: string | null;
  project_name?: string | null;
  project_name_en?: string | null;
  project_name_cn?: string | null;
  project_name_ru?: string | null;
  price?: number | null;
  rental_price?: number | null;
  original_price?: number | null;
  original_rental_price?: number | null;
  property_type?: string | null;
  property_type_en?: string | null;
  property_type_cn?: string | null;
  property_type_ru?: string | null;
  listing_type?: string | null;
  listing_type_en?: string | null;
  listing_type_cn?: string | null;
  listing_type_ru?: string | null;
  popular_area?: string | null;
  popular_area_en?: string | null;
  popular_area_cn?: string | null;
  popular_area_ru?: string | null;
  district?: string | null;
  district_en?: string | null;
  district_cn?: string | null;
  district_ru?: string | null;
  province?: string | null;
  province_en?: string | null;
  province_cn?: string | null;
  province_ru?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  size_sqm?: number | null;
  land_size_sqwah?: number | null;
  property_images?: { image_url: string; is_cover?: boolean }[];
}

/**
 * Common locations dictionary for static translation when DB fields are empty.
 */
export const LOCATION_MAP: Record<string, Record<BotLang, string>> = {
  สนามบิน: { th: "สนามบิน", en: "Suvarnabhumi Airport", cn: "素万那普机场", ru: "Аэропорт Суварнабхуми" },
  บางนา: { th: "บางนา", en: "Bang Na", cn: "邦纳", ru: "Банг На" },
  วัฒนา: { th: "วัฒนา", en: "Watthana", cn: "瓦塔纳", ru: "Ваттана" },
  คลองเตย: { th: "คลองเตย", en: "Khlong Toei", cn: "孔提", ru: "Клонг Тей" },
  พระโขนง: { th: "พระโขนง", en: "Phra Khanong", cn: "帕卡隆", ru: "Пхра Кханонг" },
  ห้วยขวาง: { th: "ห้วยขวาง", en: "Huai Khwang", cn: "辉煌", ru: "Хуай Кванг" },
  พญาไท: { th: "พญาไท", en: "Phaya Thai", cn: "琶亚泰", ru: "Пхая Тхай" },
  ราชเทวี: { th: "ราชเทวี", en: "Ratchathewi", cn: "拉差贴威", ru: "Ратчатхеви" },
  ปทุมวัน: { th: "ปทุมวัน", en: "Pathum Wan", cn: "巴吞旺", ru: "Патхум Ван" },
  สวนหลวง: { th: "สวนหลวง", en: "Suan Luang", cn: "宣鑾", ru: "Суан Луанг" },
  สาทร: { th: "สาทร", en: "Sathon", cn: "沙吞", ru: "Саторн" },
  บางคอแหลม: { th: "บางคอแหลม", en: "Bang Kho Laem", cn: "邦科兰", ru: "Банг Кхо Лаем" },
  ยานนาวา: { th: "ยานนาวา", en: "Yan Nawa", cn: "延纳瓦", ru: "Ян Нава" },
  ประเวศ: { th: "ประเวศ", en: "Prawet", cn: "普拉威", ru: "Правет" },
  บางกะปิ: { th: "บางกะปิ", en: "Bang Kapi", cn: "邦甲必", ru: "Банг Капи" },
  ลาดพร้าว: { th: "ลาดพร้าว", en: "Lat Phrao", cn: "叻拋", ru: "Лат Пхрао" },
  จตุจักร: { th: "จตุจักร", en: "Chatuchak", cn: "恰图恰", ru: "Чатучак" },
  เพชรบุรี: { th: "เพชรบุรี", en: "Phetchaburi", cn: "碧武里", ru: "Пхетчабури" },
  บางรัก: { th: "บางรัก", en: "Bang Rak", cn: "挽叻", ru: "Банг Рак" },
  ดินแดง: { th: "ดินแดง", en: "Din Daeng", cn: "丁登", ru: "Дин Дэнг" },
  คลองสาน: { th: "คลองสาน", en: "Khlong San", cn: "空讪", ru: "Клонг Сан" },
};

/**
 * Optimize image URL for LINE Flex Messages via wsrv.nl CDN proxy.
 * Resizes to 800x600 JPEG (~40KB instead of ~200KB from Supabase)
 * and caches on wsrv.nl CDN → LINE servers hit cache, not Supabase.
 */
function optimizeImageForLine(url: string): string {
  if (!url || url.includes("placehold.co")) return url;
  // Already proxied
  if (url.includes("wsrv.nl")) return url;
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=800&h=600&fit=cover&output=jpg&q=75`;
}

/**
 * Resolve primary + secondary Flex Card headline across all LINE templates:
 * - TH mode: EN project name prominent on top, (TH project name) on second line (or title fallback)
 * - EN / CN / RU modes: localized project name or title
 */
function resolveFlexPropertyHeadline(
  prop: {
    title?: string | null;
    title_en?: string | null;
    title_cn?: string | null;
    title_ru?: string | null;
    project_name?: string | null;
    project_name_en?: string | null;
    project_name_cn?: string | null;
    project_name_ru?: string | null;
  },
  lang: BotLang,
): { headline: string; subHeadline: string | null } {
  const thProject = prop.project_name?.trim() || "";
  const enProject = prop.project_name_en?.trim() || "";
  const cnProject = prop.project_name_cn?.trim() || "";
  const ruProject = prop.project_name_ru?.trim() || "";
  const thTitle = prop.title?.trim() || "";
  const enTitle = prop.title_en?.trim() || "";
  const cnTitle = prop.title_cn?.trim() || "";
  const ruTitle = prop.title_ru?.trim() || "";

  if (lang === "th") {
    if (enProject) {
      return {
        headline: enProject,
        subHeadline:
          thProject && thProject.toLowerCase() !== enProject.toLowerCase()
            ? `(${thProject})`
            : null,
      };
    }
    if (thProject) {
      return { headline: thProject, subHeadline: null };
    }
    if (enTitle) {
      return {
        headline: enTitle,
        subHeadline:
          thTitle && thTitle.toLowerCase() !== enTitle.toLowerCase()
            ? `(${thTitle})`
            : null,
      };
    }
    return { headline: thTitle || "—", subHeadline: null };
  }

  if (lang === "en") {
    return {
      headline: enProject || enTitle || thProject || thTitle || "—",
      subHeadline: null,
    };
  }

  if (lang === "cn") {
    return {
      headline: cnProject || cnTitle || enProject || thProject || thTitle || "—",
      subHeadline: null,
    };
  }

  return {
    headline: ruProject || ruTitle || enProject || thProject || thTitle || "—",
    subHeadline: null,
  };
}

// ============================
// i18n Strings
// ============================
export const T: Record<string, Record<BotLang, string>> = {
  welcome_title: {
    th: "ยินดีต้อนรับค่ะ! 🎉",
    en: "Welcome! 🎉",
    cn: "欢迎！🎉",
    ru: "Добро пожаловать! 🎉",
  },
  welcome_subtitle: {
    th: "เราพร้อมช่วยคุณค้นหาทรัพย์ในฝัน",
    en: "We're ready to help you find your dream property",
    cn: "我们随时帮您找到理想房产",
    ru: "Мы поможем вам найти дом мечты",
  },
  welcome_cta: {
    th: "เลือกเมนูด้านล่างเพื่อเริ่มต้น 👇",
    en: "Select a menu below to start 👇",
    cn: "请选择以下菜单开始 👇",
    ru: "Выберите меню ниже 👇",
  },
  menu_search: {
    th: "ค้นหาทรัพย์ ตามประเภท",
    en: "Search by property type",
    cn: "按类型搜索",
    ru: "Поиск по типу",
  },
  menu_deposit: {
    th: "ฝากขาย / ฝากเช่าทรัพย์",
    en: "List your property",
    cn: "委托出售/出租",
    ru: "Разместить объект",
  },
  menu_contact: {
    th: "ติดต่อเจ้าหน้าที่",
    en: "Contact our team",
    cn: "联系我们",
    ru: "Связаться с нами",
  },
  btn_website: {
    th: "🌐 เปิดเว็บไซต์",
    en: "🌐 Open Website",
    cn: "🌐 访问网站",
    ru: "🌐 На сайт",
  },
  qr_search: {
    th: "🏠 ค้นหาทรัพย์",
    en: "🏠 Search Property",
    cn: "🏠 搜索房产",
    ru: "🏠 Поиск",
  },
  qr_deposit: {
    th: "📝 ฝากขาย/เช่า",
    en: "📝 Deposit Property",
    cn: "📝 委托房产",
    ru: "📝 Разместить",
  },
  qr_contact: {
    th: "📞 ติดต่อเจ้าหน้าที่",
    en: "📞 Contact Us",
    cn: "📞 联系我们",
    ru: "📞 Контакты",
  },
  qr_lang: {
    th: "🌐 เปลี่ยนภาษา",
    en: "🌐 Language",
    cn: "🌐 切换语言",
    ru: "🌐 Язык",
  },
  select_type: {
    th: "เลือกประเภททรัพย์ที่สนใจ 👇",
    en: "Select property type 👇",
    cn: "请选择房产类型 👇",
    ru: "Выберите тип 👇",
  },
  select_area: {
    th: "เลือกทำเลที่สนใจ 📍",
    en: "Select location 📍",
    cn: "选择地点 📍",
    ru: "Выберите район 📍",
  },
  no_results: {
    th: "ขออภัยค่ะ ไม่พบทรัพย์{context} ในขณะนี้\n\nลองค้นหาประเภทอื่น หรือพิมพ์ชื่อทำเลที่ต้องการได้เลยนะคะ 😊",
    en: "Sorry, no properties found{context} at the moment.\n\nTry another type or type a location name 😊",
    cn: "很抱歉，暂时没有找到{context}的房产。\n\n请尝试其他类型或输入地点名称 😊",
    ru: "Извините, объектов {context} не найдено.\n\nПопробуйте другой тип или поиск по району 😊",
  },
  found_n: {
    th: "พบ {n} ทรัพย์",
    en: "Found {n} properties",
    cn: "找到 {n} 个房产",
    ru: "Найдено: {n}",
  },
  found_in_area: {
    th: "พบ {n} ทรัพย์ใน {area}",
    en: "Found {n} properties in {area}",
    cn: "在{area}找到{n}个房产",
    ru: "Найдено {n} в {area}",
  },
  btn_detail: {
    th: "ดูรายละเอียด",
    en: "View Details",
    cn: "查看详情",
    ru: "Подробнее",
  },
  btn_contact_short: {
    th: "ติดต่อ",
    en: "Contact",
    cn: "联系",
    ru: "Связаться",
  },
  price_ask: {
    th: "ราคาติดต่อสอบถาม",
    en: "Price on request",
    cn: "价格面议",
    ru: "Цена по запросу",
  },
  per_month: {
    th: "/เดือน",
    en: "/mo",
    cn: "/月",
    ru: "/мес",
  },
  bed: { th: "นอน", en: "bed", cn: "卧", ru: "спал" },
  bath: { th: "น้ำ", en: "bath", cn: "浴", ru: "ванн" },
  location: { th: "ทำเล", en: "Location", cn: "地点", ru: "Район" },
  contact_title: {
    th: "📞 ติดต่อเจ้าหน้าที่",
    en: "📞 Contact Our Team",
    cn: "📞 联系我们",
    ru: "📞 Контакты",
  },
  deposit_title: {
    th: "📝 ฝากขาย / ฝากเช่าทรัพย์",
    en: "📝 List Your Property",
    cn: "📝 委托出售/出租",
    ru: "📝 Разместить объект",
  },
  deposit_desc: {
    th: "ฝากทรัพย์กับเราฟรี! ไม่มีค่าใช้จ่าย\nเจ้าหน้าที่จะติดต่อกลับภายใน 24 ชม.",
    en: "List with us for free!\nOur team will contact you within 24 hours.",
    cn: "免费委托！\n我们的团队将在24小时内联系您。",
    ru: "Разместите объект бесплатно!\nМы свяжемся с вами в течение 24 часов.",
  },
  deposit_point1: {
    th: "ลงประกาศฟรี ไม่มีค่าใช้จ่าย",
    en: "Free listing, no charges",
    cn: "免费发布，无需费用",
    ru: "Бесплатное размещение",
  },
  deposit_point2: {
    th: "ทีมงานดูแลตลอดกระบวนการ",
    en: "Full support throughout the process",
    cn: "全程专业服务",
    ru: "Полная поддержка",
  },
  deposit_point3: {
    th: "เข้าถึงผู้ซื้อ/ผู้เช่ากว่าพันคน",
    en: "Reach thousands of buyers/tenants",
    cn: "覆盖数千买家/租户",
    ru: "Тысячи покупателей",
  },
  deposit_btn: {
    th: "📝 ฝากทรัพย์กับเรา",
    en: "📝 List Your Property",
    cn: "📝 委托房产",
    ru: "📝 Разместить объект",
  },
  lang_select: {
    th: "กรุณาเลือกภาษา\nPlease select language.\n请选择语言。\nПожалуйста, выберите язык.",
    en: "กรุณาเลือกภาษา\nPlease select language.\n请选择语言。\nПожалуйста, выберите язык.",
    cn: "กรุณาเลือกภาษา\nPlease select language.\n请选择语言。\nПожалуйста, выберите язык.",
    ru: "กรุณาเลือกภาษา\nPlease select language.\n请选择语言。\nПожалуйста, выберите язык.",
  },
  lang_changed: {
    th: "เปลี่ยนเป็นภาษาไทยแล้วค่ะ 🇹🇭",
    en: "Language changed to English 🇬🇧",
    cn: "已切换为中文 🇨🇳",
    ru: "Язык изменен на русский 🇷🇺",
  },
  search_fallback_fail: {
    th: 'ขออภัยค่ะ ไม่พบทรัพย์ที่ตรงกับ "{text}"\n\nลองพิมพ์ชื่อทำเล หรือประเภททรัพย์ เช่น "คอนโด บางนา"\nหรือพิมพ์ "เมนู" เพื่อดูตัวเลือกทั้งหมดค่ะ 😊',
    en: 'Sorry, no properties found matching "{text}"\n\nTry typing a location or property type, e.g. "Condo Bangna"\nOr type "menu" to see all options 😊',
    cn: '很抱歉，没有找到匹配"{text}"的房产\n\n请尝试输入地点或类型，例如"公寓 曼纳"\n或输入"菜单"查看所有选项 😊',
    ru: 'Извините, объектов по запросу "{text}" не найдено.\n\nПопробуйте ввести район или тип, например "Кондо Бангна"\nИли введите "меню", чтобы увидеть все варианты 😊',
  },
  btn_view_details: {
    th: "🌐 ดูรายละเอียดเพิ่ม",
    en: "🌐 View Details",
    cn: "🌐 查看更多",
    ru: "🌐 Подробнее",
  },
  btn_book_viewing: {
    th: "❤️ สนใจ",
    en: "❤️ Interested",
    cn: "❤️ 感兴趣",
    ru: "❤️ Интересует",
  },
  btn_contact_agent: {
    th: "💬 ติดต่อเจ้าหน้าที่",
    en: "💬 Contact Agent",
    cn: "💬 联系中介",
    ru: "💬 Связаться",
  },
  book_viewing_text: {
    th: "สนใจทรัพย์: {title}\n(รหัส: {id})",
    en: "Interested in: {title}\n(ID: {id})",
    cn: "对这套房感兴趣: {title}\n(编号: {id})",
    ru: "Интересует объект: {title}\n(ID: {id})",
  },
  interested_reply: {
    th: "ขอบคุณที่สนใจนะคะ! 🙏 เจ้าหน้าที่จะติดต่อกลับหาคุณโดยเร็วที่สุดค่ะ 😊✨",
    en: "Thank you for your interest! 🙏 Our team will get back to you as soon as possible. 😊✨",
    cn: "感谢您的关注！🙏 我们的团队会尽快与您联系。😊✨",
    ru: "Спасибо за интерес! 🙏 Мы свяжемся с вами в ближайшее время. 😊✨",
  },
};

export function t(
  key: string,
  lang: BotLang,
  replacements?: Record<string, string>,
): string {
  let str = T[key]?.[lang] || T[key]?.th || key;
  if (replacements) {
    for (const [k, v] of Object.entries(replacements)) {
      str = str.replace(`{${k}}`, v);
    }
  }
  return str;
}

// Property type labels per language
const propertyTypeLabel_I18N: Record<string, Record<BotLang, string>> = {
  HOUSE: { th: "บ้านเดี่ยว", en: "House", cn: "独栋别墅", ru: "Дом" },
  CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Кондо" },
  OFFICE_BUILDING: { th: "สำนักงานออฟฟิศ", en: "Office", cn: "办公楼", ru: "Офис" },
  POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "泳池别墅", ru: "Пул Вилла" },
  VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
  TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
  LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
  WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
  COMMERCIAL_BUILDING: { th: "อาคารพาณิชย์", en: "Commercial", cn: "商业楼", ru: "Коммерция" },
  HOME_OFFICE: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
  OTHER: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" },
};

// Area labels (Global Cache for Bot translations)
export type AreaTranslations = Record<
  string,
  { en: string | null; cn: string | null; ru: string | null }
>;

function localizeArea(
  areaName: string,
  lang: BotLang,
  translations?: AreaTranslations,
): string {
  if (translations && translations[areaName]) {
    const trans = translations[areaName];
    if (lang === "en" && trans.en) return trans.en;
    if (lang === "cn" && trans.cn) return trans.cn;
    if (lang === "ru" && trans.ru) return trans.ru;
  }
  return areaName;
}

// ============================
// Quick Reply Buttons
// ============================
const PROPERTY_TYPE_EMOJI: Record<string, string> = {
  HOUSE: "🏠",
  CONDO: "🏢",
  TOWNHOME: "🏘️",
  LAND: "🗺️",
  OFFICE_BUILDING: "🏛️",
  WAREHOUSE: "🏭",
  COMMERCIAL_BUILDING: "🏪",
  VILLA: "🌴",
  POOL_VILLA: "🏊",
  HOME_OFFICE: "🏢",
  OTHER: "📦",
};

// ============================
// Language Selection
// ============================
export function buildLanguageSelection(): FlexMessage {
  return {
    type: "flex",
    altText: "กรุณาเลือกภาษา / Please select language",
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: "กรุณาเลือกภาษา",
            weight: "bold",
            size: "md",
            color: "#1E3A5F",
          },
          {
            type: "text",
            text: "Please select language.",
            size: "sm",
            color: "#666666",
            margin: "xs",
          },
          {
            type: "text",
            text: "请选择语言。",
            size: "sm",
            color: "#666666",
            margin: "xs",
          },
          { type: "separator", margin: "xl" },
          {
            type: "box",
            layout: "vertical",
            margin: "xl",
            spacing: "sm",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                spacing: "sm",
                contents: [
                  {
                    type: "button",
                    action: {
                      type: "postback",
                      label: "🇹🇭 ไทย",
                      data: "action=lang&value=th",
                      displayText: "ภาษาไทย 🇹🇭",
                    },
                    style: "primary",
                    color: "#1E3A5F",
                    height: "sm",
                  },
                  {
                    type: "button",
                    action: {
                      type: "postback",
                      label: "🇬🇧 English",
                      data: "action=lang&value=en",
                      displayText: "English 🇬🇧",
                    },
                    style: "secondary",
                    height: "sm",
                  },
                ],
              },
              {
                type: "box",
                layout: "horizontal",
                spacing: "sm",
                contents: [
                  {
                    type: "button",
                    action: {
                      type: "postback",
                      label: "🇨🇳 中文",
                      data: "action=lang&value=cn",
                      displayText: "中文 🇨🇳",
                    },
                    style: "secondary",
                    height: "sm",
                  },
                  {
                    type: "button",
                    action: {
                      type: "postback",
                      label: "🇷🇺 Русский",
                      data: "action=lang&value=ru",
                      displayText: "Русский 🇷🇺",
                    },
                    style: "secondary",
                    height: "sm",
                  },
                ],
              },
            ],
          },
        ],
        paddingAll: "lg",
      },
    },
  };
}

// ============================
// Welcome Greeting Flex
// ============================
export function buildWelcomeFlex(lang: BotLang = "th"): {
  messages: FlexMessage[];
} {
  const bubble: FlexBubble = {
    type: "bubble",
    size: "mega",
    header: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "box",
          layout: "vertical",
          contents: [
            {
              type: "text",
              text: siteConfig.name,
              color: "#FFFFFF",
              size: "xl",
              weight: "bold",
            },
            {
              type: "text",
              text: t("welcome_title", lang),
              color: "#FFFFFF",
              size: "lg",
              margin: "sm",
            },
          ],
        },
      ],
      backgroundColor: "#1E3A5F",
      paddingAll: "lg",
    },
    body: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "text",
          text: t("welcome_subtitle", lang),
          weight: "bold",
          size: "md",
          wrap: true,
          color: "#1E3A5F",
        },
        {
          type: "text",
          text: t("welcome_cta", lang),
          size: "sm",
          color: "#666666",
          margin: "md",
          wrap: true,
        },
        { type: "separator", margin: "xl" },
        {
          type: "box",
          layout: "vertical",
          margin: "xl",
          spacing: "md",
          contents: [
            {
              type: "box",
              layout: "horizontal",
              contents: [
                { type: "text", text: "🏠", size: "lg", flex: 0 },
                {
                  type: "text",
                  text: t("menu_search", lang),
                  size: "sm",
                  color: "#333333",
                  flex: 5,
                  gravity: "center",
                },
              ],
              spacing: "md",
            },
            {
              type: "box",
              layout: "horizontal",
              contents: [
                { type: "text", text: "📝", size: "lg", flex: 0 },
                {
                  type: "text",
                  text: t("menu_deposit", lang),
                  size: "sm",
                  color: "#333333",
                  flex: 5,
                  gravity: "center",
                },
              ],
              spacing: "md",
            },
            {
              type: "box",
              layout: "horizontal",
              contents: [
                { type: "text", text: "📞", size: "lg", flex: 0 },
                {
                  type: "text",
                  text: t("menu_contact", lang),
                  size: "sm",
                  color: "#333333",
                  flex: 5,
                  gravity: "center",
                },
              ],
              spacing: "md",
            },
          ],
        },
      ],
      paddingAll: "lg",
    },
    footer: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "button",
          action: {
            type: "uri",
            label: t("btn_website", lang),
            uri: siteConfig.url,
          },
          style: "primary",
          color: "#1E3A5F",
          height: "sm",
        },
      ],
      paddingAll: "md",
    },
  };

  const quickReply: QuickReply = {
    items: [
      {
        type: "action" as const,
        action: {
          type: "postback" as const,
          label: t("qr_search", lang).slice(0, 20),
          data: "action=search",
          displayText: t("qr_search", lang),
        },
      },
      {
        type: "action" as const,
        action: {
          type: "postback" as const,
          label: t("qr_deposit", lang).slice(0, 20),
          data: "action=deposit",
          displayText: t("qr_deposit", lang),
        },
      },
      {
        type: "action" as const,
        action: {
          type: "postback" as const,
          label: t("qr_contact", lang).slice(0, 20),
          data: "action=contact",
          displayText: t("qr_contact", lang),
        },
      },
      {
        type: "action" as const,
        action: {
          type: "postback" as const,
          label: t("qr_lang", lang).slice(0, 20),
          data: "action=change_lang",
          displayText: t("qr_lang", lang),
        },
      },
    ],
  };

  return {
    messages: [
      {
        type: "flex",
        altText: t("welcome_title", lang),
        contents: bubble,
        quickReply,
      },
    ],
  };
}

// ============================
// Property Type Quick Reply
// ============================
export function buildPropertyTypeQuickReply(
  lang: BotLang = "th",
  activeTypes?: string[],
): { type: "text"; text: string; quickReply: QuickReply } {
  // Use DB-sourced activeTypes if provided, otherwise show common types
  const typesToShow: string[] =
    activeTypes && activeTypes.length > 0
      ? activeTypes.slice(0, 13) // LINE Quick Reply max 13
      : [
          "CONDO",
          "HOUSE",
          "TOWNHOME",
          "VILLA",
          "POOL_VILLA",
          "OFFICE_BUILDING",
          "LAND",
          "WAREHOUSE",
          "COMMERCIAL_BUILDING",
        ];

  const items: QuickReplyItem[] = typesToShow.map((type) => {
    const label =
      propertyTypeLabel_I18N[type]?.[lang] ||
      propertyTypeLabel(type as PropertyType, "th") ||
      type;
    return {
      type: "action" as const,
      action: {
        type: "postback" as const,
        label: `${PROPERTY_TYPE_EMOJI[type] || "📦"} ${label}`.slice(0, 20),
        data: new URLSearchParams({ action: "select_type", type }).toString(),
        displayText: `${PROPERTY_TYPE_EMOJI[type] || "📦"} ${label}`,
      },
    };
  });

  return {
    type: "text",
    text: t("select_type", lang),
    quickReply: { items },
  };
}

// ============================
// Area Quick Reply (per type)
// ============================
export function buildAreaQuickReply(
  propertyType: string,
  areas: string[],
  lang: BotLang = "th",
  areaTranslations?: AreaTranslations,
): { type: "text"; text: string; quickReply: QuickReply } {
  const typeLabel =
    propertyTypeLabel_I18N[propertyType]?.[lang] ||
    propertyTypeLabel(propertyType as PropertyType, "th") ||
    propertyType;

  const limitedAreas = areas.slice(0, 13);

  const items: QuickReplyItem[] = limitedAreas.map((area) => {
    const localizedLabel = localizeArea(area, lang, areaTranslations);
    return {
      type: "action" as const,
      action: {
        type: "postback" as const,
        label: `📍 ${localizedLabel}`.slice(0, 20),
        data: new URLSearchParams({
          action: "select_area",
          type: propertyType,
          area: area,
        }).toString(),
        displayText: `📍 ${localizedLabel}`,
      },
    };
  });

  return {
    type: "text",
    text: `${typeLabel} — ${t("select_area", lang)}`,
    quickReply: { items },
  };
}

// ============================
// Search Result Text
// ============================
export function buildSearchResultText(
  n: number,
  propertyType: string,
  area?: string,
  lang: BotLang = "th",
  areaTranslations?: AreaTranslations,
): { type: "text"; text: string; quickReply: QuickReply } {
  const typeLabel =
    propertyTypeLabel_I18N[propertyType]?.[lang] ||
    propertyTypeLabel(propertyType as PropertyType, "th") ||
    propertyType;

  let text = t("found_n", lang, { n: String(n) });
  if (area) {
    const localizedArea = localizeArea(area, lang, areaTranslations);
    text += ` ${t("in_area", lang, { area: localizedArea })}`;
  }
  text += ` ${t("for_type", lang, { type: typeLabel })}`;

  const items: QuickReplyItem[] = [
    {
      type: "action" as const,
      action: {
        type: "postback" as const,
        label: t("qr_search_again", lang).slice(0, 20),
        data: "action=search",
        displayText: t("qr_search_again", lang),
      },
    },
  ];

  return {
    type: "text",
    text: text,
    quickReply: { items },
  };
}

// ============================
// Property Flex Carousel
// ============================
export function buildPropertyCarousel(
  properties: PropertyForFlex[],
  headerText?: string,
  lang: BotLang = "th",
  areaTranslations?: AreaTranslations,
): FlexMessage {
  const bubbles: FlexBubble[] = properties
    .map((prop) => {
      try {
        const coverImage = prop.property_images?.find((img) => img.is_cover);
        const rawImageUrl =
          coverImage?.image_url ||
          prop.property_images?.[0]?.image_url ||
          "https://placehold.co/600x400?text=No+Image";

        const ensureHttps = (url: string) => {
          if (!url) return "https://placehold.co/600x400?text=No+URL";
          let cleanUrl = url.trim();
          if (cleanUrl.startsWith("http://")) {
            cleanUrl = cleanUrl.replace("http://", "https://");
          } else if (cleanUrl.startsWith("//")) {
            cleanUrl = "https:" + cleanUrl;
          }
          // LINE Limit: 1000 chars for URIs
          if (cleanUrl.length > 1000) {
            return "https://placehold.co/600x400?text=URL+Too+Long";
          }
          return cleanUrl;
        };

        const slug = prop.slug || prop.id;
        const encodedSlug = encodeURIComponent(slug);
        const baseUrl = siteConfig.url.endsWith("/")
          ? siteConfig.url.slice(0, -1)
          : siteConfig.url;

        let propertyUrl = ensureHttps(`${baseUrl}/properties/${encodedSlug}`);

        // Fallback: If URL with slug is too long (> 1000), use ID which is shorter
        if (propertyUrl.length > 950 && prop.slug) {
          propertyUrl = ensureHttps(`${baseUrl}/properties/${prop.id}`);
        }

        const imageUrl = optimizeImageForLine(ensureHttps(getPublicImageUrl(rawImageUrl)));

        // Localized headline: EN prominent + (TH) secondary line
        const { headline: carouselHeadline, subHeadline: carouselSubHeadline } =
          resolveFlexPropertyHeadline(prop, lang);

        // Price display logic (New enhanced version based on Inquiry action)
        const priceContents = [];
        const hasRent =
          (prop.rental_price || 0) > 0 || (prop.original_rental_price || 0) > 0;
        const hasSale = (prop.price || 0) > 0 || (prop.original_price || 0) > 0;

        const createPriceNode = (
          current: number | null,
          original: number | null,
          unit: string,
        ) => {
          const pNodes = [];
          const mainPrice = current || original;
          if (!mainPrice) return [];

          if (original && current && original > current) {
            const discount = Math.round(
              ((original - current) / original) * 100,
            );
            pNodes.push({
              type: "box",
              layout: "horizontal",
              contents: [
                {
                  type: "box",
                  layout: "vertical",
                  contents: [
                    {
                      type: "text",
                      text: `฿${original.toLocaleString()}`,
                      size: "xs",
                      color: "#888888",
                      decoration: "line-through",
                    },
                    {
                      type: "text",
                      text: `฿${current.toLocaleString()}${unit}`,
                      weight: "bold",
                      size: "md",
                      color: "#E53935",
                    },
                  ],
                },
                {
                  type: "box",
                  layout: "vertical",
                  contents: [
                    {
                      type: "text",
                      text: `-${discount}%`,
                      size: "xxs",
                      color: "#E53935",
                      weight: "bold",
                      align: "center",
                      gravity: "center",
                    },
                  ],
                  backgroundColor: "#FFEBEE",
                  paddingAll: "xs",
                  cornerRadius: "sm",
                  margin: "sm",
                  flex: 0,
                },
              ],
              alignItems: "center",
            });
          } else {
            pNodes.push({
              type: "text",
              text: `฿${mainPrice.toLocaleString()}${unit}`,
              weight: "bold",
              size: "md",
              color: "#E53935",
            });
          }
          return pNodes;
        };

        if (hasRent) {
          priceContents.push(
            ...createPriceNode(
              prop.rental_price ?? null,
              prop.original_rental_price ?? null,
              t("per_month", lang),
            ),
          );
        }
        if (hasSale) {
          if (hasRent) priceContents.push({ type: "separator", margin: "xs" });
          priceContents.push(
            ...createPriceNode(
              prop.price ?? null,
              prop.original_price ?? null,
              "",
            ),
          );
        }
        if (priceContents.length === 0) {
          priceContents.push({
            type: "text",
            text: t("price_ask", lang),
            weight: "bold",
            size: "md",
            color: "#E53935",
          });
        }

        return {
          type: "bubble",
          hero: {
            type: "image",
            url: imageUrl,
            size: "full",
            aspectRatio: "4:3",
            aspectMode: "cover",
            action: { type: "uri", uri: propertyUrl },
          },
          body: {
            type: "box",
            layout: "vertical",
            contents: [
              {
                type: "text",
                text: carouselHeadline,
                weight: "bold",
                size: "sm",
                wrap: true,
                maxLines: 2,
                color: "#1E3A5F",
              },
              ...(carouselSubHeadline
                ? [
                    {
                      type: "text" as const,
                      text: carouselSubHeadline,
                      size: "xxs" as const,
                      color: "#888888",
                      wrap: true,
                      maxLines: 1,
                      margin: "xs" as const,
                    },
                  ]
                : []),
              // Price Section
              {
                type: "box",
                layout: "vertical",
                margin: "sm",
                spacing: "xs",
                contents: priceContents,
              },
              // Area
              ...(prop.popular_area
                ? [
                    {
                      type: "text",
                      text: `📍 ${localizeArea(prop.popular_area, lang, areaTranslations)}`,
                      size: "xxs",
                      color: "#888888",
                      margin: "xs",
                    },
                  ]
                : []),
              // Specs Row (Simplified - matching user's working example)
              {
                type: "box",
                layout: "horizontal",
                margin: "md",
                contents: [
                  {
                    type: "text",
                    text: `🛏️ ${prop.bedrooms || "-"}`,
                    size: "xxs",
                    color: "#666666",
                    flex: 1,
                  },
                  {
                    type: "text",
                    text: `🚿 ${prop.bathrooms || "-"}`,
                    size: "xxs",
                    color: "#666666",
                    flex: 1,
                    align: "center",
                  },
                  {
                    type: "text",
                    text: `📏 ${prop.size_sqm || "-"} ${lang === "th" ? "ตร.ม." : lang === "ru" ? "кв.м." : "sqm"}`,
                    size: "xxs",
                    color: "#666666",
                    flex: 2,
                    align: "center",
                  },
                ],
              },
            ],
            paddingAll: "md",
          },
          footer: {
            type: "box",
            layout: "horizontal",
            spacing: "sm",
            contents: [
              {
                type: "button",
                style: "primary",
                height: "sm",
                action: {
                  type: "uri",
                  label: t("btn_detail", lang),
                  uri: propertyUrl,
                },
                color: "#1E3A5F",
                flex: 1,
              },
              {
                type: "button",
                style: "secondary",
                height: "sm",
                action: {
                  type: "uri",
                  label: t("btn_contact_short", lang),
                  uri: `${propertyUrl}#contact`,
                },
                flex: 1,
              },
            ],
            paddingAll: "md",
          },
        };
      } catch (err) {
        console.error(`[BOT] Error building bubble for property:`, err);
        return null;
      }
    })
    .filter(Boolean) as FlexBubble[];

  const validBubbles = bubbles.slice(0, 10);

  return {
    type: "flex",
    altText: headerText || t("found_n", lang, { n: String(properties.length) }),
    contents: {
      type: "carousel",
      contents: validBubbles,
    },
  };
}

// ============================
// Contact Info Message
// ============================
export function buildContactInfoMessage(lang: BotLang = "th"): FlexMessage {
  return {
    type: "flex",
    altText: t("contact_title", lang),
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: t("contact_title", lang),
            weight: "bold",
            size: "lg",
            color: "#1E3A5F",
          },
          { type: "separator", margin: "lg" },
          {
            type: "box",
            layout: "vertical",
            margin: "lg",
            spacing: "md",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "📱", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: siteConfig.contact.phone,
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                    weight: "bold",
                  },
                ],
                spacing: "md",
              },
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "💬", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: `LINE: ${siteConfig.contact.lineId}`,
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                    weight: "bold",
                  },
                ],
                spacing: "md",
              },
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "✉️", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: siteConfig.contact.email,
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                    weight: "bold",
                  },
                ],
                spacing: "md",
              },
            ],
          },
        ],
        paddingAll: "lg",
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            action: {
              type: "uri",
              label: t("btn_website", lang),
              uri: siteConfig.url,
            },
            style: "primary",
            color: "#1E3A5F",
            height: "sm",
          },
        ],
        paddingAll: "md",
      },
    },
  };
}

// ============================
// Deposit / List Property Message
// ============================
export function buildDepositFlex(lang: BotLang = "th"): FlexMessage {
  return {
    type: "flex",
    altText: t("deposit_title", lang),
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: t("deposit_title", lang),
            weight: "bold",
            size: "lg",
            color: "#1E3A5F",
          },
          {
            type: "text",
            text: t("deposit_desc", lang),
            size: "sm",
            color: "#666666",
            margin: "lg",
            wrap: true,
          },
          {
            type: "box",
            layout: "vertical",
            margin: "xl",
            spacing: "sm",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "✅", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: t("deposit_point1", lang),
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                  },
                ],
                spacing: "md",
              },
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "✅", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: t("deposit_point2", lang),
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                  },
                ],
                spacing: "md",
              },
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  { type: "text", text: "✅", size: "sm", flex: 0 },
                  {
                    type: "text",
                    text: t("deposit_point3", lang),
                    size: "sm",
                    color: "#333333",
                    flex: 5,
                  },
                ],
                spacing: "md",
              },
            ],
          },
        ],
        paddingAll: "lg",
      },
      footer: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          {
            type: "button",
            action: {
              type: "uri",
              label: t("deposit_btn", lang),
              uri: `${siteConfig.url}/#deposit-section`,
            },
            style: "primary",
            color: "#7C3AED",
            height: "sm",
          },
          {
            type: "button",
            action: {
              type: "message",
              label: t("qr_contact", lang).slice(0, 20),
              text: "ติดต่อเจ้าหน้าที่",
            },
            style: "secondary",
            height: "sm",
          },
        ],
        paddingAll: "md",
      },
    },
  };
}

// ============================
// Deposit Interactive Flow Builders
// ============================
export function buildDepositTransactionTypeQuickReply(lang: BotLang = "th"): {
  type: "text";
  text: string;
  quickReply: QuickReply;
} {
  const titleMap: Record<BotLang, string> = {
    th: "ยินดีให้บริการฝากขาย/ฝากเช่าครับ 📝\n\nคุณลูกค้าต้องการเลือกประเภทประกาศแบบไหนครับ?",
    en: "Glad to assist with listing your property 📝\nWhich type of listing would you like?",
    cn: "很高兴为您提供房产委托服务 📝\n请问您想选择哪种发布类型？",
    ru: "Рады помочь с размещением объекта 📝\nКакой тип объявления вас интересует?",
  };

  return {
    type: "text",
    text: titleMap[lang] || titleMap["th"],
    quickReply: {
      items: [
        {
          type: "action",
          action: {
            type: "message",
            label: lang === "th" ? "🔵 ฝากเช่า" : "🔵 Rent",
            text: "ฝากเช่า",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: lang === "th" ? "🔴 ฝากขาย" : "🔴 Sale",
            text: "ฝากขาย",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: lang === "th" ? "🟣 ฝากขาย/เช่า" : "🟣 Sale & Rent",
            text: "ฝากขาย/เช่า",
          },
        },
      ],
    },
  };
}

export function buildDepositPropertyTypeQuickReply(
  txType: string,
  lang: BotLang = "th",
): { type: "text"; text: string; quickReply: QuickReply } {
  const titleMap: Record<BotLang, string> = {
    th: `คุณลูกค้าสนใจฝาก [${txType}] อสังหาริมทรัพย์ประเภทไหนครับ? 🏢`,
    en: `What type of property would you like to [${txType}]? 🏢`,
    cn: `您想[${txType}]哪种类型的房产？🏢`,
    ru: `Какой тип недвижимости вы хотите [${txType}]? 🏢`,
  };

  const types = [
    { label: "🏢 คอนโด", val: "คอนโด" },
    { label: "🏡 บ้านเดี่ยว", val: "บ้านเดี่ยว" },
    { label: "🏠 ทาวน์โฮม", val: "ทาวน์โฮม" },
    { label: "🏢 ออฟฟิศ/สำนักงาน", val: "ออฟฟิศ/สำนักงาน" },
    { label: "🏬 อาคารพาณิชย์", val: "อาคารพาณิชย์" },
    { label: "🏭 โกดัง/โรงงาน", val: "โกดัง/โรงงาน" },
    { label: "🏞️ ที่ดิน", val: "ที่ดิน" },
  ];

  return {
    type: "text",
    text: titleMap[lang] || titleMap["th"],
    quickReply: {
      items: types.map((t) => ({
        type: "action" as const,
        action: {
          type: "message" as const,
          label: t.label.slice(0, 20),
          text: `ฝาก${txType}:${t.val}`,
        },
      })),
    },
  };
}

export function buildDepositSummaryMessage(
  txType: string,
  propType: string,
  lang: BotLang = "th",
): { type: "text"; text: string; quickReply: QuickReply } {
  const textTH = `รับทราบครับ! สนใจฝาก [${txType}] ประเภท [${propType}] นะครับ 😊

เพื่อให้ประเมินราคาได้เร็วขึ้น รบกวนส่งข้อมูลเพิ่มเติมทิ้งไว้ได้เลยครับ:

• ทำเล / ย่านที่ตั้ง (หรือชื่อโครงการ)

• ขนาดพื้นที่ (ตร.ม.)

• ราคาที่ตั้งไว้

• รูปถ่าย / สิ่งอำนวยความสะดวก

*(หากไม่สะดวกส่งข้อมูล ระบบรับเรื่องไว้แล้ว เดี๋ยวเจ้าหน้าที่ติดต่อกลับครับ)*

เดี๋ยวทางเราสรุปข้อมูลและให้แอดมินรีบจัดการให้ครับ!`;

  return {
    type: "text",
    text: textTH,
    quickReply: {
      items: [
        {
          type: "action",
          action: {
            type: "message",
            label: "📞 ติดต่อเจ้าหน้าที่",
            text: "ติดต่อเจ้าหน้าที่",
          },
        },
      ],
    },
  };
}

// ============================
// No Results Message
// ============================
export function buildNoResultsMessage(
  context: string,
  lang: BotLang = "th",
): { type: "text"; text: string; quickReply: QuickReply } {
  return {
    type: "text",
    text: t("no_results", lang, { context }),
    quickReply: {
      items: [
        {
          type: "action" as const,
          action: {
            type: "message" as const,
            label: t("qr_search", lang).slice(0, 20),
            text: "ค้นหาทรัพย์",
          },
        },
      ],
    },
  };
} // ============================
// Commission Statement Flex
// ============================
export function buildCommissionStatementFlex(data: {
  dealTitle: string;
  agentName: string;
  role: string;
  grossAmount: number;
  whtAmount: number;
  netAmount: number;
  date: string;
}): FlexMessage {
  return {
    type: "flex",
    altText: `ใบแจ้งค่าคอมมิชชั่น: ${data.dealTitle}`,
    contents: {
      type: "bubble",
      size: "mega",
      header: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: "ใบสรุปยอดคอมมิชชั่น",
            weight: "bold",
            color: "#FFFFFF",
            size: "lg",
          },
          {
            type: "text",
            text: data.date,
            color: "#AABBDD",
            size: "xs",
          },
        ],
        backgroundColor: "#1E3A5F",
        paddingAll: "lg",
      },
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: data.dealTitle,
            weight: "bold",
            size: "md",
            wrap: true,
            color: "#1E3A5F",
          },
          {
            type: "box",
            layout: "horizontal",
            contents: [
              {
                type: "text",
                text: "Recipient:",
                size: "xs",
                color: "#888888",
                flex: 2,
              },
              {
                type: "text",
                text: data.agentName,
                size: "xs",
                color: "#333333",
                flex: 4,
                weight: "bold",
              },
            ],
            margin: "md",
          },
          {
            type: "box",
            layout: "horizontal",
            contents: [
              {
                type: "text",
                text: "Role:",
                size: "xs",
                color: "#888888",
                flex: 2,
              },
              {
                type: "text",
                text: data.role,
                size: "xs",
                color: "#333333",
                flex: 4,
              },
            ],
          },
          { type: "separator", margin: "lg" },
          {
            type: "box",
            layout: "vertical",
            margin: "lg",
            spacing: "sm",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  {
                    type: "text",
                    text: "Gross Amount",
                    size: "sm",
                    color: "#555555",
                  },
                  {
                    type: "text",
                    text: `฿${data.grossAmount.toLocaleString()}`,
                    size: "sm",
                    align: "end",
                    weight: "bold",
                  },
                ],
              },
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  {
                    type: "text",
                    text: "WHT (3%)",
                    size: "sm",
                    color: "#555555",
                  },
                  {
                    type: "text",
                    text: `-฿${data.whtAmount.toLocaleString()}`,
                    size: "sm",
                    align: "end",
                    color: "#E53935",
                  },
                ],
              },
            ],
          },
          {
            type: "box",
            layout: "vertical",
            margin: "xl",
            backgroundColor: "#F0F4F8",
            paddingAll: "md",
            cornerRadius: "md",
            contents: [
              {
                type: "box",
                layout: "horizontal",
                contents: [
                  {
                    type: "text",
                    text: "NET PAYOUT",
                    weight: "bold",
                    color: "#1E3A5F",
                    size: "sm",
                  },
                  {
                    type: "text",
                    text: `฿${data.netAmount.toLocaleString()}`,
                    weight: "bold",
                    color: "#0066CC",
                    align: "end",
                    size: "md",
                  },
                ],
              },
            ],
          },
        ],
        paddingAll: "lg",
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: "Thank you for being part of our team! 🚀",
            size: "xxs",
            align: "center",
            color: "#AAAAAA",
          },
        ],
        paddingAll: "sm",
      },
    },
  };
}

// ============================
// Social Post Flex Card
// ============================
export function buildSocialPostFlex(
  prop: PropertyForFlex,
  images: string[],
  customContent?: string,
  lang: BotLang = "th",
): FlexMessage {
  const ensureHttps = (url: string) => {
    if (!url) return "https://placehold.co/600x400?text=No+URL";
    let cleanUrl = url.trim();
    if (cleanUrl.startsWith("http://")) {
      cleanUrl = cleanUrl.replace("http://", "https://");
    } else if (cleanUrl.startsWith("//")) {
      cleanUrl = "https:" + cleanUrl;
    }
    if (cleanUrl.length > 1000) {
      return "https://placehold.co/600x400?text=URL+Too+Long";
    }
    return cleanUrl;
  };

  const rawBase = siteConfig.url;
  let baseUrl = rawBase;
  
  // If we're getting a localhost URL in a production-like context (LINE requires HTTPS), 
  // or if the URL is empty/missing, use the verified production domain as a robust fallback.
  if (!baseUrl || baseUrl.includes("localhost") || !baseUrl.startsWith("http")) {
    baseUrl = "https://vccasset.com";
  }
  
  baseUrl = baseUrl.replace(/\/$/, "");
  
  const targetId = prop.slug || prop.id;
  let propertyUrl = `${baseUrl}/properties/${encodeURIComponent(targetId || prop.id || "")}`;
  
  // Ensure it's never empty to avoid the "No URL" placeholder
  if (!targetId && !prop.id) {
    propertyUrl = baseUrl;
  }
  
  // Final sanitize via shared helper
  propertyUrl = ensureHttps(propertyUrl);

  // Localized Headline: EN prominent + (TH) secondary line
  const { headline: socialHeadline, subHeadline: socialSubHeadline } =
    resolveFlexPropertyHeadline(prop, lang);
  const title = socialHeadline;


  const propertyTypeLabel_I18N: Record<string, Record<string, string>> = {
    HOUSE: { th: "บ้านเดี่ยว", en: "Single House", cn: "独栋别墅", ru: "Дом" },
    CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Кондо" },
    TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
    LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
    OFFICE_BUILDING: { th: "สำนักงานออฟฟิศ", en: "Office Space", cn: "办公楼", ru: "Офисное здание" },
    WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
    COMMERCIAL_BUILDING: { th: "อาคารพาณิชย์", en: "Commercial Building", cn: "商用建筑", ru: "Коммерческое здание" },
    HOME_OFFICE: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
    VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
    POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "泳池别墅", ru: "Пул Вилла" },
    OTHER: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" },
  };

  const LISTING_TYPE_LABELS_I18N: Record<string, Record<string, string>> = {
    SALE: { th: "ขาย", en: "For Sale", cn: "出售", ru: "Продажа" },
    RENT: { th: "เช่า", en: "For Rent", cn: "出租", ru: "Аренда" },
    SALE_AND_RENT: {
      th: "ขายและเช่า",
      en: "Sale & Rent",
      cn: "出售/出租",
      ru: "Продажа и Аренда",
    },
  };

  const propertyTypeLabelValue =
    propertyTypeLabel_I18N[prop.property_type || ""]?.[lang] ||
    (lang === "th"
      ? propertyTypeLabel(prop.property_type as PropertyType, "th")
      : lang === "en"
        ? prop.property_type_en
        : lang === "cn"
          ? prop.property_type_cn
          : prop.property_type_ru) ||
    propertyTypeLabel(prop.property_type as PropertyType, "th") ||
    prop.property_type ||
    "—";

  const typeLabel =
    LISTING_TYPE_LABELS_I18N[prop.listing_type || ""]?.[lang] ||
    LISTING_TYPE_LABELS[prop.listing_type as ListingType] ||
    prop.listing_type ||
    (lang === "en" ? "Property" : lang === "cn" ? "房产" : lang === "ru" ? "Объект" : "ทรัพย์สิน");
  // 1. Localize location (static dictionary for common Thai areas since DB doesn't have localized fields)
  const translateLocation = (val: string | null | undefined, lang: BotLang) => {
    if (!val) return "";
    return LOCATION_MAP[val]?.[lang] || val;
  };

  // 1. Enhanced Location Logic (Flexible Localized Fields)
  const getLoc = (field: "popular_area" | "district" | "province", l: BotLang) => {
    // Try literal fields first (field_th, field_en, etc.)
    const localizedField =
      l === "en"
        ? prop[`${field}_en` as keyof PropertyForFlex]
        : l === "cn"
          ? prop[`${field}_cn` as keyof PropertyForFlex]
          : l === "ru"
            ? prop[`${field}_ru` as keyof PropertyForFlex]
            : prop[field as keyof PropertyForFlex];

    if (typeof localizedField === "string" && localizedField) return localizedField;

    // If TH, use base field
    if (l === "th") return (prop[field as keyof PropertyForFlex] as string) || "";

    // If not found in DB, use utilities
    if (field === "province") return getProvinceName((prop[field] as string) || "", l);
    return translateLocation((prop[field] as string) || "", l);
  };

  const tPopularArea = getLoc("popular_area", lang);
  const tDistrict = getLoc("district", lang);
  const tProvince = getLoc("province", lang);

  const locationText = [
    tPopularArea
      ? lang === "th"
        ? `ย่าน${tPopularArea}`
        : tPopularArea
      : null,
    tDistrict,
    tProvince,
  ]
    .filter(Boolean)
    .join(", ");

  // 2. Enhanced Price Display (Support Sale & Rent with Fallbacks)
  const formatPrice = (p: number | string | null | undefined) => {
    if (p === null || p === undefined || p === "" || p === 0) return null;
    const num = Number(p);
    return isNaN(num) ? p.toString() : num.toLocaleString();
  };

  const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : "出售";
  const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : "出租";
  const tBaht = lang === "th" ? "บาท" : lang === "en" ? "THB" : "泰铢";
  const tPerMonth = lang === "th" ? "/เดือน" : lang === "en" ? "/mo" : "/月";

  const saleVal = prop.price || prop.original_price;
  const rentVal = prop.rental_price || prop.original_rental_price;

  const lt = (prop.listing_type || "").toString().toUpperCase();

  let priceDisplay = "";
  if (lt === "SALE_AND_RENT" || lt === "RENT-SALE" || lt === "RENT_SALE") {
    const parts = [];
    if (saleVal) parts.push(`${tSale} ${formatPrice(saleVal)} ${tBaht}`);
    if (rentVal)
      parts.push(`${tRent} ${formatPrice(rentVal)} ${tBaht}${tPerMonth}`);
    priceDisplay = parts.join("\n") || t("price_ask", lang);
  } else if (lt === "RENT") {
    priceDisplay = rentVal
      ? `${formatPrice(rentVal)} ${tBaht}${tPerMonth}`
      : t("price_ask", lang);
  } else {
    priceDisplay = saleVal
      ? `${formatPrice(saleVal)} ${tBaht}`
      : t("price_ask", lang);
  }

  // Helper for Spec item (🛌, 🚿, etc)
  const specItem = (
    icon: string,
    text: string,
    align: "start" | "center" | "end" = "center",
  ) => ({
    type: "box" as const,
    layout: "vertical" as const,
    flex: 1,
    contents: [
      {
        type: "text" as const,
        text: `${icon} ${text}`,
        size: "xs" as const,
        color: "#666666",
        align: align,
      },
    ],
  });

  const headerImages =
    images.length > 0
      ? images.slice(0, 4)
      : ["https://placehold.co/600x400?text=Property+Image"];

  // Fill grid to 4 if needed for consistency
  const gridImages = [...headerImages];
  while (gridImages.length < 4 && headerImages.length > 0) {
    gridImages.push(headerImages[0]); // Duplicate cover if fewer than 4
  }

  const imageToFlexItem = (img: string) => ({
    type: "image" as const,
    url: ensureHttps(getPublicImageUrl(img)),
    size: "full" as const,
    aspectMode: "cover" as const,
    aspectRatio: "1:1",
    flex: 1,
  });

  const bubble: FlexBubble = {
    type: "bubble",
    size: "mega",
    header: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "text",
          text: `🔥 ${socialHeadline}`,
          weight: "bold",
          size: "lg",
          wrap: true,
          color: "#1E3A5F",
        },
        ...(socialSubHeadline
          ? [
              {
                type: "text" as const,
                text: socialSubHeadline,
                size: "xs" as const,
                color: "#888888",
                wrap: true,
                margin: "xs" as const,
              },
            ]
          : []),
        {
          type: "box",
          layout: "horizontal",
          margin: "xs",
          spacing: "sm",
          contents: [
            {
              type: "text",
              text: `${propertyTypeLabelValue} | ${typeLabel}`,
              size: "xs",
              color: "#888888",
              flex: 0,
            }
          ],
        },
      ],
      paddingAll: "lg",
      paddingBottom: "none",
    },
    body: {
      type: "box",
      layout: "vertical",
      paddingAll: "none",
      contents: [
        {
          type: "box",
          layout: "vertical",
          contents: [
            {
              type: "box",
              layout: "horizontal",
              contents: gridImages.slice(0, 2).map(imageToFlexItem),
              spacing: "xs",
            },
            {
              type: "box",
              layout: "horizontal",
              contents: gridImages.slice(2, 4).map(imageToFlexItem),
              spacing: "xs",
              margin: "xs",
            },
          ],
          paddingAll: "lg",
          paddingBottom: "none",
        },
        {
          type: "box",
          layout: "vertical",
          contents: [
            {
              type: "text",
              text: priceDisplay,
              weight: "bold",
              size: "md",
              color: "#E53935",
              wrap: true, // Allow price to wrap if it's dual
            },
            {
              type: "box",
              layout: "horizontal",
              margin: "md",
              contents: [
                {
                  type: "text",
                  text: "📍",
                  size: "sm",
                  flex: 0,
                },
                {
                  type: "text",
                  text: locationText || "—",
                  size: "xs",
                  color: "#666666",
                  margin: "sm",
                  wrap: true,
                },
              ],
            },
            {
              type: "box" as const,
              layout: "horizontal",
              margin: "lg" as const,
              contents: [
                specItem(
                  "🛌",
                  `${prop.bedrooms || "-"}${t("bed", lang)}`,
                  "start",
                ),
                specItem(
                  "🚿",
                  `${prop.bathrooms || "-"}${t("bath", lang)}`,
                  "center",
                ),
                ...(prop.size_sqm
                  ? [
                      specItem(
                        "",
                        `${prop.size_sqm} ${lang === "th" ? "ตร.ม." : lang === "ru" ? "кв.м." : "sq.m."}`,
                        prop.land_size_sqwah ? "center" : "end",
                      ),
                    ]
                  : []),
                ...(prop.land_size_sqwah
                  ? [
                      specItem(
                        "",
                        `${prop.land_size_sqwah}${lang === "th" ? "ตร.ว." : "sq.w."}`,
                        "end",
                      ),
                    ]
                  : []),
              ],
            },
          ],
          paddingAll: "lg",
        },
        ...(customContent
          ? [
              {
                type: "box" as const,
                layout: "vertical" as const,
                paddingAll: "lg" as const,
                paddingTop: "none" as const,
                contents: [
                  {
                    type: "separator" as const,
                    margin: "md" as const,
                  },
                  {
                    type: "text" as const,
                    text: customContent || (lang === "th" ? "รายละเอียดทรัพย์..." : lang === "en" ? "Property Details..." : "房产详情..."),
                    size: "xs" as const,
                    color: "#666666",
                    wrap: true,
                    margin: "lg" as const,
                  },
                ],
              },
            ]
          : []),
      ],
    },
    footer: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: [
        {
          type: "box",
          layout: "vertical",
          backgroundColor: "#1E3A5F",
          cornerRadius: "md",
          height: "40px",
          justifyContent: "center",
          action: {
            type: "uri",
            label: t("btn_view_details", lang),
            uri: propertyUrl,
          },
          contents: [
            {
              type: "text",
              text: t("btn_view_details", lang),
              color: "#FFFFFF",
              size: "xs",
              align: "center",
              weight: "bold",
            },
          ],
        },
        {
          type: "box",
          layout: "horizontal",
          spacing: "sm",
          contents: [
            {
              type: "box",
              layout: "vertical",
              backgroundColor: "#F5F5F5",
              cornerRadius: "md",
              height: "40px",
              justifyContent: "center",
              flex: 1,
              action: {
                type: "message",
                label: t("btn_book_viewing", lang),
                text: t("book_viewing_text", lang, {
                  title: title.slice(0, 150),
                  id: prop.id,
                }),
              },
              contents: [
                {
                  type: "text",
                  text: t("btn_book_viewing", lang),
                  color: "#666666",
                  size: "xs",
                  align: "center",
                },
              ],
            },
            {
              type: "box",
              layout: "vertical",
              backgroundColor: "#F5F5F5",
              cornerRadius: "md",
              height: "40px",
              justifyContent: "center",
              flex: 1,
              action: {
                type: "uri",
                label: t("btn_contact_agent", lang),
                uri: siteConfig.links.line || "https://line.me",
              },
              contents: [
                {
                  type: "text",
                  text: t("btn_contact_agent", lang),
                  color: "#666666",
                  size: "xs",
                  align: "center",
                },
              ],
            },
          ],
        },
      ],
      paddingAll: "md",
    },
  };

  return {
    type: "flex",
    altText: `แชร์ทรัพย์: ${title}`,
    contents: bubble,
  };
}

/**
 * 🏠 Rich Property Card Flex Message (2x2 Photos, Specs, Price, Colored Project Name & Multi-language)
 */
export function buildPropertyCardFlexMessage(
  prop: {
    id: string;
    slug?: string | null;
    title: string;
    title_en?: string | null;
    title_cn?: string | null;
    title_ru?: string | null;
    project_name?: string | null;
    project_name_en?: string | null;
    project_name_cn?: string | null;
    project_name_ru?: string | null;
    listing_type?: string | null;
    property_type?: string | null;
    price?: number | null;
    rental_price?: number | null;
    bedrooms?: number | null;
    bathrooms?: number | null;
    size_sqm?: number | null;
    land_size_sqwah?: number | null;
    popular_area?: string | null;
    popular_area_en?: string | null;
    popular_area_cn?: string | null;
    popular_area_ru?: string | null;
    district?: string | null;
    district_en?: string | null;
    district_cn?: string | null;
    district_ru?: string | null;
    province?: string | null;
    province_en?: string | null;
    province_cn?: string | null;
    province_ru?: string | null;
    images?: string[];
    imageUrl?: string | null;
  },
  lang: BotLang = "th",
  customPhone?: string | null,
): FlexMessage {
  const ensureHttps = (url: string) => {
    if (!url) return "https://placehold.co/600x400?text=No+Image";
    let cleanUrl = url.trim();
    if (cleanUrl.startsWith("http://")) {
      cleanUrl = cleanUrl.replace("http://", "https://");
    } else if (cleanUrl.startsWith("//")) {
      cleanUrl = "https:" + cleanUrl;
    }
    return cleanUrl;
  };

  const rawBase = siteConfig.url || "https://vccasset.com";
  const baseUrl = (!rawBase || rawBase.includes("localhost") || !rawBase.startsWith("http"))
    ? "https://vccasset.com"
    : rawBase.replace(/\/$/, "");

  const propertyUrl = `${baseUrl}/properties/${encodeURIComponent(prop.slug || prop.id)}`;

  // Multi-language Title (Fallback if no project)
  const title =
    (lang === "en"
      ? prop.title_en
      : lang === "cn"
        ? prop.title_cn
        : lang === "ru"
          ? prop.title_ru
          : prop.title) ||
    prop.title ||
    "—";

  // Listing Type Label
  const listingLabels: Record<string, Record<BotLang, string>> = {
    SALE: { th: "[ขาย]", en: "[For Sale]", cn: "[出售]", ru: "[Продажа]" },
    RENT: { th: "[ให้เช่า]", en: "[For Rent]", cn: "[出租]", ru: "[Аренда]" },
    SALE_AND_RENT: { th: "[ขาย/เช่า]", en: "[Sale/Rent]", cn: "[租售]", ru: "[Продажа/Аренда]" },
    SALE_RENT: { th: "[ขาย/เช่า]", en: "[Sale/Rent]", cn: "[租售]", ru: "[Продажа/Аренда]" },
  };

  const ltKey = (prop.listing_type || "").toUpperCase();
  const isRent = ltKey === "RENT";
  const listingLabel = listingLabels[ltKey]?.[lang] || (isRent ? "[ให้เช่า]" : "[ขาย]");

  // Property Type Label
  const propTypeLabels: Record<string, Record<BotLang, string>> = {
    CONDO: { th: "คอนโด", en: "Condo", cn: "公寓", ru: "Кондо" },
    HOUSE: { th: "บ้านเดี่ยว", en: "Single House", cn: "独栋别墅", ru: "Дом" },
    TOWNHOME: { th: "ทาวน์โฮม", en: "Townhome", cn: "联排别墅", ru: "Таунхаус" },
    LAND: { th: "ที่ดิน", en: "Land", cn: "土地", ru: "Земля" },
    OFFICE_BUILDING: { th: "ออฟฟิศ", en: "Office", cn: "办公楼", ru: "Офис" },
    COMMERCIAL_BUILDING: { th: "อาคารพาณิชย์", en: "Commercial", cn: "商用建筑", ru: "Коммерция" },
    HOME_OFFICE: { th: "โฮมออฟฟิศ", en: "Home Office", cn: "家庭办公室", ru: "Домашний офис" },
    VILLA: { th: "วิลล่า", en: "Villa", cn: "别墅", ru: "Вилла" },
    POOL_VILLA: { th: "พูลวิลล่า", en: "Pool Villa", cn: "泳池别墅", ru: "Пул вилла" },
    WAREHOUSE: { th: "โกดัง", en: "Warehouse", cn: "仓库", ru: "Склад" },
    OTHER: { th: "อื่นๆ", en: "Other", cn: "其他", ru: "Другое" },
  };

  const ptKey = (prop.property_type || "").toUpperCase();
  const propTypeLabel = propTypeLabels[ptKey]?.[lang] || prop.property_type || "";

  const propTypeEmojiMap: Record<string, string> = {
    CONDO: "🏢",
    HOUSE: "🏡",
    TOWNHOME: "🏘️",
    VILLA: "🏰",
    POOL_VILLA: "🏊",
    LAND: "🏞️",
    OFFICE_BUILDING: "🏬",
    HOME_OFFICE: "🏢",
    COMMERCIAL_BUILDING: "🏪",
    WAREHOUSE: "🏭",
  };
  const propEmoji = propTypeEmojiMap[ptKey] || "🏠";

  // Project / Main Headline (EN prominent + (TH) secondary line)
  const { headline: displayHeadline, subHeadline: displaySubHeadline } =
    resolveFlexPropertyHeadline(prop, lang);

  // Clean Badge Subtitle (Deal Type + Property Type)
  const subtitle = [
    listingLabel,
    propTypeLabel,
  ].filter(Boolean).join(" • ");

  // Main headline: Prioritize clean Project Name with Emoji
  const mainHeadline = `${propEmoji} ${displayHeadline}`;

  // Price formatting
  const formatNum = (num: number | null | undefined) =>
    num ? `฿${Number(num).toLocaleString()}` : null;

  const salePriceStr = formatNum(prop.price);
  const rentPriceStr = prop.rental_price ? `฿${Number(prop.rental_price).toLocaleString()}/${lang === "th" ? "เดือน" : lang === "en" ? "mo" : "月"}` : null;

  let priceText = "";
  if (ltKey === "RENT" && rentPriceStr) {
    priceText = rentPriceStr;
  } else if (ltKey === "SALE" && salePriceStr) {
    priceText = salePriceStr;
  } else if (salePriceStr && rentPriceStr) {
    priceText = `${salePriceStr} / ${rentPriceStr}`;
  } else {
    priceText = salePriceStr || rentPriceStr || (lang === "th" ? "สอบถามราคา" : "Contact for price");
  }

  // Location Localized (Only Popular Area + Province, No District/Subdistrict)
  const rawArea = (lang === "en" ? (prop.popular_area_en || prop.popular_area) : prop.popular_area) || "";
  const rawProv = (lang === "en" ? (prop.province_en || prop.province) : prop.province) || "";
  const area = translateLocation(rawArea, lang);
  const prov = translateLocation(rawProv, lang);
  const locationText = [area, prov].filter(Boolean).join(", ");

  // Images Grid: Collect up to 4 images
  const rawImages: string[] = [];
  if (Array.isArray(prop.images) && prop.images.length > 0) {
    rawImages.push(...prop.images);
  }
  if (prop.imageUrl && !rawImages.includes(prop.imageUrl)) {
    rawImages.unshift(prop.imageUrl);
  }

  const validImages = rawImages.filter(Boolean).map(ensureHttps);
  const heroImage = validImages[0] || "https://placehold.co/600x400?text=Property+Image";

  // Build Image Header
  let imageHeader: any;
  if (validImages.length >= 4) {
    // 2x2 Photo Grid
    imageHeader = {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "box",
          layout: "horizontal",
          contents: [
            {
              type: "image",
              url: validImages[0],
              size: "full",
              aspectRatio: "4:3",
              aspectMode: "cover",
              flex: 1,
            },
            {
              type: "image",
              url: validImages[1],
              size: "full",
              aspectRatio: "4:3",
              aspectMode: "cover",
              flex: 1,
            },
          ],
          spacing: "xs",
        },
        {
          type: "box",
          layout: "horizontal",
          contents: [
            {
              type: "image",
              url: validImages[2],
              size: "full",
              aspectRatio: "4:3",
              aspectMode: "cover",
              flex: 1,
            },
            {
              type: "image",
              url: validImages[3],
              size: "full",
              aspectRatio: "4:3",
              aspectMode: "cover",
              flex: 1,
            },
          ],
          spacing: "xs",
          margin: "xs",
        },
      ],
      paddingAll: "none",
    };
  } else {
    // Hero Single Photo (or 2-3)
    imageHeader = {
      type: "image",
      url: heroImage,
      size: "full",
      aspectRatio: "16:9",
      aspectMode: "cover",
    };
  }

  // Button Labels
  const viewDetailsLabel = {
    th: "ดูรายละเอียด",
    en: "View Details",
    cn: "查看详情",
    ru: "Подробнее",
  }[lang];

  const contactLabel = {
    th: "ติดต่อ",
    en: "Contact",
    cn: "联系我们",
    ru: "Контакты",
  }[lang];

  const contactUri = customPhone
    ? `tel:${customPhone}`
    : siteConfig.links.line || "https://line.me";

  const bedLabel = lang === "th" ? "นอน" : lang === "en" ? "Bed" : "房";
  const bathLabel = lang === "th" ? "น้ำ" : lang === "en" ? "Bath" : "卫";
  const sizeUnit = lang === "th" ? "ตร.ม." : "sq.m.";

  const bubble: FlexBubble = {
    type: "bubble",
    size: "mega",
    hero: imageHeader,
    body: {
      type: "box",
      layout: "vertical",
      spacing: "md",
      paddingAll: "lg",
      contents: [
        // Subtitle / Badges
        {
          type: "text",
          text: subtitle,
          size: "xs",
          color: isRent ? "#2563EB" : "#059669",
          weight: "bold",
        },
        // Main Headline: Prominent EN Project Name + Secondary (TH) Line Below
        {
          type: "box",
          layout: "vertical",
          spacing: "xs",
          contents: [
            {
              type: "text",
              text: mainHeadline,
              weight: "bold",
              size: "lg",
              wrap: true,
              maxLines: 2,
              color: (prop.project_name || prop.project_name_en) ? "#1E40AF" : "#0F172A",
            },
            ...(displaySubHeadline
              ? [
                  {
                    type: "text" as const,
                    text: displaySubHeadline,
                    size: "xs" as const,
                    color: "#64748B",
                    wrap: true,
                    maxLines: 1,
                  },
                ]
              : []),
          ],
        },
        // Price Highlight (Red & Large)
        {
          type: "text",
          text: priceText,
          weight: "bold",
          size: "xl",
          color: "#DC2626",
          wrap: true,
        },
        // Location Pin
        ...(locationText
          ? [
              {
                type: "box" as const,
                layout: "horizontal" as const,
                spacing: "xs" as const,
                contents: [
                  {
                    type: "text" as const,
                    text: "📍",
                    size: "xs" as const,
                    flex: 0,
                  },
                  {
                    type: "text" as const,
                    text: locationText,
                    size: "xs" as const,
                    color: "#64748B",
                    wrap: true,
                    flex: 1,
                  },
                ],
              },
            ]
          : []),
        // Specs Row (Bed, Bath, Sqm)
        {
          type: "box",
          layout: "horizontal",
          spacing: "sm",
          margin: "sm",
          contents: [
            {
              type: "text",
              text: `🛏️ ${prop.bedrooms || "-"} ${bedLabel}`,
              size: "xs",
              color: "#475569",
              flex: 1,
            },
            {
              type: "text",
              text: `🚿 ${prop.bathrooms || "-"} ${bathLabel}`,
              size: "xs",
              color: "#475569",
              flex: 1,
              align: "center",
            },
            {
              type: "text",
              text: `📐 ${prop.size_sqm || prop.land_size_sqwah || "-"} ${sizeUnit}`,
              size: "xs",
              color: "#475569",
              flex: 1,
              align: "end",
            },
          ],
        },
      ],
    },
    footer: {
      type: "box",
      layout: "horizontal",
      spacing: "md",
      paddingAll: "lg",
      paddingTop: "none",
      contents: [
        // View Details Button (Dark Navy)
        {
          type: "box",
          layout: "vertical",
          backgroundColor: "#1E3A5F",
          cornerRadius: "xl",
          height: "40px",
          justifyContent: "center",
          flex: 1,
          action: {
            type: "uri",
            label: viewDetailsLabel,
            uri: propertyUrl,
          },
          contents: [
            {
              type: "text",
              text: viewDetailsLabel,
              color: "#FFFFFF",
              size: "xs",
              weight: "bold",
              align: "center",
            },
          ],
        },
        // Contact Button (Light Gray)
        {
          type: "box",
          layout: "vertical",
          backgroundColor: "#F1F5F9",
          cornerRadius: "xl",
          height: "40px",
          justifyContent: "center",
          flex: 1,
          action: {
            type: "uri",
            label: contactLabel,
            uri: contactUri,
          },
          contents: [
            {
              type: "text",
              text: contactLabel,
              color: "#334155",
              size: "xs",
              weight: "bold",
              align: "center",
            },
          ],
        },
      ],
    },
  };

  return {
    type: "flex",
    altText: `🏠 [${isRent ? (lang === "th" ? "ให้เช่า" : "For Rent") : (lang === "th" ? "ขาย" : "For Sale")}] ${mainHeadline} (${priceText})`,
    contents: bubble,
  };
}

/**
 * 🤝 Handover Confirmation Card (Beautiful Flex Message)
 */
export function buildHandoverConfirmFlex(lang: BotLang = "th"): FlexMessage {
  const titles: Record<BotLang, string> = {
    th: "รับเรื่องเรียบร้อยแล้วครับ 🙏",
    en: "Request Received! 🙏",
    cn: "已收到您的请求！🙏",
    ru: "Запрос получен! 🙏",
  };

  const subtitles: Record<BotLang, string> = {
    th: "แอดมินได้รับข้อมูลแล้ว และจะติดต่อกลับโดยเร็วที่สุดครับ",
    en: "Our agent has been notified and will contact you shortly.",
    cn: "我们的客服已收到通知，将尽快与您联系。",
    ru: "Наш агент уведомлен и свяжется с вами в ближайшее время.",
  };

  const badgeTexts: Record<BotLang, string> = {
    th: "🟢 เจ้าหน้าที่จะติดต่อกลับโดยเร็ว",
    en: "🟢 Staff Will Contact You",
    cn: "🟢 客服即将回复",
    ru: "🟢 Агент ответит вам",
  };

  const bubble: FlexBubble = {
    type: "bubble",
    size: "mega",
    body: {
      type: "box",
      layout: "vertical",
      paddingAll: "lg",
      contents: [
        {
          type: "box",
          layout: "horizontal",
          contents: [
            {
              type: "text",
              text: badgeTexts[lang] || badgeTexts["th"],
              size: "xs",
              color: "#10B981",
              weight: "bold",
            },
          ],
        },
        {
          type: "text",
          text: titles[lang] || titles["th"],
          weight: "bold",
          size: "lg",
          color: "#1E3A5F",
          margin: "md",
        },
        {
          type: "text",
          text: subtitles[lang] || subtitles["th"],
          size: "sm",
          color: "#475569",
          wrap: true,
          margin: "sm",
        },
      ],
    },
    footer: {
      type: "box",
      layout: "vertical",
      paddingAll: "md",
      contents: [
        {
          type: "button",
          style: "secondary",
          height: "sm",
          action: {
            type: "uri",
            label: ({
              th: "🌐 เข้าชมเว็บไซต์",
              en: "🌐 Visit Website",
              cn: "🌐 访问网站",
              ru: "🌐 Посетить сайт",
            } as Record<BotLang, string>)[lang] || "🌐 เข้าชมเว็บไซต์",
            uri: siteConfig.url,
          },
          color: "#F1F5F9",
        },
      ],
    },
  };

  return {
    type: "flex",
    altText: titles[lang] || titles["th"],
    contents: bubble,
  };
}
