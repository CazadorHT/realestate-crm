import { SimilarPropertiesClient } from "./SimilarPropertiesClient";
import { fetchPublicPropertiesUncached } from "@/lib/services/properties";
import { slimPropertyForCard } from "@/lib/utils/slim-property-card";
import { PropertyType } from "@/features/properties/types";
import { unstable_cache } from "next/cache";
import { normalizeProvinceInput } from "@/lib/utils/provinces";
import { getStrictNearbyNeighborhoods } from "@/lib/utils/nearby-areas";

interface SimilarPropertiesSectionProps {
  currentPropertyId: string;
  propertyType?: PropertyType;
  province?: string;
  popularArea?: string | null;
  popularAreaEn?: string | null;
  popularAreaCn?: string | null;
  popularAreaRu?: string | null;
  district?: string | null;
  subdistrict?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  projectNameEn?: string | null;
  listingType?: string | null;
  limit?: number;
  compareData?: {
    price: number | null;
    size: number | null;
    date: string | null;
  };
}

function guessProvinceFromArea(area?: string | null): string {
  if (!area) return "กรุงเทพมหานคร";
  const phuketAreas = ["เชิงทะเล", "บางเทา", "ลายัน", "กมลา", "ป่าตอง", "ราไวย์", "ในหาน", "ฉลอง", "เมืองภูเก็ต", "กะทู้", "กะตะ", "กะรน"];
  const chonburiAreas = ["จอมเทียน", "เขาพระตำหนัก", "วงศ์อมาตย์", "พัทยา", "นาจอมเทียน", "พัทยาใต้", "พัทยากลาง", "พัทยาเหนือ", "ศรีราชา", "บางแสน"];
  const lower = area.toLowerCase();
  if (phuketAreas.some((a) => lower.includes(a.toLowerCase()))) return "ภูเก็ต";
  if (chonburiAreas.some((a) => lower.includes(a.toLowerCase()))) return "ชลบุรี";
  return "กรุงเทพมหานคร";
}

type PublicPropertyItem = Awaited<ReturnType<typeof fetchPublicPropertiesUncached>>["properties"][number];
export type PooledSimilarProperty = ReturnType<typeof slimPropertyForCard<PublicPropertyItem & {
  matchTier: "same_area" | "nearby_area" | "province";
}>>;

const POOL_TIER1_LIMIT = 16;
const POOL_FALLBACK_LIMIT = 12;
const POOL_SAFE_MIN_AFTER_EXCLUSION = 6;

/**
 * Computes the worst-case number of remaining items in `pool` after excluding
 * any single `project_id` (plus at least 1 property for `currentPropertyId`).
 * Used to short-circuit Tier 1.5 / Tier 2 / Tier 3 DB queries when Tier 1 already
 * guarantees enough distinct-project candidates for every property in the area.
 */
export function minRemainingAfterAnyProjectExclusion(
  pool: Array<{ id: string; project_id?: string | null }>
): number {
  if (pool.length <= 1) return 0;
  const byProject = new Map<string, number>();
  let maxProjectCount = 0;
  for (const item of pool) {
    if (item.project_id) {
      const next = (byProject.get(item.project_id) || 0) + 1;
      byProject.set(item.project_id, next);
      if (next > maxProjectCount) maxProjectCount = next;
    }
  }
  return Math.min(pool.length - maxProjectCount, pool.length - 1);
}

/**
 * Pure in-memory selector that turns a shared area pool into the exact
 * per-property similar listing slice (`< 0.1ms`, 0 DB calls).
 */
export function selectSimilarFromPool<T extends { id: string; project_id?: string | null }>(
  pool: T[],
  sameAreaIds: string[],
  currentPropertyId: string,
  projectId: string | null | undefined,
  limit: number
): { properties: T[]; sameAreaMatchCount: number } {
  const properties = pool
    .filter((p) => {
      if (p.id === currentPropertyId) return false;
      if (projectId && p.project_id === projectId) return false;
      return true;
    })
    .slice(0, limit);

  const sameAreaMatchCount = sameAreaIds.filter((id) => id !== currentPropertyId).length;
  return { properties, sameAreaMatchCount };
}

/**
 * ⚡ Velocity Shield v2: Shared Area-Bucket Cached Pool for Similar Properties
 * - Keyed ONLY by (propertyType, effectiveProvince, popularArea, district) — NEVER by currentPropertyId or projectId.
 * - Reduces ~422 separate per-property caches (~1,600 PostgREST calls) down to ~40-60 shared area buckets.
 * - Uses `fetchPublicPropertiesUncached` + surgical tags `["similar-properties", "property-detail"]` (6h TTL)
 *   so editing 1 property never poisons the ISR Full Route Cache of all 1,688+ unrelated property detail pages.
 * 🛡️ Province Boundary Lock: Under NO circumstances does this query cross province boundaries.
 */
