export interface BlogTocItem {
  id: string;
  text: string;
  number: string;
}

export interface BlogEditorialSection {
  id: string;
  number: string;
  title: string;
  bodyHtml: string;
}

export interface BlogFaqItem {
  question: string;
  answer: string;
}

export interface BlogPropertySnapshot {
  count: number;
  startingPriceLabel: string | null;
  startingPriceType: "rent" | "sale" | null;
  matchedArea?: string;
}

function stripHtmlTags(input: string): string {
  return input
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function stripLeadingHeadingNumber(text: string): string {
  return text.replace(/^\s*(?:0?\d{1,2})\s*[.):\-–]\s+/, "").trim();
}

/**
 * Extracts TL;DR bullet points from introHtml (either inside .blog-tldr or a leading <ul>)
 * so they render as numbered cards (1, 2, 3, 4) inside the Key Summary box.
 */
export function extractTldrItemsFromIntro(introHtml: string): {
  tldrItems: string[];
  remainingIntroHtml: string;
} {
  if (!introHtml) return { tldrItems: [], remainingIntroHtml: "" };

  // Match .blog-tldr container OR a leading <ul> at the start of introHtml
  const tldrBlockRegex =
    /^\s*(?:<(?:div|blockquote)[^>]*class=["'][^"']*blog-tldr[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|blockquote)>|(<ul[^>]*>[\s\S]*?<\/ul>))/i;

  const match = introHtml.match(tldrBlockRegex);
  if (!match) {
    return { tldrItems: [], remainingIntroHtml: introHtml };
  }

  const innerContent = match[1] || match[2] || "";
  const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  const items: string[] = [];
  let liMatch: RegExpExecArray | null;

  while ((liMatch = liRegex.exec(innerContent)) !== null) {
    const cleanLi = liMatch[1].trim();
    if (cleanLi) items.push(cleanLi);
  }

  if (items.length < 2 || items.length > 6) {
    return { tldrItems: [], remainingIntroHtml: introHtml };
  }

  const remainingIntroHtml = introHtml.slice(match[0].length).trim();
  return { tldrItems: items, remainingIntroHtml };
}

/**
 * Deterministically injects stable IDs onto <h2> tags and extracts a TOC list.
 * Runs identically on server and client with zero DOM dependency.
 */
export function extractHeadingsAndEnhanceHtml(rawHtml: string): {
  enhancedHtml: string;
  toc: BlogTocItem[];
} {
  if (!rawHtml) {
    return { enhancedHtml: "", toc: [] };
  }

  const toc: BlogTocItem[] = [];
  let index = 0;

  const enhancedHtml = rawHtml.replace(
    /<h2([^>]*)>([\s\S]*?)<\/h2>/gi,
    (match, attrs: string, innerHtml: string) => {
      const plainText = stripLeadingHeadingNumber(stripHtmlTags(innerHtml));
      if (!plainText) return match;

      index += 1;
      const number = String(index).padStart(2, "0");

      const existingIdMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
      const id = existingIdMatch?.[1] || `section-${index}`;

      toc.push({ id, text: plainText, number });

      if (existingIdMatch) {
        return `<h2${attrs}>${innerHtml}</h2>`;
      }
      return `<h2 id="${id}"${attrs}>${innerHtml}</h2>`;
    },
  );

  return { enhancedHtml, toc };
}

/**
 * Splits enhanced HTML into an optional intro block and modular numbered <h2> sections
 * so each major topic renders in its own clean editorial card (01, 02, 03...).
 */
export function splitHtmlIntoEditorialSections(html: string): {
  introHtml: string;
  sections: BlogEditorialSection[];
} {
  if (!html) {
    return { introHtml: "", sections: [] };
  }

  const h2Regex = /<h2([^>]*)>([\s\S]*?)<\/h2>/gi;
  const matches: Array<{
    index: number;
    endIndex: number;
    attrs: string;
    innerHtml: string;
  }> = [];

  let match: RegExpExecArray | null;
  while ((match = h2Regex.exec(html)) !== null) {
    matches.push({
      index: match.index,
      endIndex: match.index + match[0].length,
      attrs: match[1] || "",
      innerHtml: match[2] || "",
    });
  }

  if (matches.length === 0) {
    return { introHtml: html, sections: [] };
  }

  const introHtml = html.slice(0, matches[0].index).trim();
  const sections: BlogEditorialSection[] = [];

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const next = matches[i + 1];
    const plainTitle = stripLeadingHeadingNumber(stripHtmlTags(current.innerHtml));
    if (!plainTitle) continue;

    const existingIdMatch = current.attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    const id = existingIdMatch?.[1] || `section-${sections.length + 1}`;
    const number = String(sections.length + 1).padStart(2, "0");
    const bodyHtml = html
      .slice(current.endIndex, next ? next.index : html.length)
      .trim();

    sections.push({
      id,
      number,
      title: plainTitle,
      bodyHtml,
    });
  }

  return { introHtml, sections };
}

/**
 * Splits enhanced HTML right before the middle <h2> so a mid-article
 * contextual property/agent banner can be inserted cleanly.
 */
export function splitHtmlAtMidHeading(
  html: string,
  tocCount: number,
): { firstHalf: string; secondHalf: string | null } {
  if (!html || tocCount < 3) {
    return { firstHalf: html, secondHalf: null };
  }

  const targetHeadingIndex = Math.max(2, Math.ceil(tocCount / 2));
  const h2Regex = /<h2\b[^>]*>/gi;
  let count = 0;
  let splitPos = -1;
  let match: RegExpExecArray | null;

  while ((match = h2Regex.exec(html)) !== null) {
    count += 1;
    if (count === targetHeadingIndex + 1) {
      splitPos = match.index;
      break;
    }
  }

  if (splitPos <= 0) {
    return { firstHalf: html, secondHalf: null };
  }

  return {
    firstHalf: html.slice(0, splitPos),
    secondHalf: html.slice(splitPos),
  };
}

/**
 * Estimates reading time in minutes for Thai, Chinese, English, and Russian text.
 */
export function estimateReadingTimeMinutes(html: string): number {
  const plainText = stripHtmlTags(html || "");
  if (!plainText) return 1;

  // Count Thai/CJK characters vs space-separated words
  const thaiAndCjkChars = (
    plainText.match(/[\u0E00-\u0E7F\u4E00-\u9FFF]/g) || []
  ).length;
  const nonCjkText = plainText.replace(/[\u0E00-\u0E7F\u4E00-\u9FFF]/g, " ");
  const words = nonCjkText.split(/\s+/).filter(Boolean).length;

  // Thai/CJK reading speed ~450 chars/min; Latin/Cyrillic ~200 words/min
  const minutes = thaiAndCjkChars / 450 + words / 200;
  return Math.max(1, Math.round(minutes));
}

function formatCompactThb(amount: number, language: string): string {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? millions.toString()
      : millions.toFixed(1).replace(/\.0$/, "");
    if (language === "th") return `฿${formatted} ล้าน`;
    if (language === "cn") return `฿${formatted}M`;
    return `฿${formatted}M`;
  }
  return `฿${Math.round(amount).toLocaleString("en-US")}`;
}

