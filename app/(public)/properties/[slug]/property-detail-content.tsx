import { notFound, permanentRedirect } from "next/navigation";
import dynamic from "next/dynamic";
import { Suspense } from "react";
import { Metadata } from "next";

export const revalidate = 31536000; // 1 year long-term cache (ISR with on-demand purge)

// Logic & Helpers
import { getPublicPropertyDetail } from "./property-metadata-helper";
import { generatePropertyMetadataAsync } from "./property-metadata-helper";
import { generatePropertySEO } from "@/lib/seo-utils";
import { getPublicAvatarUrl } from "@/features/properties/image-utils";
import { getSafeNearbyPlaces } from "@/lib/property-hardened-utils";
import { getServerTranslations, normalizeLocale, getLangPrefix } from "@/lib/i18n";
import { siteConfig } from "@/lib/site-config";
import { getLocaleValue } from "@/lib/utils/locale-utils";
import { isCbdProperty } from "@/lib/property-utils";
import { getStatusFromDb } from "@/features/properties/labels";
import Link from "next/link";

// Static Components
import { PropertyHeader } from "@/components/public/property-detail/PropertyHeader";
import { PropertyBadgesSection } from "@/components/public/property-detail/PropertyBadgesSection";
import { PropertyDescription } from "@/components/public/property-detail/PropertyDescription";
import { PropertyAmenities } from "@/components/public/property-detail/PropertyAmenities";
import { PropertyMapSection } from "@/components/public/property-detail/PropertyMapSection";
import { PropertyFloorPlan } from "@/components/public/property-detail/PropertyFloorPlan";
import { PropertyGallery } from "@/components/public/PropertyGallery";
import { PropertySpecs } from "@/components/public/PropertySpecs";
import { AgentSidebar } from "@/components/public/AgentSidebar";
import { PropertySuitability } from "@/components/public/PropertySuitability";
import { NearbyPlaces } from "@/components/public/NearbyPlaces";
import { MobilePropertyActions } from "@/components/public/MobilePropertyActions";
import { ExploreMapBanner } from "@/components/public/search/ExploreMapBanner";
import { AreaProjectsCarousel } from "@/components/public/AreaProjectsCarousel";
import { NearbyAreasSection } from "@/components/public/project-detail/NearbyAreasSection";
import { getRelatedProjects } from "@/features/public/projects";
import { getNearbyAreasForProperty } from "@/features/public/areas";
import {
  MapSkeleton,
  SimilarPropertiesSkeleton,
} from "@/components/public/property-detail/PropertyDetailSkeletons";

// Dynamic / Non-critical Components
const RecentPropertyTracker = dynamic(() =>
  import("@/components/public/RecentPropertyTracker").then(
    (mod) => mod.RecentPropertyTracker,
  ),
);
const SimilarPropertiesSection = dynamic(() =>
  import("@/components/public/SimilarPropertiesSection").then(
    (mod) => mod.SimilarPropertiesSection,
  ),
);
const SameProjectPropertiesSection = dynamic(() =>
  import("@/components/public/SameProjectPropertiesSection").then(
    (mod) => mod.SameProjectPropertiesSection,
  ),
);
const GTMPropertyPageView = dynamic(() =>
  import("@/components/providers/GTMPropertyPageView").then(
    (mod) => mod.GTMPropertyPageView,
  ),
);

/**
 * [S-Tier] Public Property Detail Page
 * Refactored via "The Lean Page Strategy"
 */