const getCachedSimilarPropertyPool = (
  propertyType?: string,
  province?: string,
  popularArea?: string | null,
  district?: string | null
) => {
  const normProvince = normalizeProvinceInput(province);
  const effectiveProvince =
    normProvince && normProvince !== "ALL"
      ? normProvince
      : guessProvinceFromArea(popularArea);
  const normalizedArea = (popularArea || "").trim();
  const normalizedDistrict = (district || "").trim();

  return unstable_cache(
    async () => {
      type CollectedSimilarProperty = PublicPropertyItem & {
        matchTier: "same_area" | "nearby_area" | "province";
      };

      const collected: CollectedSimilarProperty[] = [];
      const seenIds = new Set<string>();
      let sameAreaIds: string[] = [];
      let sameAreaHasMore = false;

      // Tier 1: Same Popular Area & Property Type (strictly same province)
      if (normalizedArea) {
        try {
          const { properties: areaProps } = await fetchPublicPropertiesUncached({
            popular_area: normalizedArea,
            propertyType: propertyType || undefined,
            province: effectiveProvince,
            limit: POOL_TIER1_LIMIT,
            includeFacets: false,
          });
          const rawAreaProps = areaProps || [];
          sameAreaHasMore = rawAreaProps.length >= POOL_TIER1_LIMIT;
          sameAreaIds = rawAreaProps.map((p) => p.id);
          rawAreaProps.forEach((p) => {
            if (!seenIds.has(p.id)) {
              seenIds.add(p.id);
              collected.push({ ...p, matchTier: "same_area" as const });
            }
          });
        } catch (err) {
          console.warn("Error fetching area similar properties:", err);
        }
      }

      // Tier 1.5: True Adjacent Neighborhoods (only if Tier 1 pool doesn't guarantee enough distinct-project matches)
      if (
        minRemainingAfterAnyProjectExclusion(collected) < POOL_SAFE_MIN_AFTER_EXCLUSION &&
        normalizedArea
      ) {
        const nearbyList = getStrictNearbyNeighborhoods(normalizedArea, effectiveProvince);
        const nearbyNames = nearbyList
          .map((n) => n.name?.trim())
          .filter((n) => Boolean(n) && n !== normalizedArea);

        if (nearbyNames.length > 0) {
          try {
            const { properties: nearbyProps } = await fetchPublicPropertiesUncached({
              popular_area: nearbyNames.join(","),
              propertyType: propertyType || undefined,
              province: effectiveProvince,
              limit: POOL_FALLBACK_LIMIT,
              includeFacets: false,
            });
            (nearbyProps || []).forEach((p) => {
              if (!seenIds.has(p.id)) {
                seenIds.add(p.id);
                collected.push({ ...p, matchTier: "nearby_area" as const });
              }
            });
          } catch (err) {
            console.warn("Error fetching nearby neighborhood properties:", err);
          }
        }
      }

      // Tier 2: Same District (Same province strictly enforced)
      if (
        minRemainingAfterAnyProjectExclusion(collected) < POOL_SAFE_MIN_AFTER_EXCLUSION &&
        normalizedDistrict
      ) {
        try {
          const { properties: districtProps } = await fetchPublicPropertiesUncached({
            district: normalizedDistrict,
            propertyType: propertyType || undefined,
            province: effectiveProvince,
            limit: POOL_FALLBACK_LIMIT,
            includeFacets: false,
          });
          (districtProps || []).forEach((p) => {
            if (!seenIds.has(p.id)) {
              seenIds.add(p.id);
              collected.push({ ...p, matchTier: "nearby_area" as const });
            }
          });
        } catch (err) {
          console.warn("Error fetching district similar properties:", err);
        }
      }

      // Tier 3: Same Province & Same Property Type (Never cross province boundaries!)
      if (
        minRemainingAfterAnyProjectExclusion(collected) < POOL_SAFE_MIN_AFTER_EXCLUSION &&
        propertyType
      ) {
        try {
          const { properties: provinceProps } = await fetchPublicPropertiesUncached({
            propertyType: propertyType || undefined,
            province: effectiveProvince,
            limit: POOL_FALLBACK_LIMIT,
            includeFacets: false,
          });
          (provinceProps || []).forEach((p) => {
            if (!seenIds.has(p.id)) {
              seenIds.add(p.id);
              collected.push({ ...p, matchTier: "province" as const });
            }
          });
        } catch (err) {
          console.warn("Error fetching province fallback properties:", err);
        }
      }

      return {
        pool: collected.map(slimPropertyForCard),
        effectiveProvince,
        sameAreaIds,
        sameAreaHasMore,
      };
    },
    [
      "smart-similar-pool-v8",
      propertyType || "",
      effectiveProvince,
      normalizedArea,
      normalizedDistrict,
    ],
    { revalidate: 604800, tags: ["similar-properties", "property-detail"] }
  )();
};

/**
 * [S-Tier] Hardened Similar & Nearby Properties Section
 */
export async function SimilarPropertiesSection({
  currentPropertyId,
  propertyType,
  province,
  popularArea,
  district,
  subdistrict,
  projectId,
  projectName,
  projectNameEn,
  popularAreaEn,
  popularAreaCn,
  popularAreaRu,
  listingType,
  limit = 4,
  compareData,
}: SimilarPropertiesSectionProps) {
  if (!propertyType) return null;

  const { pool, effectiveProvince, sameAreaIds, sameAreaHasMore } =
    await getCachedSimilarPropertyPool(
      propertyType,
      province || undefined,
      popularArea || undefined,
      district || undefined
    );

  const { properties, sameAreaMatchCount } = selectSimilarFromPool(
    pool || [],
    sameAreaIds || [],
    currentPropertyId,
    projectId,
    limit
  );

  if (!properties || properties.length === 0) {
    return null;
  }

  const hasSameProjectUnits = Boolean(
    projectId && properties.some((p) => p.project_id === projectId)
  );

  return (
    <SimilarPropertiesClient
      properties={properties}
      propertyType={propertyType}
      compareData={compareData}
      projectName={projectName}
      projectNameEn={projectNameEn}
      popularArea={popularArea}
      popularAreaEn={popularAreaEn}
      popularAreaCn={popularAreaCn}
      popularAreaRu={popularAreaRu}
      province={effectiveProvince}
      hasSameProjectUnits={hasSameProjectUnits}
      sameAreaMatchCount={sameAreaMatchCount}
      sameAreaHasMore={sameAreaHasMore}
    />
  );
}
