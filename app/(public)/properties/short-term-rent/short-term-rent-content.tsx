import type { Metadata } from "next";
import { PropertySearchPage } from "@/components/public/PropertySearchPage";
import { ExploreMapBanner } from "@/components/public/search/ExploreMapBanner";
import { AppBreadcrumbs } from "@/components/common/AppBreadcrumbs";
import { siteConfig } from "@/lib/site-config";
import { getServerTranslations, normalizeLocale, getLangPrefix } from "@/lib/i18n";
import { getPublicProperties } from "@/lib/services/properties";
import { slimPropertyForCard } from "@/lib/utils/slim-property-card";
import { getLocaleValue } from "@/lib/utils/locale-utils";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { FaqAccordion, type FaqItem } from "@/components/public/FaqAccordion";
import { ScrollToProperties } from "@/components/public/ScrollToProperties";
import { ShortTermRentHeroContent } from "@/components/public/ShortTermRentHeroContent";
import { ShortTermRentFeatureCards } from "@/components/public/ShortTermRentFeatureCards";
import { FeaturedStoryCarousel } from "@/components/public/FeaturedStoryCarousel";

const SEO_TITLES: Record<string, string> = {
  th: `คอนโดและบ้านเช่าระยะสั้น 1, 3, 6 เดือน ใกล้ BTS/MRT กรุงเทพฯ | ${siteConfig.name}`,
  en: `Short-Term Condo & House Rentals in Bangkok (1, 3, 6 Months) Near BTS/MRT | ${siteConfig.name}`,
  cn: `曼谷短租公寓与别墅 (1、3、6个月起租) 邻近BTS/MRT | ${siteConfig.name}`,
  ru: `Краткосрочная аренда кондо и домов в Бангкоке (1, 3, 6 мес.) у BTS/MRT | ${siteConfig.name}`,
};

const SEO_DESCRIPTIONS: Record<string, string> = {
  th: "รวมคอนโดเช่าระยะสั้นและบ้านเช่าระยะสั้น สัญญาขั้นต่ำ 1 เดือน 3 เดือน และ 6 เดือน ทำเลสุขุมวิท ทองหล่อ อโศก เอกมัย พระราม 9 ใกล้รถไฟฟ้า BTS/MRT เฟอร์นิเจอร์ครบ พร้อมเข้าอยู่ทันที รองรับชาวต่างชาติและเอกสาร TM.30",
  en: "Find verified short-term condo and house rentals in Bangkok with flexible 1, 3, and 6-month leases near BTS/MRT in Sukhumvit, Thonglor, Asoke, Ekkamai, and Rama 9. Fully furnished, move-in ready, and TM.30 expat friendly.",
  cn: "精选曼谷1个月、3个月、6个月短租公寓与别墅，邻近BTS/MRT轻轨地铁站，覆盖素坤逸、通罗、阿索克、伊卡迈及拉玛九等热门核心商圈，精装全配拎包入住，协助办理TM.30。",
  ru: "Проверенные кондо и дома в краткосрочную аренду в Бангкоке на 1, 3 и 6 месяцев рядом с BTS/MRT в районах Сукхумвит, Тонглор, Асок, Эккамай и Рама 9. Полная меблировка и оформление TM.30.",
};