export async function PublicPropertyDetailContent({
  slug,
  locale,
}: {
  slug: string;
  locale: string;
}) {
  const { language, t } = await getServerTranslations(normalizeLocale(locale));
  const langPrefix = getLangPrefix(language);

  // 1. Centralized Data Fetching (Single Source of Truth)
  const data = await getPublicPropertyDetail(slug);
  if (!data) notFound();

  // SEO 301/308 Permanent Redirect: If user accessed via an old/historical slug or UUID, redirect to canonical slug
  if (data.slug && data.slug !== slug) {
    permanentRedirect(`${langPrefix}/properties/${encodeURIComponent(data.slug)}`);
  }

  const agent = data.assigned_agent;
  const normalizedStatus =
    typeof data.status === "number"
      ? getStatusFromDb(data.status)
      : String(data.status || "ACTIVE").toUpperCase();
  const isOffMarket = normalizedStatus !== "ACTIVE";

  const offMarketCopy = (() => {
    const lang = language === "cn" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th";
    if (normalizedStatus === "SOLD") {
      return {
        badge: { th: "ปิดการขายแล้ว", en: "SOLD", cn: "已售出", ru: "ПРОДАНО" }[lang],
        title: {
          th: "ทรัพย์รายการนี้ปิดการขายเรียบร้อยแล้ว",
          en: "This property has been sold",
          cn: "该房源已售出",
          ru: "Этот объект уже продан",
        }[lang],
        subtitle: {
          th: "ดูห้องหรือทรัพย์ที่ยังว่างในโครงการเดียวกันและทำเลใกล้เคียงด้านล่าง หรือทักทีมงานให้ช่วยหาห้องที่ใกล้เคียงให้ฟรี",
          en: "Explore available units in the same project or nearby below, or ask our team to find a similar match for you.",
          cn: "请浏览下方同项目或周边在售房源，或联系我们团队为您匹配相似房源。",
          ru: "Посмотрите доступные варианты в этом же проекте или рядом ниже, либо напишите нам для подбора аналога.",
        }[lang],
      };
    }
    if (normalizedStatus === "RENTED") {
      return {
        badge: { th: "ปล่อยเช่าแล้ว", en: "RENTED", cn: "已出租", ru: "СДАНО" }[lang],
        title: {
          th: "ทรัพย์รายการนี้ปล่อยเช่าเรียบร้อยแล้ว",
          en: "This property has been rented",
          cn: "该房源已出租",
          ru: "Этот объект уже сдан",
        }[lang],
        subtitle: {
          th: "ดูห้องอื่นที่ยังว่างในโครงการเดียวกันและทำเลใกล้เคียงด้านล่าง หรือทักทีมงานให้ช่วยหาห้องที่ตรงสเปกให้ฟรี",
          en: "Explore available units in the same project or nearby below, or ask our team to find a similar unit for you.",
          cn: "请浏览下方同项目或周边可租房源，或联系我们团队为您免费匹配。",
          ru: "Посмотрите свободные квартиры в этом проекте или рядом ниже, либо обратитесь к нам для подбора.",
        }[lang],
      };
    }
    if (normalizedStatus === "RESERVED" || normalizedStatus === "UNDER_OFFER") {
      return {
        badge: { th: "ติดจอง / อยู่ระหว่างทำสัญญา", en: "RESERVED", cn: "已预订", ru: "ЗАБРОНИРОВАНО" }[lang],
        title: {
          th: "ทรัพย์รายการนี้อยู่ระหว่างดำเนินการจอง / ทำสัญญา",
          en: "This property is currently reserved or under offer",
          cn: "该房源目前已被预订",
          ru: "Этот объект сейчас забронирован",
        }[lang],
        subtitle: {
          th: "คุณสามารถดูห้องอื่นที่ยังว่างในโครงการเดียวกันหรือทำเลใกล้เคียงได้ด้านล่าง",
          en: "Browse other currently available units in the same project or nearby area below.",
          cn: "您可以浏览下方同项目或周边的其他可售/可租房源。",
          ru: "Посмотрите другие доступные варианты в этом проекте или рядом ниже.",
        }[lang],
      };
    }
    return {
      badge: { th: "ไม่ว่าง / รออัปเดตสถานะ", en: "OFF MARKET", cn: "已下架 / 待更新", ru: "СНЯТО С ПУБЛИКАЦИИ" }[lang],
      title: {
        th: "ทรัพย์รายการนี้ไม่ว่างแล้ว หรืออยู่ระหว่างอัปเดตสถานะ",
        en: "This listing is no longer available or is being updated",
        cn: "该房源已下架或正在更新状态",
        ru: "Это объявление больше не активно или обновляется",
      }[lang],
      subtitle: {
        th: "ดูห้องอื่นที่ยังว่างพร้อมเข้าอยู่ในโครงการเดียวกันและทำเลใกล้เคียงด้านล่าง หรือทักทีมงานให้ช่วยเช็คห้องว่างล่าสุดให้ทันที",
        en: "Check available units in the same project or nearby below, or contact our team for the latest availability.",
        cn: "请查看下方同项目或周边的最新可用房源，或联系我们团队获取最新空房信息。",
        ru: "Посмотрите актуальные доступные варианты в этом проекте или рядом ниже, либо напишите нам.",
      }[lang],
    };
  })();

  const availableUnitsCtaLabel =
    language === "cn"
      ? "查看可用相似房源"
      : language === "ru"
        ? "Смотреть доступные варианты"
        : language === "en"
          ? "View Available Units"
          : "ดูห้องที่ยังว่างในโซนนี้";
  const viewProjectCtaLabel =
    language === "cn"
      ? "查看该项目所有房源"
      : language === "ru"
        ? "Все объекты в проекте"
        : language === "en"
          ? "View All Units in Project"
          : "ดูห้องว่างทั้งหมดในโครงการนี้";
  const features = (data.property_features || [])
    .map((pf) => pf.features)
    .filter((f): f is NonNullable<typeof f> => !!f)
    .map((f) => ({
      ...f,
      icon_key: (f.icon_key || "check").toString().toLowerCase(),
    }));
  const shareUrl = `${siteConfig.url}${langPrefix}/properties/${encodeURIComponent(data.slug || slug)}`;

  // 2. SEO & Schema Generation
  const seo = generatePropertySEO(data, language);

  // 3. Parallel Discovery Fetch (Related Projects & Nearby Areas)
  const [relatedProjects, nearbyAreas] = await Promise.all([
    getRelatedProjects(
      data.project_id || data.id,
      data.district,
      data.province,
      8,
      data.popular_area
    ),
    getNearbyAreasForProperty(data.popular_area, data.province, 8),
  ]);

  return (
    <main className="min-h-screen bg-white pb-24 lg:pb-20 font-sans">
      {/* Structured Data Scripts */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(seo.structuredData) }}
      />
      {seo.faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(seo.faqSchema) }}
        />
      )}
      {seo.breadcrumbSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(seo.breadcrumbSchema) }}
        />
      )}

      <GTMPropertyPageView
        property={{ ...data, popular_area: data.popular_area ?? null }}
      />

      {/* Off-Market / Soft-Archive Banner (Preserves SEO & captures leads into active listings) */}
      {isOffMarket && (
        <div className="pt-[60px] sm:pt-20 lg:pt-24 bg-slate-950 text-white border-b border-amber-500/30">
          <div className="max-w-screen-2xl mx-auto px-4 xs:px-6 sm:px-10 md:px-10 lg:px-12 xl:px-14 2xl:px-8 py-5 sm:py-6">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wide bg-amber-500/20 text-amber-300 border border-amber-400/40">
                  {offMarketCopy.badge}
                </span>
                <h2 className="text-base sm:text-lg font-semibold text-white">
                  {offMarketCopy.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
                  {offMarketCopy.subtitle}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <a
                  href="#available-alternatives"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                >
                  {availableUnitsCtaLabel}
                </a>
                {data.project?.slug && (
                  <Link
                    href={`${langPrefix}/projects/${encodeURIComponent(data.project.slug)}`}
                    className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-colors"
                  >
                    {viewProjectCtaLabel}
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Priority Active Alternatives Section for Off-Market Listings */}
      {isOffMarket && (
        <div
          id="available-alternatives"
          className="max-w-screen-2xl mx-auto px-4 xs:px-6 sm:px-10 md:px-10 lg:px-12 xl:px-14 2xl:px-8 pt-6 pb-2 border-b border-slate-100 bg-slate-50/50"
        >
          {data.project_id && (
            <Suspense fallback={<SimilarPropertiesSkeleton />}>
              <SameProjectPropertiesSection
                currentPropertyId={data.id}
                projectId={data.project_id}
                projectName={
                  data.project_name ||
                  (typeof data.project?.name === "string"
                    ? data.project.name
                    : data.project?.name?.th || data.project?.name?.en) ||
                  undefined
                }
                projectNameEn={
                  (typeof data.project?.name === "object" ? data.project?.name?.en : null) ||
                  data.project_name_en ||
                  undefined
                }
                projectSlug={data.project?.slug || undefined}
                propertyType={data.property_type || undefined}
                compareData={{
                  price:
                    data.listing_type === "RENT" ? data.rental_price : data.price,
                  size: data.size_sqm,
                  date: data.created_at,
                }}
              />
            </Suspense>
          )}
          <Suspense fallback={<SimilarPropertiesSkeleton />}>
            <SimilarPropertiesSection
              currentPropertyId={data.id}
              propertyType={data.property_type}
              province={data.province || undefined}
              popularArea={data.popular_area || undefined}
              popularAreaEn={data.popular_area_en || undefined}
              popularAreaCn={data.popular_area_cn || undefined}
              popularAreaRu={data.popular_area_ru || undefined}
              district={data.district || undefined}
              subdistrict={data.subdistrict || undefined}
              projectId={data.project_id || undefined}
              projectName={data.project_name || (typeof data.project?.name === "string" ? data.project.name : data.project?.name?.th || data.project?.name?.en) || undefined}
              projectNameEn={(typeof data.project?.name === "object" ? data.project?.name?.en : null) || data.project_name_en || undefined}
              listingType={data.listing_type || undefined}
              compareData={{
                price:
                  data.listing_type === "RENT" ? data.rental_price : data.price,
                size: data.size_sqm,
                date: data.created_at,
              }}
            />
          </Suspense>
        </div>
      )}

      {/* 1 & 2. Responsive Hero Section: On Mobile (<lg) Gallery comes first; On Desktop (lg+) Header comes first */}
      <div className={`flex flex-col ${isOffMarket ? "opacity-90" : ""}`}>
        {/* Header: order-2 on mobile, order-1 on desktop */}
        <div className="order-2 lg:order-1">
          <PropertyHeader
            property={data}
            features={features as any[]}
            className={isOffMarket ? "pt-4 lg:pt-8" : "pt-3 lg:pt-24"}
          />
        </div>

        {/* Gallery: order-1 on mobile, order-2 on desktop */}
        <div className={`order-1 lg:order-2 ${isOffMarket ? "pt-4 lg:pt-0" : "pt-[52px] sm:pt-16 lg:pt-0"}`}>
          <div className="max-w-screen-2xl mx-auto px-4 xs:px-6 sm:px-10 md:px-10 lg:px-12 xl:px-14 2xl:px-8 mt-0 lg:mt-8">
            <section className="mb-0">
              <PropertyGallery
                images={data.images}
                title={getLocaleValue(data, "title", language)}
                propertyId={data.id}
                imageAlt={`${getLocaleValue(data, "title", language)} ${t("seo.in")} ${data.district || ""}, ${data.province || ""}`}
                isHot={!!data.is_hot_deal}
                verified={!!data.verified}
                isCbd={!!data.is_cbd || isCbdProperty(data)}
                petFriendly={!!data.is_pet_friendly}
                allowAirbnb={!!data.allow_airbnb}
                isTaxRegistered={!!data.is_tax_registered}
              />
            </section>
          </div>
        </div>
      </div>

      <div className="max-w-screen-2xl mx-auto px-4 xs:px-6 sm:px-10 md:px-10 lg:px-12 xl:px-14 2xl:px-8 mt-4 lg:mt-8">
        <RecentPropertyTracker
          property={{
            ...data,
            features,
            image_url: data.images.find((i) => i.is_cover)?.image_url || null,
          }}
        />

        {/* 3. Main Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-[2fr_1fr] gap-6 md:gap-10 lg:gap-16 mb-6 md:mb-10">
          {/* Left Content */}
          <div className="space-y-6">
            <PropertySpecs
              {...data}
              type={data.property_type}
              parking={data.parking_slots}
              sizeSqm={data.size_sqm}
              landSize={data.land_size_sqwah}
              office_capacity={data.office_capacity}
            />
            <PropertyBadgesSection property={data} />
            <PropertyDescription property={data} />
            <PropertyFloorPlan floorPlanUrl={data.floor_plan_url} />
            <NearbyPlaces
              propertyId={data.id}
              propertyTitle={data.title}
              location={data.popular_area || undefined}
              data={data.nearby_places}
              transits={data.nearby_transits}
            />
            <hr className="border-slate-100" />
            <PropertyAmenities features={features} />

            {/* Mobile / Tablet Only Map: stays on left content flow */}
            <div className="xl:hidden">
              <hr className="border-slate-100 my-6" />
              <Suspense fallback={<MapSkeleton />}>
                <PropertyMapSection
                  propertyId={data.id}
                  propertyTitle={data.title}
                  googleMapsLink={data.google_maps_link}
                  latitude={data.latitude}
                  longitude={data.longitude}
                />
              </Suspense>
            </div>
          </div>

          {/* Right Sidebar */}
          <aside className="relative flex flex-col lg:flex-row xl:flex-col gap-6 md:items-stretch w-full">
            <PropertySuitability
              listingType={data.listing_type || "SALE"}
              price={data.price}
              rentalPrice={data.rental_price}
              propertyType={data.property_type}
              allowAirbnb={data.allow_airbnb}
              airbnbDailyPrice={data.airbnb_daily_price}
              airbnbMonthlyPrice={data.airbnb_monthly_price}
              airbnbMinContract={data.airbnb_min_contract}
            />
            {/* Sticky Container for Agent Card + Map (Desktop xl+) - Bottom-pinned smart sticky */}
            <div className="flex-1 xl:flex-none min-w-0 w-full flex flex-col xl:sticky xl:top-[min(6rem,calc(100vh-100%-1.5rem))] self-start space-y-6">
              <AgentSidebar
                agentName={agent?.full_name}
                agentImage={getPublicAvatarUrl(agent?.avatar_url || "")}
                agentPhone={agent?.phone}
                agentLine={agent?.line_id}
                agentWechat={agent?.wechat_user_id}
                agentWhatsapp={agent?.whatsapp_user_id}
                isVerified={true}
                propertyId={data.id}
                propertyTitle={data.title}
                property={data}
                shareUrl={shareUrl}
              />

              {/* Desktop Only Map: Sticky together with Agent Sidebar */}
              <div className="hidden xl:block">
                <Suspense fallback={<MapSkeleton />}>
                  <PropertyMapSection
                    propertyId={data.id}
                    propertyTitle={data.title}
                    googleMapsLink={data.google_maps_link}
                    latitude={data.latitude}
                    longitude={data.longitude}
                    compact={true}
                  />
                </Suspense>
              </div>
            </div>
          </aside>
        </div>

        {/* Contextual Map Exploration Banner (Pro Feature: Location-Aware & Multilingual) */}
        <div className="mt-6 mb-8 sm:mt-10 sm:mb-12">
          <ExploreMapBanner
            locationArea={data.popular_area || data.district || data.province || ""}
            locationAreaDict={{
              th: data.popular_area,
              en: data.popular_area_en,
              cn: data.popular_area_cn,
              ru: data.popular_area_ru,
            }}
            size="lg"
            className="px-0! mb-0"
          />
        </div>

        {/* 🏢 Same Project Sibling Units & Similar Properties (shown at bottom for ACTIVE listings; already promoted to top for off-market) */}
        {!isOffMarket && data.project_id && (
          <Suspense fallback={<SimilarPropertiesSkeleton />}>
            <SameProjectPropertiesSection
              currentPropertyId={data.id}
              projectId={data.project_id}
              projectName={
                data.project_name ||
                (typeof data.project?.name === "string"
                  ? data.project.name
                  : data.project?.name?.th || data.project?.name?.en) ||
                undefined
              }
              projectNameEn={
                (typeof data.project?.name === "object" ? data.project?.name?.en : null) ||
                data.project_name_en ||
                undefined
              }
              projectSlug={data.project?.slug || undefined}
              propertyType={data.property_type || undefined}
              compareData={{
                price:
                  data.listing_type === "RENT" ? data.rental_price : data.price,
                size: data.size_sqm,
                date: data.created_at,
              }}
            />
          </Suspense>
        )}

        {!isOffMarket && (
          <Suspense fallback={<SimilarPropertiesSkeleton />}>
            <SimilarPropertiesSection
              currentPropertyId={data.id}
              propertyType={data.property_type}
              province={data.province || undefined}
              popularArea={data.popular_area || undefined}
              popularAreaEn={data.popular_area_en || undefined}
              popularAreaCn={data.popular_area_cn || undefined}
              popularAreaRu={data.popular_area_ru || undefined}
              district={data.district || undefined}
              subdistrict={data.subdistrict || undefined}
              projectId={data.project_id || undefined}
              projectName={data.project_name || (typeof data.project?.name === "string" ? data.project.name : data.project?.name?.th || data.project?.name?.en) || undefined}
              projectNameEn={(typeof data.project?.name === "object" ? data.project?.name?.en : null) || data.project_name_en || undefined}
              listingType={data.listing_type || undefined}
              compareData={{
                price:
                  data.listing_type === "RENT" ? data.rental_price : data.price,
                size: data.size_sqm,
                date: data.created_at,
              }}
            />
          </Suspense>
        )}

        {/* 🏢 Nearby Projects Carousel (Like Image 4: โครงการอื่นๆ ที่น่าสนใจใกล้เคียง) */}
        {relatedProjects.length > 0 && (
          <section className="py-8 md:py-10 border-t border-slate-100">
            <AreaProjectsCarousel
              projects={relatedProjects}
              locationArea={data.popular_area || data.district || data.province || ""}
              locationAreaDict={{
                th: data.popular_area,
                en: data.popular_area_en,
                cn: data.popular_area_cn,
                ru: data.popular_area_ru,
              }}
              propertyType={data.property_type}
            />
          </section>
        )}

        {/* 🧭 Nearby Neighborhoods Cards (Like Image 3: ย่านทำเลใกล้เคียง) */}
        {nearbyAreas.length > 0 && (
          <div className="pt-2 pb-6">
            <NearbyAreasSection
              areas={nearbyAreas}
              locationArea={data.popular_area || data.district || data.province || ""}
              locationAreaDict={{
                th: data.popular_area,
                en: data.popular_area_en,
                cn: data.popular_area_cn,
                ru: data.popular_area_ru,
              }}
              embedded={true}
            />
          </div>
        )}
      </div>

      <MobilePropertyActions
        agentName={agent?.full_name}
        agentImage={getPublicAvatarUrl(agent?.avatar_url || "")}
        agentPhone={agent?.phone}
        agentLine={agent?.line_id}
        agentWechat={agent?.wechat_user_id}
        agentWhatsapp={agent?.whatsapp_user_id}
        propertyId={data.id}
        propertyTitle={data.title}
        property={data}
      />
    </main>
  );
}

export async function buildPropertyDetailMetadata(
  slug: string,
  locale: string,
): Promise<Metadata> {
  return generatePropertyMetadataAsync(slug, normalizeLocale(locale));
}