/**
 * Extracts effective sale & rent prices across all localized / legacy property price fields.
 */
export function resolvePropertyPrices(
  prop: any,
  language: string = "th",
): { salePrice: number; rentPrice: number } {
  if (!prop || typeof prop !== "object") return { salePrice: 0, rentPrice: 0 };

  const langSaleKey =
    language === "en"
      ? "price_en"
      : language === "cn"
      ? "price_cn"
      : language === "ru"
      ? "price_ru"
      : null;
  const langRentKey =
    language === "en"
      ? "rental_price_en"
      : language === "cn"
      ? "rental_price_cn"
      : language === "ru"
      ? "rental_price_ru"
      : null;

  const rawSale = Number(
    (langSaleKey ? prop[langSaleKey] : 0) ||
      prop.price ||
      prop.original_price ||
      prop.price_sale ||
      prop.sale_price ||
      0,
  );
  const rawRent = Number(
    (langRentKey ? prop[langRentKey] : 0) ||
      prop.rental_price ||
      prop.original_rental_price ||
      prop.price_rent ||
      prop.rent_price ||
      0,
  );

  const listingType = String(prop.listing_type || "").toUpperCase();
  const salePrice =
    listingType === "RENT"
      ? 0
      : Number.isFinite(rawSale) && rawSale > 0
      ? rawSale
      : 0;
  const rentPrice =
    listingType === "SALE"
      ? 0
      : Number.isFinite(rawRent) && rawRent > 0
      ? rawRent
      : 0;

  return { salePrice, rentPrice };
}

/**
 * Computes live inventory highlights from matched properties for the Hero glass cards.
 */
export function computePropertySnapshot(
  properties: any[],
  language: string,
  matchedArea?: string,
): BlogPropertySnapshot {
  if (!Array.isArray(properties) || properties.length === 0) {
    return {
      count: 0,
      startingPriceLabel: null,
      startingPriceType: null,
      matchedArea,
    };
  }

  let minRent = Infinity;
  let minSale = Infinity;

  for (const prop of properties) {
    const { salePrice, rentPrice } = resolvePropertyPrices(prop, language);
    if (rentPrice > 0 && rentPrice < minRent) {
      minRent = rentPrice;
    }
    if (salePrice > 0 && salePrice < minSale) {
      minSale = salePrice;
    }
  }

  const perMonthSuffix =
    language === "th"
      ? "/ด."
      : language === "cn"
      ? "/月"
      : language === "ru"
      ? "/мес"
      : "/mo";

  if (minRent < Infinity) {
    return {
      count: properties.length,
      startingPriceLabel: `${formatCompactThb(minRent, language)}${perMonthSuffix}`,
      startingPriceType: "rent",
      matchedArea,
    };
  }

  if (minSale < Infinity) {
    return {
      count: properties.length,
      startingPriceLabel: formatCompactThb(minSale, language),
      startingPriceType: "sale",
      matchedArea,
    };
  }

  return {
    count: properties.length,
    startingPriceLabel: null,
    startingPriceType: null,
    matchedArea,
  };
}