const FAQ_ITEMS: FaqItem[] = [
  {
    q: {
      th: "เช่าคอนโดระยะสั้น 1 เดือน 3 เดือน หรือ 6 เดือน ใช้เงินประกันและค่าเช่าล่วงหน้าเท่าไหร่?",
      en: "How much security deposit and advance rent is required for 1, 3, or 6-month rentals?",
      cn: "曼谷短租1个月、3个月或6个月通常需要多少押金和预付租金？",
      ru: "Какой депозит и предоплата требуются при аренде на 1, 3 или 6 месяцев?",
    },
    a: {
      th: "โดยทั่วไปสัญญาระยะสั้น 1–3 เดือน มักวางเงินประกันความเสียหาย 1 เดือน + ค่าเช่าล่วงหน้า 1 เดือน (รวมจ่าย 2 เดือนวันเข้าอยู่) ส่วนสัญญา 6 เดือนส่วนใหญ่วางเงินประกัน 2 เดือน + ค่าเช่าล่วงหน้า 1 เดือน ทั้งนี้ขึ้นอยู่กับเงื่อนไขของเจ้าของห้องแต่ละยูนิตและจะคืนเงินประกันเต็มจำนวนเมื่อหมดสัญญาและไม่มีความเสียหายครับ",
      en: "For 1 to 3-month leases, owners typically require a 1-month security deposit plus 1-month advance rent. For 6-month leases, the standard is a 2-month deposit plus 1-month advance rent. Security deposits are refunded upon move-out subject to room inspection.",
      cn: "通常1至3个月短租需支付“押一付一”（1个月押金+1个月预付租金）；6个月租期一般为“押二付一”。退房时房屋及家具完好无损即可全额退还押金。",
      ru: "При аренде на 1–3 месяца обычно требуется депозит за 1 месяц + оплата первого месяца. При контракте на 6 месяцев — депозит за 2 месяца + первый месяц. Депозит возвращается при выезде при отсутствии повреждений.",
    },
  },
  {
    q: {
      th: "ราคาค่าเช่าระยะสั้นต่างจากสัญญารายปี (1 ปี) ไหม และรวมค่าน้ำ-ค่าไฟหรือยัง?",
      en: "Are short-term rental rates different from 1-year contracts, and are utilities included?",
      cn: "短租租金和一年长租有什么区别？租金是否包含水电费和网络？",
      ru: "Отличается ли цена краткосрочной аренды от годовой и включены ли коммунальные услуги?",
    },
    a: {
      th: "เรทค่าเช่าระยะสั้น (1–6 เดือน) มักสูงกว่าเรทสัญญา 1 ปีประมาณ 10%–25% เพื่อชดเชยความยืดหยุ่นของสัญญา ส่วนค่าน้ำและค่าไฟฟ้าส่วนใหญ่คิดตามมิเตอร์จริงของการไฟฟ้า (MEA) และนิติบุคคลคอนโด รวมถึงค่า Wi-Fi ที่บางยูนิตมีติดตั้งพร้อมใช้งานไว้แล้วครับ",
      en: "Short-term rates (1–6 months) are generally 10%–25% higher than standard 1-year rates due to lease flexibility. Electricity is usually billed at official MEA government rates, water at juristic building rates, and many units already include high-speed Wi-Fi.",
      cn: "1–6个月短租价格通常比1年长租高约10%–25%。水电费一般按曼谷电力局（MEA）和物业标准实报实销，部分房源已包含高速Wi-Fi网络。",
      ru: "Ставка на 1–6 месяцев обычно на 10%–25% выше годовой. Электричество оплачивается по гос. тарифу MEA, вода — по тарифу управляющей компании, а во многих квартирах уже подключён Wi-Fi.",
    },
  },
  {
    q: {
      th: "ชาวต่างชาติเช่าระยะสั้นในกรุงเทพฯ สามารถแจ้งที่พัก TM.30 ได้หรือไม่?",
      en: "Can foreigners and expats get TM.30 immigration registration for short-term rentals?",
      cn: "外籍租客在曼谷短租公寓可以办理移民局 TM.30 居住登记吗？",
      ru: "Могут ли иностранцы получить регистрацию TM.30 при краткосрочной аренде?",
    },
    a: {
      th: "ได้ครับ คอนโดและบ้านเช่าระยะสั้นที่คัดสรรบน VCC Asset เป็นสัญญาเช่าที่ถูกต้องตามกฎหมายตั้งแต่ 30 วันขึ้นไป ทีมงานของเราช่วยประสานงานกับเจ้าของห้องเพื่อดำเนินการแจ้งที่พัก TM.30 กับสำนักงานตรวจคนเข้าเมืองให้ครบถ้วนครับ",
      en: "Yes. All short-term rentals listed on VCC Asset are legal residential leases of 30 days or longer. Our team coordinates directly with the landlord to ensure your TM.30 immigration notification is filed smoothly.",
      cn: "可以。VCC Asset 精选的所有30天及以上短租房源均签署正规合法租约，我们的顾问团队会全程协助房东为您完成泰国移民局 TM.30 报备。",
      ru: "Да. Все объекты на VCC Asset сдаются по официальному договору аренды от 30 дней и более. Наша команда помогает собственнику оформить уведомление TM.30 для иммиграционной службы.",
    },
  },
  {
    q: {
      th: "ห้องเช่าระยะสั้นมีเฟอร์นิเจอร์และเครื่องใช้ไฟฟ้าครบพร้อมเข้าอยู่เลยไหม?",
      en: "Are short-term rental condos fully furnished and ready to move in?",
      cn: "短租公寓是否配备全套家具家电、可以拎包入住？",
      ru: "Квартиры в краткосрочную аренду полностью меблированы и готовы к заселению?",
    },
    a: {
      th: "คอนโดและบ้านเช่าระยะสั้นเกือบทั้งหมดมาพร้อมเฟอร์นิเจอร์และเครื่องใช้ไฟฟ้าครบชุด เช่น เตียงนอน โซฟา แอร์ สมาร์ททีวี ตู้เย็น ไมโครเวฟ และเครื่องซักผ้า คุณสามารถเลือกตัวกรอง 'เฟอร์นิเจอร์ครบ' เพื่อดูเฉพาะห้องที่พร้อมหิ้วกระเป๋าเข้าอยู่ทันทีได้เลยครับ",
      en: "Almost all short-term condos come fully furnished with a bed, sofa, air conditioning, TV, refrigerator, microwave, and washing machine. You can also toggle the 'Fully Furnished' quick filter to see move-in ready units immediately.",
      cn: "绝大多数短租房源均配备床、沙发、空调、电视、冰箱、微波炉及洗衣机等全套家具家电。您也可以勾选“全套家具”快速筛选，立即查看可拎包入住的房源。",
      ru: "Почти все квартиры полностью укомплектованы мебелью и техникой: кровать, диван, кондиционеры, ТВ, холодильник, микроволновка и стиральная машина. Вы также можете включить фильтр «С мебелью».",
    },
  },
  {
    q: {
      th: "มีคอนโดเช่าระยะสั้นที่อนุญาตให้เลี้ยงสัตว์ (Pet-Friendly) ไหม?",
      en: "Are there pet-friendly condos available for short-term 1–6 month leases?",
      cn: "有没有允许养宠物（Pet-Friendly）的短租公寓？",
      ru: "Есть ли краткосрочная аренда в кондо, где разрешены домашние животные?",
    },
    a: {
      th: "มีครับ คุณสามารถกดไอคอน 'เลี้ยงสัตว์ได้ (Pet-Friendly)' บนแถบตัวกรองด้านบนควบคู่กับสัญญาเช่า 1, 3 หรือ 6 เดือน เพื่อดูเฉพาะโครงการและห้องที่อนุญาตให้น้องหมาหรือน้องแมวเข้าอยู่ได้ทันทีครับ",
      en: "Yes! Simply click the 'Pet-Friendly' quick filter icon in the search bar alongside your preferred 1, 3, or 6-month contract term to see verified pet-friendly short-term units.",
      cn: "有的！您只需在上方筛选栏中同时勾选“允许养宠物”图标与 1 / 3 / 6 个月租期，即可筛选出欢迎携宠入住的短租公寓和别墅。",
      ru: "Да! Нажмите на иконку быстрого фильтра «Можно с питомцами» вместе с нужным сроком контракта (1, 3 или 6 мес.), чтобы увидеть подходящие варианты.",
    },
  },
];

