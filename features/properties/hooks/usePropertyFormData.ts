import * as React from "react";
import type { UseFormReturn } from "react-hook-form";
import type { PropertyFormValues } from "@/features/properties/schema";
import { getPopularAreasAction } from "@/features/properties/actions";
import { POPULAR_AREAS } from "@/features/properties/labels";
import {
  fetchFurnishedSyncedFeatureIds,
  mergeFeatureIds,
} from "@/features/properties/property-form/utils/furnished-feature-sync";
import {
  fetchWithClientCache,
  invalidateCachedPrefix,
} from "@/lib/client-ttl-cache";

const POPULAR_AREAS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes cross-tab cache

export function usePropertyFormData(
  mode: "create" | "edit",
  defaultValuesId: string | undefined,
  form: UseFormReturn<PropertyFormValues>,
) {
  const [owners, setOwners] = React.useState<
    { id: string; full_name: string; phone: string | null }[]
  >([]);
  const [agents, setAgents] = React.useState<
    {
      id: string;
      full_name: string | null;
      phone: string | null;
      avatar_url?: string | null;
    }[]
  >([]);
  const [popularAreas, setPopularAreas] = React.useState<string[]>([]);
  const [showAllOwners, setShowAllOwners] = React.useState(false);
  const [branches, setBranches] = React.useState<{ id: string; name: any }[]>([]);

  const province = form.watch("province");

  const fetchOwners = async (showAll: boolean, includeOwnerId?: string | null) => {
    try {
      const { getOwnersAction } = await import("@/features/owners/actions");
      const ownersData = await getOwnersAction(showAll, includeOwnerId);
      setOwners(ownersData);
      return ownersData;
    } catch (error) {
      console.error("Error fetching owners:", error);
      return [];
    }
  };

  const fetchPopularAreas = React.useCallback(
    async (selectedProvince?: string, forceRefresh = false) => {
      try {
        const cacheKey = `popular_areas:${(selectedProvince || "ALL").trim()}`;
        const areasData = await fetchWithClientCache(
          cacheKey,
          POPULAR_AREAS_CACHE_TTL_MS,
          async () =>
            (await getPopularAreasAction({
              onlyActive: false,
              province: selectedProvince,
            })) as string[],
          {
            forceRefresh,
            shouldCache: (list) => Array.isArray(list) && list.length > 0,
          },
        );
        setPopularAreas(areasData);
        return areasData;
      } catch (error) {
        console.error("Error fetching popular areas:", error);
        return [];
      }
    },
    [],
  );

  const refreshPopularAreas = React.useCallback(
    async (selectedProvince?: string) => {
      invalidateCachedPrefix("popular_areas:");
      return fetchPopularAreas(selectedProvince, true);
    },
    [fetchPopularAreas],
  );

  React.useEffect(() => {
    async function loadData() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();

        // Load branches
        const { data: branchesData } = await supabase
          .from("branches_v3")
          .select("id, name")
          .eq("is_active", true);
        if (branchesData) {
          setBranches(branchesData);
          if (mode === "create" && !form.getValues("branch_id") && branchesData.length > 0) {
            form.setValue("branch_id", branchesData[0].id, { shouldValidate: true });
          }
        }

        // Load owners (ensure currently selected owner is always included)
        await fetchOwners(showAllOwners, form.getValues("owner_id") || undefined);

        // Load agents
        const { data: agentsData } = await supabase
          .from("profiles")
          .select("id, full_name, phone, avatar_url")
          .order("full_name");

        if (agentsData) {
          setAgents(agentsData);
        }

        // Default agent to logged in user on create mode
        if (mode === "create") {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const currentAgentIds = form.getValues("agent_ids") || [];
            if (currentAgentIds.length === 0) {
              form.setValue("agent_ids", [user.id], { shouldDirty: true });
              form.setValue("assigned_to", user.id, { shouldDirty: true });
            }
          }
        }

        // If edit mode, load assigned agents
        if (mode === "edit" && defaultValuesId) {
          const { data: rels } = await supabase
            .from("property_agents")
            .select("agent_id")
            .eq("property_id", defaultValuesId);

          if (rels && rels.length > 0) {
            const ids = rels.map((r) => r.agent_id);
            form.setValue("agent_ids", ids);
          }
        }
      } catch (error) {
        console.error("Error loading data:", error);
      }
    }

    loadData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, defaultValuesId, showAllOwners]);

  // Fetch popular areas once for initial province and whenever province changes (cross-tab cached)
  React.useEffect(() => {
    fetchPopularAreas(province || undefined);
  }, [province, fetchPopularAreas]);

  // Fetch Features on Edit Mode
  React.useEffect(() => {
    async function loadFeatures() {
      if (mode === "edit" && defaultValuesId) {
        try {
          const { createClient } = await import("@/lib/supabase/client");
          const supabase = createClient();
          const { data: featuresData } = await supabase
            .from("property_features")
            .select("feature_id")
            .eq("property_id", defaultValuesId);

          const loadedIds = (featuresData || []).map((f) => f.feature_id);
          let nextIds = loadedIds;

          if (form.getValues("is_fully_furnished")) {
            const requiredIds = await fetchFurnishedSyncedFeatureIds();
            nextIds = mergeFeatureIds(loadedIds, requiredIds).nextIds;
          }

          if (nextIds.length > 0) {
            form.setValue("feature_ids", nextIds);
          }
        } catch (err) {
          console.error("Error loading features:", err);
        }
      }
    }
    loadFeatures();
  }, [mode, defaultValuesId, form]);

  return {
    owners,
    agents,
    popularAreas,
    branches,
    showAllOwners,
    setShowAllOwners,
    refreshPopularAreas,
    refreshOwners: async (includeOwnerId?: string) => {
      return fetchOwners(
        showAllOwners,
        includeOwnerId || form.getValues("owner_id") || undefined,
      );
    },
  };
}
