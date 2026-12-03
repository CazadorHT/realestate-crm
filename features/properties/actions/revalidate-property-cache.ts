import { revalidateTag, revalidatePath } from "next/cache";
import { purgeCloudflareCache } from "@/lib/cloudflare";
import { redis } from "@/lib/redis";
import { invalidateMapPinsMemoryCache } from "@/lib/services/map-pins-memory";
import { invalidateDashboardStatsCache } from "@/features/properties/queries/stats";
import { invalidateFilterMetadataCache } from "./filter-metadata";
import { invalidateDashboardMetricsCache } from "@/features/dashboard/queries/stats";
import { invalidateExecutiveAISummaryCache } from "@/features/dashboard/queries/executive-ai-summary-action";

/**
 * 🌐 Complete list of static public property listing pages across all 4 supported locales:
 * - Thai (root default): /
 * - English: /en
 * - Chinese: /zh
 * - Russian: /ru
 */
export const PROPERTY_PUBLIC_PATHS = [
  // Homepages
  "/",
  "/en",
  "/zh",
  "/ru",
  // Properties Main Hub
  "/properties",
  "/en/properties",
  "/zh/properties",
  "/ru/properties",
  // Interactive Map Explorer Hub
  "/map",
  "/en/map",
  "/zh/map",
  "/ru/map",
  // Projects Hub
  "/projects",
  "/en/projects",
  "/zh/projects",
  "/ru/projects",
  // Popular Areas Hub
  "/areas",
  "/en/areas",
  "/zh/areas",
  "/ru/areas",
  // Transit & Station Hub
  "/near-station",
  "/en/near-station",
  "/zh/near-station",
  "/ru/near-station",
  // Search Hub
  "/search",
  "/en/search",
  "/zh/search",
  "/ru/search",
  // Category Landing Pages
  "/properties/prime-cbd",
  "/en/properties/prime-cbd",
  "/zh/properties/prime-cbd",
  "/ru/properties/prime-cbd",
  "/properties/pet-friendly-condo",
  "/en/properties/pet-friendly-condo",
  "/zh/properties/pet-friendly-condo",
  "/ru/properties/pet-friendly-condo",
  "/properties/luxury-villa",
  "/en/properties/luxury-villa",
  "/zh/properties/luxury-villa",
  "/ru/properties/luxury-villa",
  "/properties/office-for-rent",
  "/en/properties/office-for-rent",
  "/zh/properties/office-for-rent",
  "/ru/properties/office-for-rent",
  // Public APIs (exclude heavy crawler feeds like /sitemap.xml & /api/syndication/feed/*
  // from per-edit purge so bots don't trigger 300-property DB rebuilds on every single save)
  "/api/public/properties",
  "/api/public/properties?limit=12",
  "/api/public/properties?limit=24",
  "/api/public/properties?limit=36",
  "/api/public/properties?limit=48",
  "/api/public/map-pins",
  "/api/public/search-suggestions",
];

export const PROPERTY_CACHE_TAGS = [
  "properties",
  "public-data",
  "public-properties",
  "property-facets",
  "dashboard-stats",
  "dashboard-charts",
  "dashboard-performance",
];

export interface PropertyCacheRevalidateOptions {
  slug?: string | null;
  oldSlug?: string | null;
  projectSlug?: string | null;
  oldProjectSlug?: string | null;
  purgeAll?: boolean;
}

function cleanPathSegment(segment?: string | null): string | null {
  if (!segment) return null;
  const trimmed = segment.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed) return null;
  try {
    return encodeURI(decodeURI(trimmed));
  } catch {
    return trimmed;
  }
}

/**
 * [S-Tier] Comprehensive Multilingual Cache Purge and Revalidation
 * Revalidates Next.js ISR, Data Cache tags, and Cloudflare CDN Edge Cache
 * for all supported languages (TH, EN, ZH, RU) simultaneously.
 */
