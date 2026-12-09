import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTransitStationsAction } from "@/features/properties/actions/fetch-master-data";
import type { GeoDictEntry } from "@/app/api/extension/polish-property/seo-title-guard";

export const getCachedGeoDictionary = unstable_cache(
  async (): Promise<GeoDictEntry[]> => {
    const supabase = createAdminClient();
    const [rawStations, areasRes, projectsRes] = await Promise.all([
      getTransitStationsAction().catch(() => []),
      supabase
        .from("popular_areas_v3")
        .select("name")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("projects")
        .select("name")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .limit(1000),
    ]);

    const entries: GeoDictEntry[] = [];

    for (const s of rawStations || []) {
      const lbl = (s.label || {}) as Record<string, unknown>;
      const th = typeof lbl.th === "string" ? lbl.th.trim() : "";
      const en = typeof lbl.en === "string" ? lbl.en.trim() : "";
      const cn = typeof lbl.cn === "string" ? lbl.cn.trim() : "";
      const ru = typeof lbl.ru === "string" ? lbl.ru.trim() : "";
      if (!th && !en && !cn) continue;
      const transitType =
        typeof s.metadata?.transit_type === "string"
          ? s.metadata.transit_type.trim().toUpperCase()
          : undefined;
      entries.push({ kind: "station", transitType, th, en, cn, ru });
    }

    if (!areasRes.error && Array.isArray(areasRes.data)) {
      for (const row of areasRes.data as Array<{ name: unknown }>) {
        const n = row.name;
        if (!n || typeof n !== "object") continue;
        const rec = n as Record<string, unknown>;
        const th = typeof rec.th === "string" ? rec.th.trim() : "";
        const en = typeof rec.en === "string" ? rec.en.trim() : "";
        const cn = typeof rec.cn === "string" ? rec.cn.trim() : "";
        const ru = typeof rec.ru === "string" ? rec.ru.trim() : "";
        if (!th && !en && !cn) continue;
        entries.push({ kind: "area", th, en, cn, ru });
      }
    }

    if (!projectsRes.error && Array.isArray(projectsRes.data)) {
      for (const row of projectsRes.data as Array<{ name: unknown }>) {
        const n = row.name;
        if (!n || typeof n !== "object") continue;
        const rec = n as Record<string, unknown>;
        const th = typeof rec.th === "string" ? rec.th.trim() : "";
        const en = typeof rec.en === "string" ? rec.en.trim() : "";
        const cn = typeof rec.cn === "string" ? rec.cn.trim() : "";
        const ru = typeof rec.ru === "string" ? rec.ru.trim() : "";
        if (!th && !en && !cn) continue;
        entries.push({ kind: "project", th, en, cn, ru });
      }
    }

    return entries;
  },
  ["vcc-crm-geo-dict-v2"],
  { revalidate: 86400, tags: ["popular-areas", "projects", "master-data"] },
);