/**
 * Determines whether the interactive Mortgage & Rental Yield calculator
 * is contextually relevant to this blog post.
 */
export function shouldShowBlogCalculator(post: {
  title?: string | null;
  category?: string | null;
  tags?: string[] | null;
  excerpt?: string | null;
}): boolean {
  const tokens = [
    post.title || "",
    post.category || "",
    post.excerpt || "",
    ...(Array.isArray(post.tags) ? post.tags : []),
  ]
    .join(" ")
    .toLowerCase();

  return /ซื้อ|ขาย|ลงทุน|สินเชื่อ|กู้|ผ่อน|คอนโด|บ้าน|วิลล่า|yield|mortgage|invest|buy|condo|house|villa|loan|finance|价格|投资|贷款|房|ипотек|инвест|купить|недвижим/i.test(
    tokens,
  );
}

export function extractDefaultSalePrice(properties: any[]): number {
  if (!Array.isArray(properties) || properties.length === 0) return 4_000_000;
  let minSale = Infinity;
  for (const prop of properties) {
    const { salePrice } = resolvePropertyPrices(prop, "th");
    if (salePrice >= 1_000_000 && salePrice < minSale) {
      minSale = salePrice;
    }
  }
  return minSale < Infinity ? minSale : 4_000_000;
}