export async function revalidatePropertyPublicCache(options?: PropertyCacheRevalidateOptions) {
  invalidateMapPinsMemoryCache();
  invalidateDashboardStatsCache();
  invalidateFilterMetadataCache();
  invalidateDashboardMetricsCache();
  invalidateExecutiveAISummaryCache();
  if (redis) {
    redis
      .del("vcc_ext_active_props_v6:all", "vcc_ext_match_props_v1")
      .catch((err) => console.warn("[Redis] Extension cache invalidation failed:", err));
  }
  const slug = cleanPathSegment(options?.slug);
  const oldSlug = cleanPathSegment(options?.oldSlug);
  const projectSlug = cleanPathSegment(options?.projectSlug);
  const oldProjectSlug = cleanPathSegment(options?.oldProjectSlug);

  // In production, coalesce rapid bursts of hub-path purges (e.g. bulk imports/edits) within 30s
  // while ALWAYS immediately purging the specific property/project slug paths below.
  let includeSharedHubPaths = true;
  if (process.env.NODE_ENV === "production" && !options?.purgeAll && redis) {
    try {
      const lockAcquired = await redis.set("vcc_bulk_hub_revalidate_lock_v1", "1", {
        nx: true,
        ex: 30,
      });
      if (!lockAcquired) {
        includeSharedHubPaths = false;
      }
    } catch {
      // Fail-open: purge hubs if Redis is unavailable
    }
  }

  const paths: string[] = includeSharedHubPaths ? [...PROPERTY_PUBLIC_PATHS] : [];

  if (slug) {
    paths.push(
      `/properties/${slug}`,
      `/en/properties/${slug}`,
      `/zh/properties/${slug}`,
      `/ru/properties/${slug}`
    );
  }

  if (oldSlug && oldSlug !== slug) {
    paths.push(
      `/properties/${oldSlug}`,
      `/en/properties/${oldSlug}`,
      `/zh/properties/${oldSlug}`,
      `/ru/properties/${oldSlug}`
    );
  }

  if (projectSlug) {
    paths.push(
      `/projects/${projectSlug}`,
      `/en/projects/${projectSlug}`,
      `/zh/projects/${projectSlug}`,
      `/ru/projects/${projectSlug}`
    );
  }

  if (oldProjectSlug && oldProjectSlug !== projectSlug) {
    paths.push(
      `/projects/${oldProjectSlug}`,
      `/en/projects/${oldProjectSlug}`,
      `/zh/projects/${oldProjectSlug}`,
      `/ru/projects/${oldProjectSlug}`
    );
  }

  // 1. Next.js On-Demand ISR Route Revalidation (deduplicate pathnames without query strings)
  const uniqueRoutePaths = Array.from(new Set(paths.map((p) => p.split("?")[0])));
  for (const p of uniqueRoutePaths) {
    try {
      revalidatePath(p);
    } catch {
      // Silent catch if outside Next.js request context (e.g., test or background worker)
    }
  }

  // 2. Next.js Unstable Data Cache Tags
  for (const tag of PROPERTY_CACHE_TAGS) {
    try {
      revalidateTag(tag, "max");
    } catch {
      // Silent catch
    }
  }

  if (projectSlug) {
    try {
      revalidateTag("projects", "max");
      revalidateTag("project-slugs", "max");
      revalidateTag(`project-${projectSlug}`, "max");
    } catch {
      // Silent catch
    }
  }

  if (oldProjectSlug && oldProjectSlug !== projectSlug) {
    try {
      revalidateTag(`project-${oldProjectSlug}`, "max");
    } catch {
      // Silent catch
    }
  }

  // 3. Purge Cloudflare Edge CDN Cache
  try {
    if (options?.purgeAll) {
      await purgeCloudflareCache();
    } else if (paths.length > 0) {
      await purgeCloudflareCache(paths);
    }
  } catch (error) {
    console.error("[Cloudflare] Edge cache purge failed:", error);
  }
}
