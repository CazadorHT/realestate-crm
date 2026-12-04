"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { m, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Bed, Bath, Maximize2, MapPin, Sparkles, ArrowUpRight, Pause, Play } from "lucide-react";
import { getPublicImageUrl } from "@/features/properties/image-utils";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { getLocaleValue } from "@/lib/utils/locale-utils";
import { getProvinceName } from "@/lib/utils/provinces";
import { isCbdProperty } from "@/lib/property-utils";
import { cn } from "@/lib/utils";

export type StoryCarouselTheme = "blue" | "emerald" | "amber" | "purple" | "rose";

const THEME_CONFIGS: Record<StoryCarouselTheme, {
  hoverShadow: string;
  progressBar: string;
  progressGlow: string;
  sparkleColor: string;
  titleHover: string;
  locationBadge: string;
  locationIcon: string;
  ctaButton: string;
  ctaShadow: string;
}> = {
  blue: {
    hoverShadow: "hover:shadow-blue-500/10",
    progressBar: "bg-linear-to-r from-blue-400 via-indigo-400 to-sky-500",
    progressGlow: "shadow-[0_0_10px_rgba(59,130,246,0.9)]",
    sparkleColor: "text-blue-600",
    titleHover: "group-hover:text-blue-600",
    locationBadge: "bg-indigo-50 text-indigo-700 border-indigo-100",
    locationIcon: "text-indigo-600",
    ctaButton: "bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700",
    ctaShadow: "shadow-blue-500/25",
  },
  emerald: {
    hoverShadow: "hover:shadow-emerald-500/15",
    progressBar: "bg-linear-to-r from-emerald-400 via-teal-400 to-emerald-500",
    progressGlow: "shadow-[0_0_10px_rgba(16,185,129,0.9)]",
    sparkleColor: "text-emerald-600",
    titleHover: "group-hover:text-emerald-600",
    locationBadge: "bg-emerald-50 text-emerald-800 border-emerald-200/80",
    locationIcon: "text-emerald-600",
    ctaButton: "bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700",
    ctaShadow: "shadow-emerald-500/25",
  },
  amber: {
    hoverShadow: "hover:shadow-amber-500/15",
    progressBar: "bg-linear-to-r from-amber-400 via-orange-400 to-amber-500",
    progressGlow: "shadow-[0_0_10px_rgba(245,158,11,0.9)]",
    sparkleColor: "text-amber-600",
    titleHover: "group-hover:text-amber-600",
    locationBadge: "bg-amber-50 text-amber-800 border-amber-200/80",
    locationIcon: "text-amber-600",
    ctaButton: "bg-linear-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700",
    ctaShadow: "shadow-amber-500/25",
  },
  purple: {
    hoverShadow: "hover:shadow-purple-500/15",
    progressBar: "bg-linear-to-r from-violet-400 via-purple-400 to-indigo-500",
    progressGlow: "shadow-[0_0_10px_rgba(168,85,247,0.9)]",
    sparkleColor: "text-purple-600",
    titleHover: "group-hover:text-purple-600",
    locationBadge: "bg-purple-50 text-purple-800 border-purple-200/80",
    locationIcon: "text-purple-600",
    ctaButton: "bg-linear-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700",
    ctaShadow: "shadow-purple-500/25",
  },
  rose: {
    hoverShadow: "hover:shadow-rose-500/15",
    progressBar: "bg-linear-to-r from-rose-400 via-pink-400 to-rose-500",
    progressGlow: "shadow-[0_0_10px_rgba(244,63,94,0.9)]",
    sparkleColor: "text-rose-600",
    titleHover: "group-hover:text-rose-600",
    locationBadge: "bg-rose-50 text-rose-800 border-rose-200/80",
    locationIcon: "text-rose-600",
    ctaButton: "bg-linear-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700",
    ctaShadow: "shadow-rose-500/25",
  },
};

