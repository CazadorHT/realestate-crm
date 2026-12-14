import { SameProjectPropertiesClient } from "./SameProjectPropertiesClient";
import { fetchPublicPropertiesUncached } from "@/lib/services/properties";
import { slimPropertyForCard } from "@/lib/utils/slim-property-card";
import { unstable_cache } from "next/cache";

interface SameProjectPropertiesSectionProps {
  currentPropertyId: string;
  projectId?: string | null;
  projectName?: string | null;
  projectNameEn?: string | null;
  projectSlug?: string | null;
  propertyType?: string | null;
  limit?: number;
  compareData?: {
    price: number | null;
    size: number | null;
    date: string | null;
  };
}

/**
 * Shared project-level cache (keyed ONLY by projectId — never by currentPropertyId)
 * so all sibling units in the same condo/estate share 1 Data Cache entry and 1 DB query.
 * Intentionally omits global `"properties"` tag so editing an unrelated property never
 * invalidates all 1,688+ property detail ISR pages on Vercel; still refreshes immediately
 * when a unit in THIS project changes via `project-<projectSlug>` or bulk `"property-detail"`.
 */
const getCachedProjectPropertiesPool = (
  projectId: string,
  projectSlug?: string | null,
  poolSize: number = 8
) => {
  const tags = Array.from(
    new Set([
      "property-detail",
      `project-id-${projectId}`,
      ...(projectSlug ? [`project-${projectSlug}`] : []),
    ])
  );

  return unstable_cache(
    async () => {
      const { properties } = await fetchPublicPropertiesUncached({
        projectId,
        limit: poolSize,
        includeFacets: false,
      });

      return (properties || []).map(slimPropertyForCard);
    },
    ["same-project-properties-v4", projectId, String(poolSize)],
    { revalidate: 86400, tags }
  )();
};

/**
 * [S-Tier] Hardened Same Project Properties Section
 * Displays sibling units located in the exact same development/condo/housing estate.
 */
export async function SameProjectPropertiesSection({
  currentPropertyId,
  projectId,
  projectName,
  projectNameEn,
  projectSlug,
  propertyType,
  limit = 4,
  compareData,
}: SameProjectPropertiesSectionProps) {
  if (!projectId) return null;

  let properties: any[] = [];
  try {
    const poolSize = Math.max(limit + 4, 8);
    const pool = await getCachedProjectPropertiesPool(
      projectId,
      projectSlug,
      poolSize
    );
    properties = (pool || [])
      .filter((p: any) => p.id !== currentPropertyId)
      .slice(0, limit);
  } catch (err) {
    console.warn("Error loading same project properties section:", err);
    return null;
  }

  if (!properties || properties.length === 0) {
    return null;
  }

  return (
    <SameProjectPropertiesClient
      properties={properties}
      projectName={projectName}
      projectNameEn={projectNameEn}
      projectSlug={projectSlug}
      propertyType={propertyType}
      compareData={compareData}
    />
  );
}