export function getBlogUiCopy(language: string) {
  switch (language) {
    case "en":
      return {
        readingTime: (min: number) => `${min} min read`,
        updatedAt: "Updated",
        keySummary: "Quick Summary",
        readSummaryBtn: "Read Summary",
        browsePropertiesBtn: "Browse Matching Listings",
        tocTitle: "In This Article",
        tocCount: (n: number) => `${n} sections · Tap to expand`,
        faqEyebrow: "FAQ",
        faqTitle: "Frequently Asked Questions",
        tableScrollHint: "← Swipe horizontally to view full table →",
        liveListingsLabel: "Matching Listings",
        liveListingsUnit: (n: number) => `${n} Units`,
        startingPriceLabel: "Starting From",
        sectionsLabel: "Topics Covered",
        sectionsUnit: (n: number) => `${n} Sections`,
        midCtaBadge: "Live Inventory",
        midCtaTitle: "Looking for a unit that matches this guide?",
        midCtaDesc:
          "Compare verified listings in this area or let our specialist shortlist the best units for your budget.",
        midCtaPrimary: "Ask a Specialist",
        midCtaSecondary: "View All Listings",
        sidebarCtaTitle: "Need a curated shortlist?",
        sidebarCtaDesc:
          "Tell us your target area, budget, and move-in date — we will arrange viewings for you.",
        sidebarCtaPrimary: "Consult an Agent",
        sidebarCtaSecondary: "Explore matching properties",
        mobileViewListings: (n: number) => `Listings (${n})`,
        mobileAskAgent: "Ask Agent",
        editorialNote: "General real estate guide · Not legal advice",
        shareArticle: "Share this article",
      };
    case "cn":
      return {
        readingTime: (min: number) => `阅读约 ${min} 分钟`,
        updatedAt: "更新于",
        keySummary: "文章要点速览",
        readSummaryBtn: "先看摘要",
        browsePropertiesBtn: "查看相关房源",
        tocTitle: "文章目录",
        tocCount: (n: number) => `共 ${n} 个章节 · 点击展开`,
        faqEyebrow: "FAQ",
        faqTitle: "常见问题",
        tableScrollHint: "← 左右滑动查看完整表格 →",
        liveListingsLabel: "匹配精选房源",
        liveListingsUnit: (n: number) => `${n} 套房源`,
        startingPriceLabel: "起价参考",
        sectionsLabel: "涵盖主题",
        sectionsUnit: (n: number) => `${n} 个章节`,
        midCtaBadge: "实时精选房源",
        midCtaTitle: "正在寻找符合本文条件的房源？",
        midCtaDesc: "直接浏览该区域真实在售/在租房源，或让我们的专业顾问按您的预算精准筛选。",
        midCtaPrimary: "免费咨询顾问",
        midCtaSecondary: "查看全部房源",
        sidebarCtaTitle: "需要专属房源清单？",
        sidebarCtaDesc: "告诉我们目标地段、预算和入住时间，我们为您筛选并安排实地看房。",
        sidebarCtaPrimary: "联系专业顾问",
        sidebarCtaSecondary: "浏览相关房源",
        mobileViewListings: (n: number) => `精选房源 (${n})`,
        mobileAskAgent: "咨询顾问",
        editorialNote: "一般房产资讯参考 · 非法律意见",
        shareArticle: "分享文章",
      };
    case "ru":
      return {
        readingTime: (min: number) => `~${min} мин чтения`,
        updatedAt: "Обновлено",
        keySummary: "Краткое содержание",
        readSummaryBtn: "Читать сводку",
        browsePropertiesBtn: "Смотреть объекты",
        tocTitle: "Содержание",
        tocCount: (n: number) => `${n} разделов · Нажмите, чтобы открыть`,
        faqEyebrow: "FAQ",
        faqTitle: "Частые вопросы",
        tableScrollHint: "← Прокрутите таблицу вбок →",
        liveListingsLabel: "Актуальные объекты",
        liveListingsUnit: (n: number) => `${n} объектов`,
        startingPriceLabel: "Цена от",
        sectionsLabel: "Разделов",
        sectionsUnit: (n: number) => `${n} тем`,
        midCtaBadge: "Актуальные предложения",
        midCtaTitle: "Ищете объект по критериям из этой статьи?",
        midCtaDesc:
          "Посмотрите проверенные варианты в этом районе или получите персональную подборку от агента.",
        midCtaPrimary: "Связаться с агентом",
        midCtaSecondary: "Все объекты",
        sidebarCtaTitle: "Нужна подборка объектов?",
        sidebarCtaDesc:
          "Укажите район, бюджет и дату переезда — мы подберем лучшие варианты и организуем просмотр.",
        sidebarCtaPrimary: "Консультация агента",
        sidebarCtaSecondary: "Смотреть подходящие объекты",
        mobileViewListings: (n: number) => `Объекты (${n})`,
        mobileAskAgent: "Агент",
        editorialNote: "Общая информация · Не является юридической консультацией",
        shareArticle: "Поделиться статьей",
      };
    default:
      return {
        readingTime: (min: number) => `อ่านประมาณ ${min} นาที`,
        updatedAt: "อัปเดต",
        keySummary: "สรุปให้ก่อนอ่าน",
        readSummaryBtn: "อ่านสรุปก่อน",
        browsePropertiesBtn: "ดูทรัพย์ที่เกี่ยวข้อง",
        tocTitle: "ในบทความนี้",
        tocCount: (n: number) => `${n} หัวข้อ · แตะเพื่อดูทั้งหมด`,
        faqEyebrow: "FAQ",
        faqTitle: "คำถามที่พบบ่อย",
        tableScrollHint: "← เลื่อนซ้าย-ขวาเพื่อดูทั้งตาราง →",
        liveListingsLabel: "ประกาศจริงที่เกี่ยวข้อง",
        liveListingsUnit: (n: number) => `${n} ยูนิต`,
        startingPriceLabel: "ราคาเริ่มต้นจริง",
        sectionsLabel: "เนื้อหาครอบคลุม",
        sectionsUnit: (n: number) => `${n} หัวข้อ`,
        midCtaBadge: "ประกาศจริงจากระบบ",
        midCtaTitle: "กำลังมองหาทรัพย์ที่ตรงกับบทความนี้อยู่ใช่ไหม?",
        midCtaDesc:
          "เปรียบเทียบประกาศจริงในทำเลนี้ หรือบอกงบและทำเลที่ต้องการ ให้ทีมผู้เชี่ยวชาญคัดห้องและนัดชมให้ฟรี",
        midCtaPrimary: "ให้ทีมงานช่วยหา",
        midCtaSecondary: "ดูประกาศทั้งหมด",
        sidebarCtaTitle: "พร้อมเริ่มหาแล้วใช่ไหม?",
        sidebarCtaDesc:
          "บอกทำเล งบประมาณ และวันเข้าอยู่ ทีมผู้เชี่ยวชาญคัดทรัพย์ที่ตรงโจทย์พร้อมนัดชมให้ทันที",
        sidebarCtaPrimary: "ปรึกษาเอเจนต์ฟรี",
        sidebarCtaSecondary: "ดูทรัพย์ที่เกี่ยวข้องทั้งหมด",
        mobileViewListings: (n: number) => `ดูทรัพย์แนะนำ (${n})`,
        mobileAskAgent: "ปรึกษาเอเจนต์",
        editorialNote: "ข้อมูลทั่วไปเพื่อประกอบการตัดสินใจ ไม่ใช่คำแนะนำทางกฎหมาย",
        shareArticle: "แชร์บทความนี้",
      };
  }
}