export interface StoryPropertyItem {
  id: string;
  title: string;
  title_en?: string | null;
  title_cn?: string | null;
  title_ru?: string | null;
  slug?: string | null;
  price?: number | null;
  rental_price?: number | null;
  rent_price?: number | null;
  sale_price?: number | null;
  listing_type?: string | null;
  property_type?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  usable_area?: number | null;
  size_sqm?: number | null;
  popular_area?: string | null;
  popular_area_en?: string | null;
  popular_area_cn?: string | null;
  popular_area_ru?: string | null;
  province?: string | null;
  transit_station?: string | null;
  cover_image?: string | null;
  images?: string[] | { url?: string; image_url?: string }[] | null;
  project_name?: string | null;
  project_name_en?: string | null;
  pets_allowed?: boolean | null;
  is_pet_friendly?: boolean | null;
  is_cbd?: boolean | null;
  projects?: {
    name?: { en?: string | null; th?: string | null } | string | null;
    name_th?: string | null;
    name_en?: string | null;
    name_cn?: string | null;
    name_ru?: string | null;
  } | null;
}

interface FeaturedStoryCarouselProps {
  properties: StoryPropertyItem[];
  language?: string;
  autoPlayIntervalMs?: number;
  theme?: StoryCarouselTheme;
}

export function FeaturedStoryCarousel({
  properties: initialProperties,
  language: initialLanguage,
  autoPlayIntervalMs = 4500,
  theme: explicitTheme,
}: FeaturedStoryCarouselProps) {
  const { language: clientLanguage } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";

  const [properties, setProperties] = useState<StoryPropertyItem[]>(initialProperties);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);


  // Sync state whenever initialProperties changes from parent re-renders/revalidation
  useEffect(() => {
    if (initialProperties && initialProperties.length > 0) {
      setProperties(initialProperties);
    }
  }, [initialProperties]);

  // Client-side refresh: fetch latest properties if initialProperties was empty
  useEffect(() => {
    if (initialProperties && initialProperties.length > 0) return;

    const controller = new AbortController();
    fetch("/api/public/properties?sort=NEWEST&limit=6", {
      signal: controller.signal,
    })
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (data?.properties && Array.isArray(data.properties) && data.properties.length > 0) {
          setProperties(data.properties.slice(0, 6));
          // Reset index if it's out of bounds after data change
          setCurrentIndex((prev) => prev >= data.properties.slice(0, 6).length ? 0 : prev);
        }
      })
      .catch(() => {
        // Silently fall back to server-rendered initialProperties
      });
    return () => controller.abort();
  }, [initialProperties]);

  const totalItems = properties.length;
  const currentProperty = properties[currentIndex] || properties[0];

  // Active theme calculation (explicit prop > auto category detection > default blue)
  const activeTheme: StoryCarouselTheme = useMemo(() => {
    if (explicitTheme) return explicitTheme;
    if (currentProperty) {
      if (isCbdProperty(currentProperty)) return "emerald";
      if (currentProperty.is_pet_friendly || currentProperty.pets_allowed) return "amber";
      if (currentProperty.property_type === "VILLA" || currentProperty.property_type === "HOUSE") return "purple";
    }
    return "blue";
  }, [explicitTheme, currentProperty]);

  const currentThemeConfig = THEME_CONFIGS[activeTheme] || THEME_CONFIGS.blue;

  // Helper for localized title
  const getDisplayTitle = useCallback(
    (item: StoryPropertyItem) => {
      if (!item) return "";
      if (language === "en" && item.title_en) return item.title_en;
      if (language === "cn" && item.title_cn) return item.title_cn;
      if (language === "ru" && item.title_ru) return item.title_ru;
      return item.title || item.project_name || item.projects?.name_th || "ทรัพย์คุณภาพไฮไลท์";
    },
    [language]
  );

  // Helper for project name (always prefer English project name for clean branding)
  const getProjectName = useCallback(
    (item: StoryPropertyItem) => {
      if (!item) return "";
      const projectNameObj =
        item.projects?.name && typeof item.projects.name === "object"
          ? item.projects.name
          : null;
      return (
        item.projects?.name_en ||
        projectNameObj?.en ||
        item.project_name_en ||
        item.projects?.name_th ||
        projectNameObj?.th ||
        item.project_name ||
        getDisplayTitle(item)
      );
    },
    [getDisplayTitle]
  );

  // Secondary Thai project name (shown only on Thai site when distinct from English name)
  const getProjectNameTh = useCallback(
    (item: StoryPropertyItem) => {
      if (!item || language !== "th") return null;
      const projectNameObj =
        item.projects?.name && typeof item.projects.name === "object"
          ? item.projects.name
          : null;
      const thName = (
        item.projects?.name_th ||
        projectNameObj?.th ||
        item.project_name ||
        ""
      ).trim();
      const primaryName = getProjectName(item).trim();
      if (!thName || thName.toLowerCase() === primaryName.toLowerCase()) {
        return null;
      }
      return thName;
    },
    [language, getProjectName]
  );

  const handleNext = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % totalItems);
  }, [totalItems]);

  const handlePrev = useCallback(() => {
    setCurrentIndex((prev) => (prev - 1 + totalItems) % totalItems);
  }, [totalItems]);

  const handleSelect = (idx: number) => {
    setCurrentIndex(idx);
  };

  // Helper for image URL
  const getImageUrl = (item: StoryPropertyItem) => {
    if (!item) return "/images/placeholder-property.webp";
    if (item.cover_image) return getPublicImageUrl(item.cover_image);
    if (Array.isArray(item.images) && item.images.length > 0) {
      const firstImg = item.images[0];
      const urlStr = typeof firstImg === "string" ? firstImg : firstImg?.url || firstImg?.image_url;
      if (urlStr) return getPublicImageUrl(urlStr);
    }
    return "/images/placeholder-property.webp";
  };

  if (!currentProperty || totalItems === 0) return null;

  const currentImageUrl = getImageUrl(currentProperty);
  const langPrefix = language === "en" ? "/en" : language === "cn" ? "/zh" : language === "ru" ? "/ru" : "";
  const detailLink = `${langPrefix}/properties/${currentProperty.slug || currentProperty.id}`;

  return (
    <>
      {/* Inject Keyframe Animation Style once for smooth progress fill */}
      <style>{`
        @keyframes storyProgressFill {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>

      <div
        className={cn(
          "relative w-full max-w-full mx-auto bg-white rounded-3xl overflow-hidden shadow-xl shadow-slate-200/60 border border-slate-200/80 text-slate-900 transition-all duration-300 hover:shadow-2xl group",
          currentThemeConfig.hoverShadow
        )}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onTouchStart={() => setIsPaused(true)}
        onTouchEnd={() => setIsPaused(false)}
      >
        {/* Top Segmented Story Progress Bar (Hardware-Accelerated CSS Keyframes) */}
        <div className="absolute top-0 left-0 right-0 z-30 p-3 pt-3.5 bg-linear-to-b from-black/50 via-black/20 to-transparent flex gap-1.5 items-center">
          {properties.map((_, idx) => {
            const isCompleted = idx < currentIndex;
            const isActive = idx === currentIndex;

            return (
              <button
                key={idx}
                onClick={() => handleSelect(idx)}
                className="h-1.5 flex-1 rounded-full bg-white/50 border border-white/30 overflow-hidden cursor-pointer transition-all hover:h-2 group/bar"
                aria-label={`Go to slide ${idx + 1}`}
              >
                <div
                  key={`${currentIndex}-${idx}`}
                  onAnimationEnd={isActive ? handleNext : undefined}
                  className={cn(
                    "h-full rounded-full transition-colors duration-300",
                    currentThemeConfig.progressBar,
                    currentThemeConfig.progressGlow
                  )}
                  style={{
                    width: isCompleted ? "100%" : isActive ? undefined : "0%",
                    animationName: isActive ? "storyProgressFill" : "none",
                    animationDuration: `${autoPlayIntervalMs}ms`,
                    animationTimingFunction: "linear",
                    animationFillMode: "forwards",
                    animationPlayState: isPaused ? "paused" : "running",
                  }}
                />
              </button>
            );
          })}
        </div>

        {/* Hero Image Container (Supports Landscape & Portrait via Ambient Blurred Backdrop) */}
        <div className="relative w-full h-[350px] sm:h-[400px] overflow-hidden bg-slate-100">
          <AnimatePresence mode="sync">
            <m.div
              key={currentProperty.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.5, ease: "easeInOut" }}
              className="absolute inset-0 w-full h-full"
            >
              {/* Ambient Blurred Backdrop (Fills empty edges naturally for portrait images) */}
              <Image
                src={currentImageUrl}
                alt=""
                fill
                className="object-cover scale-110 blur-lg opacity-80 select-none pointer-events-none"
                priority
              />

              {/* Main Crisp Image (Fully visible without awkward cropping) */}
              <Image
                src={currentImageUrl}
                alt={getDisplayTitle(currentProperty)}
                fill
                className="object-contain relative z-10 transition-transform duration-700 ease-out group-hover:scale-105"
                priority
              />
            </m.div>
          </AnimatePresence>

          {/* Top Gradient Shadow ONLY for Progress Bar */}
          <div className="absolute top-0 left-0 right-0 h-20 bg-linear-to-b from-black/50 to-transparent pointer-events-none z-10" />

          {/* Top Header Overlay Badges */}
          <div className="absolute top-6 left-4 right-4 z-20 flex justify-between items-start mt-2">
            <div className="flex items-center gap-2 max-w-[78%] min-w-0">
              {(() => {
                const projectPrimary = getProjectName(currentProperty);
                const projectTh = getProjectNameTh(currentProperty);
                return (
                  <div
                    className={cn(
                      "inline-flex items-center gap-2 px-3 bg-white/92 backdrop-blur-xs text-slate-900 shadow-md border border-white/90 ring-1 ring-slate-900/5 min-w-0 max-w-full",
                      projectTh ? "py-1.5 rounded-2xl" : "py-1 rounded-full"
                    )}
                  >
                    <Sparkles className={cn("w-3.5 h-3.5 shrink-0", currentThemeConfig.sparkleColor)} />
                    <div className="min-w-0 leading-tight">
                      <span className="block text-xs font-semibold text-slate-900 truncate">
                        {projectPrimary}
                      </span>
                      {projectTh && (
                        <p className="text-[10px] font-medium text-slate-500 truncate mt-0.5">
                          {projectTh}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            <button
              onClick={() => setIsPaused(!isPaused)}
              className="p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white/90 border border-white/20 opacity-80 group-hover:opacity-100 transition-all cursor-pointer shrink-0"
              title={isPaused ? "Play" : "Pause"}
            >
              {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
            </button>
          </div>

          {/* Manual Left/Right Navigation Arrows (Subtle Translucent Glass Pills) */}
          <button
            onClick={handlePrev}
            className="absolute left-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white/90 border border-white/20 shadow-xs opacity-75 group-hover:opacity-100 transition-all hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center"
            aria-label="Previous property"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            onClick={handleNext}
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white/90 border border-white/20 shadow-xs opacity-75 group-hover:opacity-100 transition-all hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center"
            aria-label="Next property"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Bright Modern Info Panel Below Image */}
        <div className="p-4 sm:p-5 bg-white space-y-3 border-t border-slate-100">
          {/* Row 1: Title & Location Badge */}
          <div className="flex items-center justify-between gap-3">
            <h3 className={cn("text-base sm:text-lg font-semibold text-slate-900 truncate max-w-[70%] transition-colors", currentThemeConfig.titleHover)}>
              {getDisplayTitle(currentProperty)}
            </h3>

            {(currentProperty.transit_station || currentProperty.popular_area) && (
              <div className={cn("flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border shrink-0 shadow-2xs", currentThemeConfig.locationBadge)}>
                <MapPin className={cn("w-3 h-3 shrink-0", currentThemeConfig.locationIcon)} />
                <span className="truncate max-w-[120px]">
                  {getLocaleValue(currentProperty, "popular_area", language) ||
                    currentProperty.transit_station ||
                    currentProperty.popular_area}
                </span>
              </div>
            )}
          </div>


          {/* Row 2: Price + Specs + Action Button */}
          <div className="flex items-center justify-between gap-2 sm:gap-3 pt-2 sm:pt-2.5 border-t border-slate-100">
            {/* Price & Specs Left Cluster */}
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
              {/* Dynamic Price */}
              {(() => {
                const isRental = currentProperty.listing_type === "RENT" || currentProperty.listing_type === "SALE_AND_RENT" || currentProperty.listing_type === "BOTH";
                const isSale = currentProperty.listing_type === "SALE" || currentProperty.listing_type === "SALE_AND_RENT" || currentProperty.listing_type === "BOTH";

                const rentVal = currentProperty.rental_price || currentProperty.rent_price || (isRental ? currentProperty.price : null);
                const saleVal = currentProperty.sale_price || (isSale && currentProperty.price !== rentVal ? currentProperty.price : null);

                const formatMil = (val: number) => {
                  if (val >= 1_000_000) {
                    const millionVal = (val / 1_000_000).toFixed(val % 1_000_000 === 0 ? 0 : 2);
                    if (language === "en") return `฿ ${millionVal}M`;
                    if (language === "cn") return `฿ ${millionVal}百万`;
                    if (language === "ru") return `฿ ${millionVal} млн`;
                    return `฿ ${millionVal} ล้าน`;
                  }
                  return `฿ ${val.toLocaleString("th-TH")}`;
                };

                const renderRentalUnit = (isDual = false) => {
                  if (language === "en") return "/mo";
                  if (language === "cn") return "/月";
                  if (language === "ru") return "/мес";
                  if (isDual) {
                    return (
                      <>
                        <span className="sm:hidden">/ด.</span>
                        <span className="hidden sm:inline">/เดือน</span>
                      </>
                    );
                  }
                  return "/เดือน";
                };

                if (rentVal && saleVal && (currentProperty.listing_type === "BOTH" || currentProperty.listing_type === "SALE_AND_RENT")) {
                  return (
                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 flex-wrap sm:flex-nowrap">
                      <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-amber-50/60 text-amber-600 text-xs sm:text-base font-bold border border-amber-200/80 shadow-2xs whitespace-nowrap">
                        ฿ {rentVal.toLocaleString("th-TH")}{renderRentalUnit(true)}
                      </span>
                      <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-emerald-50/60 text-emerald-800 text-xs sm:text-base font-bold border border-emerald-200/80 shadow-2xs whitespace-nowrap">
                        {formatMil(saleVal)}
                      </span>
                    </div>
                  );
                }

                if (rentVal && (currentProperty.listing_type === "RENT" || !saleVal)) {
                  return (
                    <span className="shrink-0 px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-amber-50/60 text-amber-600 text-sm sm:text-lg font-bold border border-amber-200/80 shadow-2xs whitespace-nowrap">
                      ฿ {rentVal.toLocaleString("th-TH")}{renderRentalUnit(false)}
                    </span>
                  );
                }

                if (saleVal || currentProperty.price) {
                  return (
                    <span className="shrink-0 px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-emerald-50/60 text-emerald-800 text-sm sm:text-lg font-bold border border-emerald-200/80 shadow-2xs whitespace-nowrap">
                      {formatMil(saleVal || currentProperty.price!)}
                    </span>
                  );
                }

                return (
                  <span className="text-xs font-bold text-amber-700 shrink-0">
                    {language === "en" ? "Contact" : "สอบถามราคา"}
                  </span>
                );
              })()}

              {/* Inline Specs Pills */}
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 font-semibold border-l border-slate-200 pl-3">
                {(currentProperty.bedrooms !== undefined && currentProperty.bedrooms !== null) && (
                  <div className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                    <Bed className="w-3.5 h-3.5 text-blue-600" />
                    <span>{currentProperty.bedrooms}</span>
                  </div>
                )}

                {(currentProperty.bathrooms !== undefined && currentProperty.bathrooms !== null) && (
                  <div className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                    <Bath className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{currentProperty.bathrooms}</span>
                  </div>
                )}

                {((currentProperty.usable_area || currentProperty.size_sqm) !== undefined && (currentProperty.usable_area || currentProperty.size_sqm) !== null) && (
                  <div className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                    <Maximize2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{currentProperty.usable_area || currentProperty.size_sqm} ㎡</span>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Action Button */}
            <Link
              prefetch={false}
              href={detailLink}
              className={cn(
                "inline-flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl text-white font-semibold text-[11px] sm:text-xs shadow-md transition-all shrink-0 active:scale-95 whitespace-nowrap",
                currentThemeConfig.ctaButton,
                currentThemeConfig.ctaShadow
              )}
            >
              <span>
                {language === "en"
                  ? "View"
                  : language === "cn"
                  ? "详情"
                  : language === "ru"
                  ? "Инфо"
                  : "ดูรายละเอียด"}
              </span>
              <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
