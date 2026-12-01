import { createClient } from "@/lib/supabase/client";

export type FeatureLookupItem = {
  id: string;
  name: string;
  name_en?: string | null;
};

const AIR_CONDITIONING_NAMES_TH = new Set(["เครื่องปรับอากาศ", "แอร์"]);
const AIR_CONDITIONING_NAMES_EN = new Set(["air conditioning", "air conditioner"]);

const FULLY_FURNISHED_NAMES_TH = new Set([
  "เฟอร์ครบ",
  "เฟอร์ฯ ครบ",
  "เฟอร์นิเจอร์ครบ",
  "เฟอร์นิเจอร์",
]);
const FULLY_FURNISHED_NAMES_EN = new Set(["fully furnished"]);

/**
 * Finds the Step 5 feature IDs for Air Conditioning ("เครื่องปรับอากาศ")
 * and Fully Furnished ("เฟอร์ครบ") so they stay checked when Step 2's
 * `is_fully_furnished` flag is enabled.
 */
export function findFurnishedSyncedFeatureIds(
  features: readonly FeatureLookupItem[],
): string[] {
  return features
    .filter((feature) => {
      const nameTh = (feature.name || "").trim().toLowerCase();
      const nameEn = (feature.name_en || "").trim().toLowerCase();

      const isAirConditioning =
        AIR_CONDITIONING_NAMES_TH.has(nameTh) ||
        AIR_CONDITIONING_NAMES_EN.has(nameEn);

      const isFullyFurnished =
        FULLY_FURNISHED_NAMES_TH.has(nameTh) ||
        FULLY_FURNISHED_NAMES_EN.has(nameEn);

      return isAirConditioning || isFullyFurnished;
    })
    .map((feature) => feature.id);
}

/**
 * Merges required feature IDs into the current selection without duplicates.
 */
export function mergeFeatureIds(
  existingIds: readonly string[] | undefined,
  requiredIds: readonly string[],
): { nextIds: string[]; changed: boolean } {
  const current = existingIds || [];
  const nextSet = new Set(current);
  let changed = false;

  for (const id of requiredIds) {
    if (!nextSet.has(id)) {
      nextSet.add(id);
      changed = true;
    }
  }

  return {
    nextIds: changed ? Array.from(nextSet) : [...current],
    changed,
  };
}

let cachedSyncedFeatureIdsPromise: Promise<string[]> | null = null;

/**
 * Fetches and caches the IDs of Air Conditioning & Fully Furnished features
 * from the `features` table.
 */
export async function fetchFurnishedSyncedFeatureIds(): Promise<string[]> {
  if (!cachedSyncedFeatureIdsPromise) {
    cachedSyncedFeatureIdsPromise = (async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("features")
        .select("id, name, name_en");

      if (error) {
        throw error;
      }

      return findFurnishedSyncedFeatureIds(data || []);
    })().catch((err) => {
      cachedSyncedFeatureIdsPromise = null;
      console.error("Failed to fetch furnished-synced feature IDs:", err);
      return [];
    });
  }

  const ids = await cachedSyncedFeatureIdsPromise;
  if (ids.length === 0) {
    cachedSyncedFeatureIdsPromise = null;
  }
  return ids;
}
