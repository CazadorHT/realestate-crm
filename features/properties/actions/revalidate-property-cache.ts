import { revalidateTag, revalidatePath } from "next/cache";
import { purgeCloudflareCache } from "@/lib/cloudflare";
import { redis } from "@/lib/redis";
import { inngest } from "@/lib/inngest/client";
import { invalidateMapPinsMemoryCache } from "@/lib/services/map-pins-memory";
import { invalidateDashboardStatsCache } from "@/features/properties/queries/stats";
import { invalidateFilterMetadataCache } from "./filter-metadata";
import { invalidateAgeCountsCache } from "@/features/properties/queries/table";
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
  // Short-Term Rental SEO Hub
  "/properties/short-term-rent",
  "/en/properties/short-term-rent",
  "/zh/properties/short-term-rent",
  "/ru/properties/short-term-rent",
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

export const PROPERTY_DASHBOARD_CACHE_TAGS = [
  "dashboard-stats",
  "dashboard-charts",
  "dashboard-performance",
];

// Hub tags invalidated via Inngest 3m debounce on normal CRUD.
// Intentionally excludes "public-data" so saving 1 property never wipes blogs, services,
// agent profiles, partners, provinces, or transit station caches across the whole site.
export const PROPERTY_HUB_CACHE_TAGS = [
  "properties",
  "public-properties",
  "property-facets",
  "stations",
  "transit-lines",
  "station-slugs",
];

export const PROPERTY_CACHE_TAGS = [
  ...PROPERTY_HUB_CACHE_TAGS,
  ...PROPERTY_DASHBOARD_CACHE_TAGS,
];

