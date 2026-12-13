import { Metadata } from "next";
import { siteConfig } from "@/lib/site-config";
import { getServerTranslations } from "@/lib/i18n";
import { cache } from "react";
import { getPublicPropertyDetail as getRawPublicPropertyDetail } from "@/features/properties/actions/fetch-public-property";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { parseBilingualProjectName } from "@/lib/utils/project-name-utils";
import { 
  generateMetaTitle, 
  generateMetaDescription, 
  generateMetaKeywords 
} from "@/lib/seo-utils";

export const getPublicPropertyDetail = cache(getRawPublicPropertyDetail);

/**
 * Centered SEO & Metadata Helper for Property Detail Page
 * Refined and Hardened for S-Tier Performance and Multilingual Canonicalization.
 */
export async function generatePropertyMetadataAsync(
  slug: string,
  explicitLocale?: string
): Promise<Metadata> {
  const { t, language } = await getServerTranslations(explicitLocale);
  const data = await getPublicPropertyDetail(slug);

  if (!data) {
    return {
      title: t("errors.property_not_found_title") || "Property Not Found",
    };
  }

  // 1. Generate SEO Strings
  const rawPageTitle = generateMetaTitle(data as any, language);
  // Remove duplicate branding: ensure siteConfig.name appears only once
  const brandSuffix = ` | ${siteConfig.name}`;
  const cleanTitle = rawPageTitle.endsWith(brandSuffix) 
    ? rawPageTitle.slice(0, -brandSuffix.length) 
    : rawPageTitle;

  const pageDesc = generateMetaDescription(data as any, language);
  const keywords = generateMetaKeywords(data as any, language);

  // 2. Multilingual Check & Noindex Shield for Duplicate Content Protection
  const activeSlug = encodeURIComponent(data.slug || slug);
  const isDefaultTh = language === "th";
  
  // Check if content is actually translated in the requested language
  const hasEnTranslation = Boolean(data.title_en?.trim() || data.description_en?.trim());
  const hasZhTranslation = Boolean(data.title_cn?.trim() || data.description_cn?.trim());
  const hasRuTranslation = Boolean(data.title_ru?.trim() || data.description_ru?.trim());

  let isTranslatedInCurrentLocale = true;
  if (language === "en") isTranslatedInCurrentLocale = hasEnTranslation;
  if (language === "cn") isTranslatedInCurrentLocale = hasZhTranslation;
  if (language === "ru") isTranslatedInCurrentLocale = hasRuTranslation;

  // 3. Construct Self-Referencing Canonical & Dynamic Alternates (Hreflang)
  const canonicalPath = isDefaultTh 
    ? `/properties/${activeSlug}` 
    : `/${language === "cn" ? "zh" : language}/properties/${activeSlug}`;
  const canonicalUrl = `${siteConfig.url}${canonicalPath}`;

  const alternatesLanguages: Record<string, string> = {
    th: `${siteConfig.url}/properties/${activeSlug}`,
    "x-default": `${siteConfig.url}/properties/${activeSlug}`,
  };

  if (hasEnTranslation) {
    alternatesLanguages.en = `${siteConfig.url}/en/properties/${activeSlug}`;
  }
  if (hasZhTranslation) {
    alternatesLanguages["zh-Hans"] = `${siteConfig.url}/zh/properties/${activeSlug}`;
  }
  if (hasRuTranslation) {
    alternatesLanguages.ru = `${siteConfig.url}/ru/properties/${activeSlug}`;
  }

  // 4. Resolve up to 3 sorted images (cover first) for 3-layout OG collage
  const sortedPropertyImages = [...(data.images || [])].sort((a, b) => {
    if (a.is_cover && !b.is_cover) return -1;
    if (!a.is_cover && b.is_cover) return 1;
    return (a.sort_order ?? 999) - (b.sort_order ?? 999);
  });

  const resolvedOgImages = Array.from(
    new Set(
      sortedPropertyImages
        .map((img) => {
          const raw = img.image_url || img.storage_path || "";
          let url = getPublicImageUrl(raw) || raw;
          if (url && !url.startsWith("http")) {
            const cleanPath = url.startsWith("/") ? url : `/${url}`;
            url = `${siteConfig.url}${cleanPath}`;
          }
          return url;
        })
        .filter((u) => Boolean(u && u.startsWith("http")))
    )
  ).slice(0, 3);

  const COVER_IMAGE = resolvedOgImages[0] || `${siteConfig.url}/images/hero-realestate.png`;

  // 5. Dynamic OG Image Params — route through Cloudflare Worker R2 Read-Through Cache (`cdn.vccasset.com/og/property`)
  // so each property OG image is generated ONCE globally (0 Vercel Fast Origin Transfer & 0 Active CPU across 300+ PoPs).
  const explicitCdn = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const useCdnOgProxy = explicitCdn !== "none";
  const cdnBase = (explicitCdn && explicitCdn !== "none" ? explicitCdn : "https://cdn.vccasset.com").replace(/\/+$/, "");
  const ogEndpointBase = useCdnOgProxy
    ? `${cdnBase.startsWith("http") ? cdnBase : `https://${cdnBase}`}/og/property`
    : `${siteConfig.url}/api/og/property`;
  const ogUrl = new URL(ogEndpointBase);

  // Project Name headline rule:
  // - TH share: EN project name primary + TH project name secondary (if both exist and differ)
  // - EN / ZH / RU share: EN project name primary only (falls back to TH / listing title if no project)
  const { cleanTh: projTh, cleanEn: projEn } = parseBilingualProjectName(
    data.project_name,
    data.project_name_en
  );
  const fallbackHeadline = cleanTitle.split(" - ")[0].split(" | ")[0];
  const rawPrimaryHeadline = projEn || projTh || fallbackHeadline;
  const ogPrimaryTitle =
    rawPrimaryHeadline.length > 55 ? `${rawPrimaryHeadline.slice(0, 52)}...` : rawPrimaryHeadline;
  const ogSubTitle =
    language === "th" && projEn && projTh && projEn.trim().toLowerCase() !== projTh.trim().toLowerCase()
      ? projTh.length > 60
        ? `${projTh.slice(0, 57)}...`
        : projTh
      : "";

  ogUrl.searchParams.set("title", ogPrimaryTitle);
  if (ogSubTitle) {
    ogUrl.searchParams.set("sub", ogSubTitle);
  }

  // Localized Listing Type badge
  const listingLabels: Record<string, Record<string, string>> = {
    RENT: { th: "ให้เช่า", en: "For Rent", cn: "出租", ru: "Аренда" },
    SALE: { th: "ขาย", en: "For Sale", cn: "出售", ru: "Продажа" },
    SALE_AND_RENT: { th: "ขายและเช่า", en: "Sale & Rent", cn: "售/租", ru: "Продажа / Аренда" },
  };
  const listingBadge =
    listingLabels[data.listing_type || ""]?.[language] ||
    listingLabels[data.listing_type || ""]?.en ||
    "";
  if (listingBadge) {
    ogUrl.searchParams.set("listing", listingBadge);
  }

  // Price Display Logic (Localized rent unit for OG image)
  const rentSuffix =
    language === "th"
      ? " / เดือน"
      : language === "cn"
        ? "/月"
        : language === "ru"
          ? "/мес"
          : "/mo";

  let ogSaleOrPrimaryPrice = "";
  let ogOrigPrice = "";
  let ogRentPrice = "";
  let ogOrigRentPrice = "";

  if (data.listing_type === "RENT") {
    const rp = data.rental_price || data.original_rental_price;
    if (rp) {
      ogSaleOrPrimaryPrice = `${rp.toLocaleString("en-US")}${rentSuffix}`;
      if (data.rental_price && data.original_rental_price && data.original_rental_price > data.rental_price) {
        ogOrigPrice = data.original_rental_price.toLocaleString("en-US");
      }
    }
  } else if (data.listing_type === "SALE") {
    const sp = data.price || data.original_price;
    if (sp) {
      ogSaleOrPrimaryPrice = sp.toLocaleString("en-US");
      if (data.price && data.original_price && data.original_price > data.price) {
        ogOrigPrice = data.original_price.toLocaleString("en-US");
      }
    }
  } else if (data.listing_type === "SALE_AND_RENT") {
    const sp = data.price || data.original_price;
    const rp = data.rental_price || data.original_rental_price;
    const hasSaleDiscount = Boolean(data.price && data.original_price && data.original_price > data.price);
    const hasRentDiscount = Boolean(
      data.rental_price && data.original_rental_price && data.original_rental_price > data.rental_price
    );

    if (sp && rp) {
      ogSaleOrPrimaryPrice = sp.toLocaleString("en-US");
      if (hasSaleDiscount) ogOrigPrice = data.original_price!.toLocaleString("en-US");
      ogRentPrice = `${rp.toLocaleString("en-US")}${rentSuffix}`;
      if (hasRentDiscount) ogOrigRentPrice = data.original_rental_price!.toLocaleString("en-US");
    } else if (sp) {
      ogSaleOrPrimaryPrice = sp.toLocaleString("en-US");
      if (hasSaleDiscount) ogOrigPrice = data.original_price!.toLocaleString("en-US");
    } else if (rp) {
      ogSaleOrPrimaryPrice = `${rp.toLocaleString("en-US")}${rentSuffix}`;
      if (hasRentDiscount) ogOrigPrice = data.original_rental_price!.toLocaleString("en-US");
    }
  }

  // Localized Location label
  const ogLocation =
    language === "en"
      ? data.popular_area_en || data.district_en || data.popular_area || data.district || ""
      : language === "cn"
        ? data.popular_area_cn || data.popular_area_en || data.district_cn || data.popular_area || ""
        : language === "ru"
          ? data.popular_area_ru || data.popular_area_en || data.district_ru || data.popular_area || ""
          : data.popular_area || data.district || "";

  if (ogSaleOrPrimaryPrice) ogUrl.searchParams.set("price", ogSaleOrPrimaryPrice);
  if (ogOrigPrice) ogUrl.searchParams.set("origPrice", ogOrigPrice);
  if (ogRentPrice) ogUrl.searchParams.set("rentPrice", ogRentPrice);
  if (ogOrigRentPrice) ogUrl.searchParams.set("origRentPrice", ogOrigRentPrice);
  ogUrl.searchParams.set(
    "type",
    data.property_type ? t(`property_types.${data.property_type.toLowerCase()}`) || data.property_type : ""
  );
  if (ogLocation) ogUrl.searchParams.set("location", ogLocation);

  // Nearest transit station badge (sorted by shortest distance)
  const rawTransits = Array.isArray(data.nearby_transits) ? data.nearby_transits : [];
  const nearestTransit = [...rawTransits]
    .filter((tr: any) => tr && (tr.station_name || tr.station_name_en))
    .sort((a: any, b: any) => (a.distance_meters ?? 999999) - (b.distance_meters ?? 999999))[0] as any;

  if (nearestTransit) {
    const rawTrType = String(nearestTransit.type || "").trim().toUpperCase();
    const transitPrefixMap: Record<string, string> = {
      BTS: "BTS",
      BTS_GREEN: "BTS",
      BTS_GOLD: "BTS",
      GOLD: "BTS",
      MRT: "MRT",
      MRT_BLUE: "MRT",
      MRT_PURPLE: "MRT",
      MRT_YELLOW: "MRT",
      MRT_PINK: "MRT",
      MRT_ORANGE: "MRT",
      ARL: "ARL",
      SRT: "SRT",
      SRT_RED: "SRT",
      BRT: "BRT",
      OTHER: "",
    };
    const trPrefix =
      rawTrType in transitPrefixMap
        ? transitPrefixMap[rawTrType]
        : rawTrType.startsWith("MRT_")
          ? "MRT"
          : rawTrType.startsWith("BTS_")
            ? "BTS"
            : rawTrType.startsWith("SRT_")
              ? "SRT"
              : rawTrType.replace(/_/g, " ");
    const trName =
      language === "th"
        ? nearestTransit.station_name || nearestTransit.station_name_en || ""
        : nearestTransit.station_name_en || nearestTransit.station_name || "";
    const cleanTrName = String(trName)
      .replace(/\s*\((BTS|MRT|ARL|SRT|BRT|สายสีแดง|Red Line)\)\s*$/i, "")
      .trim();
    const alreadyPrefixed = /^(BTS|MRT|ARL|SRT|BRT)\b/i.test(cleanTrName);
    const stationText =
      trPrefix && cleanTrName && !alreadyPrefixed
        ? `${trPrefix} ${cleanTrName}`
        : cleanTrName;
    const distM = typeof nearestTransit.distance_meters === "number" && nearestTransit.distance_meters > 0
      ? nearestTransit.distance_meters
      : null;
    const distText = distM
      ? distM >= 1000
        ? `${(distM / 1000).toFixed(1)} ${language === "th" ? "กม." : "km"}`
        : `${Math.round(distM)} ${language === "th" ? "ม." : "m"}`
      : "";
    if (stationText) {
      ogUrl.searchParams.set("transit", distText ? `${stationText} • ${distText}` : stationText);
    }
  }
  if (typeof data.bedrooms === "number" && data.bedrooms > 0) {
    ogUrl.searchParams.set("beds", String(data.bedrooms));
  }
  if (typeof data.bathrooms === "number" && data.bathrooms > 0) {
    ogUrl.searchParams.set("baths", String(data.bathrooms));
  }
  const areaSqm = data.size_sqm || data.floor_area;
  if (typeof areaSqm === "number" && areaSqm > 0) {
    ogUrl.searchParams.set("sqm", Number.isInteger(areaSqm) ? String(areaSqm) : String(Number(areaSqm.toFixed(1))));
  }
  ogUrl.searchParams.set("id", data.id);
  if (resolvedOgImages[0]) ogUrl.searchParams.set("img", resolvedOgImages[0]);
  if (resolvedOgImages[1]) ogUrl.searchParams.set("img2", resolvedOgImages[1]);
  if (resolvedOgImages[2]) ogUrl.searchParams.set("img3", resolvedOgImages[2]);
  ogUrl.searchParams.set("lang", language);

  const DYNAMIC_OG_IMAGE = ogUrl.toString();

  return {
    title: cleanTitle,
    description: pageDesc,
    keywords: keywords,
    // [NOINDEX SHIELD]: If a foreign language page has no translated text, prevent Google from penalizing duplicate content
    ...(!isDefaultTh && !isTranslatedInCurrentLocale && {
      robots: {
        index: false,
        follow: true,
      },
    }),
    alternates: {
      canonical: canonicalUrl,
      languages: alternatesLanguages,
    },
    openGraph: {
      title: cleanTitle,
      description: pageDesc,
      images: [
        { url: COVER_IMAGE, width: 1200, height: 630, alt: cleanTitle },
        { url: DYNAMIC_OG_IMAGE, width: 1200, height: 630, alt: cleanTitle },
      ],
      url: canonicalUrl,
      type: "website",
      siteName: siteConfig.name,
      locale: language === "th" ? "th_TH" : language === "cn" ? "zh_CN" : language === "ru" ? "ru_RU" : "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title: cleanTitle,
      description: pageDesc,
      images: [COVER_IMAGE, DYNAMIC_OG_IMAGE],
    },
  };
}
