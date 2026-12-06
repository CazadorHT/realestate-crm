"use server";

import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/server";
import { requireAuthContext, assertStaff } from "@/lib/authz";

export interface CrmSearchSuggestion {
  id: string;
  projectId?: string;
  type: "project" | "area";
  th: string;
  en: string;
  slug?: string;
}

const fetchCachedCrmSuggestions = unstable_cache(
  async (): Promise<CrmSearchSuggestion[]> => {
    const supabase = createPublicClient();

    const [projectsRes, areasRes] = await Promise.all([
      supabase
        .from("projects")
        .select("id, name, slug")
        .order("sort_order", { ascending: true })
        .limit(2000),
      supabase
        .from("popular_areas")
        .select("name, name_en")
        .limit(300),
    ]);

    if (projectsRes.error) {
      throw new Error(`Failed to fetch projects: ${projectsRes.error.message}`);
    }

    const items: CrmSearchSuggestion[] = [];
    const seenProjects = new Set<string>();

    for (const p of projectsRes.data || []) {
      const nameObj = (p as any).name;
      let th = "";
      let en = "";
      if (typeof nameObj === "string") {
        th = nameObj.trim();
        en = nameObj.trim();
      } else if (nameObj && typeof nameObj === "object") {
        th = String(nameObj.th || "").trim();
        en = String(nameObj.en || "").trim();
      }
      if (!th && !en) continue;

      const dedupKey = `${th.toLowerCase()}::${en.toLowerCase()}`;
      if (seenProjects.has(dedupKey)) continue;
      seenProjects.add(dedupKey);

      items.push({
        id: `proj:${(p as any).id}`,
        projectId: String((p as any).id),
        type: "project",
        th: th || en,
        en: en || th,
        slug: String((p as any).slug || "").trim() || undefined,
      });
    }

    const seenAreas = new Set<string>();
    for (const a of areasRes.data || []) {
      const th = String((a as any).name || "").trim();
      const en = String((a as any).name_en || "").trim();
      if (!th && !en) continue;

      const dedupKey = `${th.toLowerCase()}::${en.toLowerCase()}`;
      if (seenAreas.has(dedupKey)) continue;
      seenAreas.add(dedupKey);

      items.push({
        id: `area:${th || en}`,
        type: "area",
        th: th || en,
        en: en || th,
      });
    }

    return items;
  },
  ["crm-search-suggestions-v1"],
  { revalidate: 900, tags: ["projects", "popular-areas"] },
);

/**
 * Returns all CRM projects (TH + EN + projectId) and popular areas for instant
 * client-side autocomplete in `/protected/properties`.
 * Backed by Next.js `unstable_cache` (15 min TTL) to minimize Supabase egress across cold starts.
 */
export async function getCrmSearchSuggestionsAction(): Promise<CrmSearchSuggestion[]> {
  const { role } = await requireAuthContext();
  assertStaff(role);

  try {
    return await fetchCachedCrmSuggestions();
  } catch (err) {
    console.error("[getCrmSearchSuggestionsAction] Error:", err);
    return [];
  }
}