export interface PropertyCacheRevalidateOptions {
  slug?: string | null;
  oldSlug?: string | null;
  projectId?: string | null;
  oldProjectId?: string | null;
  projectSlug?: string | null;
  oldProjectSlug?: string | null;
  tenantId?: string | null;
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
 * [S-Tier] Two-Tier Multilingual Cache Purge & Revalidation
 * - Tier 1 (Immediate): Revalidates the mutated property/project pages (TH/EN/ZH/RU)
 *   and CRM dashboard stats so editors see their change right away.
 * - Tier 2 (Debounced 3m via Inngest): Coalesces rapid CRUD bursts into a single
 *   hub purge (50+ listing/category/map/API paths + hub tags + Extension Redis + Cloudflare CDN)
 *   to prevent PostgREST egress spikes and Vercel ISR Write storms.
 */
export async function revalidatePropertyPublicCache(options?: PropertyCacheRevalidateOptions) {
  invalidateDashboardStatsCache();
  invalidateFilterMetadataCache();
  invalidateAgeCountsCache();
  invalidateDashboardMetricsCache();
  invalidateExecutiveAISummaryCache();

  const redisKeysToDelete = [
    "vcc_ext_active_props_v6:all",
    "vcc_ext_match_props_v1",
    "vcc_ext_match_props_v2",
    "vcc_active_props_lead_match_v1",
    "vcc_active_props_lead_match_v2:all",
  ];
  if (options?.tenantId) {
    redisKeysToDelete.push(`vcc_active_props_lead_match_v2:${options.tenantId}`);
  }

  const slug = cleanPathSegment(options?.slug);
  const oldSlug = cleanPathSegment(options?.oldSlug);
  const rawSlug = options?.slug?.trim().replace(/^\/+|\/+$/g, "") || null;
  const rawOldSlug = options?.oldSlug?.trim().replace(/^\/+|\/+$/g, "") || null;
  const projectId = options?.projectId?.trim() || null;
  const oldProjectId = options?.oldProjectId?.trim() || null;
  const projectSlug = cleanPathSegment(options?.projectSlug);
  const oldProjectSlug = cleanPathSegment(options?.oldProjectSlug);
  const rawProjectSlug = options?.projectSlug?.trim().replace(/^\/+|\/+$/g, "") || null;
  const rawOldProjectSlug = options?.oldProjectSlug?.trim().replace(/^\/+|\/+$/g, "") || null;

  const entityPaths: string[] = [];

  if (slug) {
    entityPaths.push(
      `/properties/${slug}`,
      `/en/properties/${slug}`,
      `/zh/properties/${slug}`,
      `/ru/properties/${slug}`
    );
  }

  if (oldSlug && oldSlug !== slug) {
    entityPaths.push(
      `/properties/${oldSlug}`,
      `/en/properties/${oldSlug}`,
      `/zh/properties/${oldSlug}`,
      `/ru/properties/${oldSlug}`
    );
  }

  if (projectSlug) {
    entityPaths.push(
      `/projects/${projectSlug}`,
      `/en/projects/${projectSlug}`,
      `/zh/projects/${projectSlug}`,
      `/ru/projects/${projectSlug}`
    );
  }

  if (oldProjectSlug && oldProjectSlug !== projectSlug) {
    entityPaths.push(
      `/projects/${oldProjectSlug}`,
      `/en/projects/${oldProjectSlug}`,
      `/zh/projects/${oldProjectSlug}`,
      `/ru/projects/${oldProjectSlug}`
    );
  }

  // Tier 1 (Immediate): Revalidate dashboard tags + mutated entity pages/tags
  for (const tag of PROPERTY_DASHBOARD_CACHE_TAGS) {
    try {
      revalidateTag(tag, "max");
    } catch {
      // Silent catch outside Next.js request context
    }
  }

  // Immediately invalidate per-property `getPublicPropertyDetail` Data Cache tags
  // (both raw/decoded and URI-encoded variants for Thai/Unicode slugs)
  const propertyDetailTags = Array.from(
    new Set(
      [rawSlug, slug, rawOldSlug, oldSlug]
        .filter((s): s is string => Boolean(s))
        .map((s) => `property-${s}`)
    )
  );
  for (const tag of propertyDetailTags) {
    try {
      revalidateTag(tag, "max");
    } catch {
      // Silent catch outside Next.js request context
    }
  }

  if (projectSlug || projectId) {
    // Surgical invalidation: refresh ONLY the mutated project detail page & project-scoped APIs immediately;
    // avoid nuking global "projects" tag (which wipes all 299 project caches + search suggestions + bootstrap) on every property save.
    const projectTags = Array.from(
      new Set([
        ...[rawProjectSlug, projectSlug].filter((s): s is string => Boolean(s)).map((s) => `project-${s}`),
        ...(projectId ? [`project-id-${projectId}`] : []),
      ])
    );
    for (const tag of projectTags) {
      try {
        revalidateTag(tag, "max");
      } catch {
        // Silent catch
      }
    }
  }

  if ((oldProjectSlug && oldProjectSlug !== projectSlug) || (oldProjectId && oldProjectId !== projectId)) {
    const oldProjectTags = Array.from(
      new Set([
        ...(oldProjectSlug && oldProjectSlug !== projectSlug
          ? [rawOldProjectSlug, oldProjectSlug].filter((s): s is string => Boolean(s)).map((s) => `project-${s}`)
          : []),
        ...(oldProjectId && oldProjectId !== projectId ? [`project-id-${oldProjectId}`] : []),
      ])
    );
    for (const tag of oldProjectTags) {
      try {
        revalidateTag(tag, "max");
      } catch {
        // Silent catch
      }
    }
  }

  for (const p of Array.from(new Set(entityPaths))) {
    try {
      revalidatePath(p);
    } catch {
      // Silent catch
    }
  }

  // Full manual admin purge: run everything synchronously (including "public-data" & full zone purge)
  if (options?.purgeAll) {
    invalidateMapPinsMemoryCache();
    if (redis) {
      redis
        .del(...redisKeysToDelete)
        .catch((err) => console.warn("[Redis] Extension cache invalidation failed:", err));
    }
    const allRoutePaths = Array.from(
      new Set([...PROPERTY_PUBLIC_PATHS, ...entityPaths].map((p) => p.split("?")[0]))
    );
    for (const p of allRoutePaths) {
      try {
        revalidatePath(p);
      } catch {
        // Silent catch
      }
    }
    for (const tag of [...PROPERTY_HUB_CACHE_TAGS, "property-detail", "project-detail", "station-detail", "area-detail", "similar-properties", "projects", "public-data"]) {
      try {
        revalidateTag(tag, "max");
      } catch {
        // Silent catch
      }
    }
    try {
      await purgeCloudflareCache();
    } catch (error) {
      console.error("[Cloudflare] Full edge cache purge failed:", error);
    }
    return;
  }

  // Purge mutated entity URLs on Cloudflare immediately so the editor sees fresh pages right away
  if (entityPaths.length > 0) {
    purgeCloudflareCache(entityPaths).catch((error) =>
      console.error("[Cloudflare] Entity cache purge failed:", error)
    );
  }

  // Surgical tag scoping:
  // - Single-property edits already invalidated `property-<slug>` and `project-<projectSlug>` immediately in Tier 1.
  // - Project-level CRUD (projectSlug without property slug) also refreshes "projects" & "project-slugs" in Tier 2.
  // - Bulk mutations (no specific slug/projectSlug) refresh all detail caches cleanly.
  const isBulkMutation = !slug && !oldSlug && !projectSlug && !oldProjectSlug && !projectId && !oldProjectId;
  const isProjectMutation = !slug && !oldSlug && Boolean(projectSlug || oldProjectSlug || projectId || oldProjectId);
  const tier2Tags = isBulkMutation
    ? [...PROPERTY_HUB_CACHE_TAGS, "property-detail", "project-detail", "station-detail", "area-detail", "similar-properties", "projects", "project-slugs"]
    : isProjectMutation
      ? [...PROPERTY_HUB_CACHE_TAGS, "projects", "project-slugs"]
      : [...PROPERTY_HUB_CACHE_TAGS];

  // Tier 2 (Debounced 10m via Inngest): Coalesce hub paths, hub tags, map-pins, Redis & Cloudflare
  let queuedToInngest = false;
  if (process.env.INNGEST_EVENT_KEY || process.env.NODE_ENV === "production") {
    try {
      await inngest.send({
        name: "cache.purge.requested",
        data: {
          paths: [...PROPERTY_PUBLIC_PATHS],
          tags: tier2Tags,
          redisKeys: redisKeysToDelete,
          reason: slug ? `property_crud:${slug}` : "property_crud_batch",
        },
      });
      queuedToInngest = true;
    } catch (err) {
      console.warn("[Inngest] Debounced hub cache purge enqueue failed, falling back to sync:", err);
    }
  }

  // Graceful fallback (local dev or Inngest unavailable): run hub purge synchronously without "public-data"
  if (!queuedToInngest) {
    invalidateMapPinsMemoryCache();
    if (redis) {
      redis
        .del(...redisKeysToDelete)
        .catch((err) => console.warn("[Redis] Extension cache invalidation failed:", err));
    }
    const hubRoutePaths = Array.from(
      new Set(PROPERTY_PUBLIC_PATHS.map((p) => p.split("?")[0]))
    );
    for (const p of hubRoutePaths) {
      try {
        revalidatePath(p);
      } catch {
        // Silent catch
      }
    }
    for (const tag of tier2Tags) {
      try {
        revalidateTag(tag, "max");
      } catch {
        // Silent catch
      }
    }
    try {
      await purgeCloudflareCache([...PROPERTY_PUBLIC_PATHS]);
    } catch (error) {
      console.error("[Cloudflare] Fallback hub cache purge failed:", error);
    }
  }
}