export async function buildShortTermRentMetadata(explicitLocale: string): Promise<Metadata> {
  const internalLocale = normalizeLocale(explicitLocale);
  const { language } = await getServerTranslations(internalLocale);
  const langPrefix = getLangPrefix(language);
  const canonicalUrl = `${siteConfig.url}${langPrefix}/properties/short-term-rent`;
  const title = SEO_TITLES[language] || SEO_TITLES.th;
  const description = SEO_DESCRIPTIONS[language] || SEO_DESCRIPTIONS.th;

  return {
    title: { absolute: title },
    description,
    keywords: [
      "เช่าคอนโดระยะสั้น",
      "คอนโดเช่าระยะสั้น กรุงเทพ",
      "คอนโดเช่า 1 เดือน",
      "คอนโดเช่า 3 เดือน",
      "คอนโดเช่า 6 เดือน",
      "บ้านเช่าระยะสั้น",
      "เช่าคอนโดรายเดือน ใกล้ BTS",
      "เช่าคอนโดระยะสั้น สุขุมวิท ทองหล่อ อโศก พระราม 9",
      "short term condo rental bangkok",
      "1 month condo rental bangkok",
      "3 month condo rental bangkok",
      "6 month lease condo bangkok",
      "furnished short stay bangkok",
      "expat short term rental bangkok",
      "曼谷短租公寓",
      "曼谷3个月短租",
      "曼谷月租公寓",
      "краткосрочная аренда кондо бангкок",
      "аренда квартиры бангкок 3 месяца",
    ],
    alternates: {
      canonical: canonicalUrl,
      languages: {
        th: `${siteConfig.url}/properties/short-term-rent`,
        en: `${siteConfig.url}/en/properties/short-term-rent`,
        "zh-Hans": `${siteConfig.url}/zh/properties/short-term-rent`,
        ru: `${siteConfig.url}/ru/properties/short-term-rent`,
        "x-default": `${siteConfig.url}/properties/short-term-rent`,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: siteConfig.name,
      type: "website",
      images: [
        {
          url: `${siteConfig.url}/og-image.jpg`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      locale:
        language === "en"
          ? "en_US"
          : language === "ru"
            ? "ru_RU"
            : language === "cn"
              ? "zh_CN"
              : "th_TH",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export async function ShortTermRentPageContent({ locale }: { locale: string }) {
  const internalLocale = normalizeLocale(locale);
  const { language } = await getServerTranslations(internalLocale);
  const langPrefix = getLangPrefix(language);
  const canonicalUrl = `${siteConfig.url}${langPrefix}/properties/short-term-rent`;

  const initialData = await getPublicProperties({
    listingType: "RENT",
    maxContract: 6,
    limit: 50,
    includeFacets: true,
  }).catch(() => ({ properties: [], facets: null }));

  // Compute exact count & popular areas from the filtered short-term properties
  // (facets RPC returns all-rental counts without maxContract filtering)
  const totalCount = initialData.properties.length;

  const areaCounts: Record<
    string,
    { count: number; name_en: string | null; name_cn: string | null; name_ru: string | null }
  > = {};
  initialData.properties.forEach((p: any) => {
    if (!p.popular_area) return;
    if (!areaCounts[p.popular_area]) {
      areaCounts[p.popular_area] = {
        count: 0,
        name_en: p.popular_area_en || p.popular_area,
        name_cn: p.popular_area_cn || p.popular_area,
        name_ru: p.popular_area_ru || p.popular_area,
      };
    }
    areaCounts[p.popular_area].count++;
  });

  const popularAreas = Object.entries(areaCounts)
    .map(([name, info]) => ({
      name,
      count: info.count,
      name_en: info.name_en,
      name_cn: info.name_cn,
      name_ru: info.name_ru,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const slimInitial = (initialData.properties || []).slice(0, 12).map(slimPropertyForCard);
  const featuredProperties = slimInitial.slice(0, 6);

  const pageTitle = SEO_TITLES[language] || SEO_TITLES.th;
  const pageDescription = SEO_DESCRIPTIONS[language] || SEO_DESCRIPTIONS.th;

  const collectionPageJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: pageTitle,
    description: pageDescription,
    url: canonicalUrl,
    inLanguage:
      language === "en" ? "en" : language === "cn" ? "zh-Hans" : language === "ru" ? "ru" : "th",
    isPartOf: {
      "@type": "WebSite",
      name: siteConfig.name,
      url: siteConfig.url,
    },
  };

  const itemListJsonLd =
    slimInitial.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: pageTitle,
          numberOfItems: totalCount,
          itemListElement: slimInitial.slice(0, 10).map((p: any, idx: number) => {
            const title =
              getLocaleValue(p, "title", language) ||
              getLocaleValue(p, "title", "th") ||
              p.code ||
              "Short-Term Rental";
            const rawImg =
              (Array.isArray(p.images) && typeof p.images[0] === "string" ? p.images[0] : null) ||
              p.cover_image ||
              p.image_url;
            const img = rawImg ? getPublicImageUrl(rawImg) : undefined;
            return {
              "@type": "ListItem",
              position: idx + 1,
              name: title,
              url: `${siteConfig.url}${langPrefix}/properties/${p.slug || p.id}`,
              ...(img ? { image: img } : {}),
            };
          }),
        }
      : null;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((item) => {
      const q =
        typeof item.q === "string"
          ? item.q
          : item.q[language as keyof typeof item.q] || item.q.th || "";
      const a =
        typeof item.a === "string"
          ? item.a
          : item.a[language as keyof typeof item.a] || item.a.th || "";
      return {
        "@type": "Question",
        name: q,
        acceptedAnswer: {
          "@type": "Answer",
          text: a,
        },
      };
    }),
  };

  return (
    <div className="min-h-screen bg-slate-50/70">
      {/* Structured Data (SEO: CollectionPage + ItemList + FAQPage) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionPageJsonLd) }}
      />
      {itemListJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      {/* Light Pastel Hero Banner (matches /properties/office-for-rent) */}
      <section className="relative overflow-hidden w-full border-b border-teal-200/70 bg-linear-to-r from-teal-300/30 via-emerald-900/5 to-transparent pt-26 pb-16 md:pt-30">
        <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-teal-400/20 blur-3xl pointer-events-none" />
        <div className="absolute top-1/2 -left-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        <div className="max-w-screen-2xl mx-auto px-5 md:px-6 lg:px-8 relative z-10">
          <AppBreadcrumbs className="mb-6" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7">
              <ShortTermRentHeroContent
                totalCount={totalCount}
                popularAreas={popularAreas}
                initialLanguage={language}
              />
            </div>

            {featuredProperties.length > 0 && (
              <div className="lg:col-span-5">
                <FeaturedStoryCarousel
                  properties={featuredProperties as any}
                  language={language}
                  theme="emerald"
                />
              </div>
            )}
          </div>

          <ScrollToProperties targetId="short-term-list" theme="light" />
        </div>
      </section>

      {/* Feature Highlights Grid */}
      <ShortTermRentFeatureCards initialLanguage={language} />

      {/* Contextual Map Banner (Pre-filtered to Short-Term Rentals 1-6 months) */}
      <div className="pt-6">
        <ExploreMapBanner
          language={language}
          href={`${langPrefix}/map?listing_type=RENT&max_contract=6`}
          size="lg"
          className="mb-4 sm:mb-6"
        />
      </div>

      {/* Main Interactive Search & Listings */}
      <div id="short-term-list" className="scroll-mt-20">
        <PropertySearchPage
          initialProperties={slimInitial as any}
          initialFacets={initialData.facets}
          basePath={`${langPrefix}/properties/short-term-rent`}
          defaultFilters={{
            listingType: "RENT",
            maxContract: "6",
          }}
        />
      </div>

      {/* SEO FAQ Accordion (4 Languages) */}
      <FaqAccordion
        title={{
          th: "คำถามที่พบบ่อยเกี่ยวกับการเช่าคอนโดและบ้านระยะสั้น (1–6 เดือน)",
          en: "Frequently Asked Questions About Short-Term Rentals in Bangkok",
          cn: "曼谷短租公寓与别墅常见问题解答 (1–6个月)",
          ru: "Часто задаваемые вопросы о краткосрочной аренде в Бангкоке",
        }}
        items={FAQ_ITEMS}
        theme="light"
      />
    </div>
  );
}
