/**
 * Audit & repair existing properties in `properties_details` whose non-Thai SEO titles
 * (`title.en`, `title.cn`, `title.ru`) contain leaked Thai characters (ก-ฮ).
 *
 * Usage:
 *   pnpm tsx scripts/audit-repair-seo-titles.ts                  # Dry-run scan (CRM dict + strip preview)
 *   pnpm tsx scripts/audit-repair-seo-titles.ts --ai             # Dry-run with AI rewrite for non-dict Thai
 *   pnpm tsx scripts/audit-repair-seo-titles.ts --ai --apply     # Apply fixes to DB
 *   pnpm tsx scripts/audit-repair-seo-titles.ts --limit=20       # Process at most 20 tainted rows
 */
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "path";
import {
  HAS_THAI_CHAR,
  type GeoDictEntry,
  findMatchingGeoEntries,
  guardNonThaiSeoTitles,
  sanitizeSeoTitle,
} from "../app/api/extension/polish-property/seo-title-guard";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const apply = process.argv.includes("--apply");
const useAi = process.argv.includes("--ai");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const maxLimit = limitArg ? Number(limitArg.split("=")[1]) : Infinity;

async function loadCrmGeoDict(): Promise<GeoDictEntry[]> {
  const [stationsRes, areasRes, projectsRes] = await Promise.all([
    supabase
      .from("ref_master_data")
      .select("label, metadata")
      .eq("type", "TRANSIT_STATION")
      .eq("is_active", true),
    supabase.from("popular_areas_v3").select("name").eq("is_active", true),
    supabase.from("projects").select("name").eq("is_active", true).limit(1000),
  ]);

  const entries: GeoDictEntry[] = [];

  for (const s of (stationsRes.data || []) as Array<{
    label?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
  }>) {
    const lbl = s.label || {};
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

  for (const row of (areasRes.data || []) as Array<{ name?: Record<string, unknown> }>) {
    const n = row.name;
    if (!n || typeof n !== "object") continue;
    const th = typeof n.th === "string" ? n.th.trim() : "";
    const en = typeof n.en === "string" ? n.en.trim() : "";
    const cn = typeof n.cn === "string" ? n.cn.trim() : "";
    const ru = typeof n.ru === "string" ? n.ru.trim() : "";
    if (!th && !en && !cn) continue;
    entries.push({ kind: "area", th, en, cn, ru });
  }

  for (const row of (projectsRes.data || []) as Array<{ name?: Record<string, unknown> }>) {
    const n = row.name;
    if (!n || typeof n !== "object") continue;
    const th = typeof n.th === "string" ? n.th.trim() : "";
    const en = typeof n.en === "string" ? n.en.trim() : "";
    const cn = typeof n.cn === "string" ? n.cn.trim() : "";
    const ru = typeof n.ru === "string" ? n.ru.trim() : "";
    if (!th && !en && !cn) continue;
    entries.push({ kind: "project", th, en, cn, ru });
  }

  return entries;
}

async function main() {
  console.log(
    `Mode: ${apply ? "APPLY (writing to DB)" : "DRY RUN (no DB writes)"} | AI repair: ${useAi ? "ON" : "OFF (CRM dict + strip only)"}`,
  );

  const geoDict = await loadCrmGeoDict();
  console.log(`Loaded ${geoDict.length} CRM geo/project dictionary entries.`);

  let generateTextFn: ((prompt: string, model?: string) => Promise<{ text: string }>) | null = null;
  if (useAi) {
    const gemini = await import("../lib/ai/gemini");
    generateTextFn = gemini.generateText;
  }

  const PAGE_SIZE = 500;
  let offset = 0;
  let scanned = 0;
  let taintedCount = 0;
  let updatedCount = 0;
  let aiCalls = 0;

  while (true) {
    const { data: rows, error } = await supabase
      .from("properties_details")
      .select("property_id, title, address_info")
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error("Failed to fetch properties_details:", error.message);
      process.exit(1);
    }
    if (!rows || rows.length === 0) break;

    for (const row of rows as Array<{
      property_id: string;
      title: Record<string, unknown> | null;
      address_info?: Record<string, unknown> | null;
    }>) {
      scanned++;
      const titleObj = row.title && typeof row.title === "object" ? row.title : null;
      if (!titleObj) continue;

      const th = typeof titleObj.th === "string" ? titleObj.th : "";
      const en = typeof titleObj.en === "string" ? titleObj.en : "";
      const cn = typeof titleObj.cn === "string" ? titleObj.cn : "";
      const ru = typeof titleObj.ru === "string" ? titleObj.ru : "";

      const taintedLangs: string[] = [];
      if (HAS_THAI_CHAR.test(en)) taintedLangs.push("en");
      if (HAS_THAI_CHAR.test(cn)) taintedLangs.push("cn");
      if (HAS_THAI_CHAR.test(ru)) taintedLangs.push("ru");

      if (taintedLangs.length === 0) continue;

      taintedCount++;
      if (taintedCount > maxLimit) break;

      const addr = row.address_info && typeof row.address_info === "object" ? row.address_info : {};
      const popularArea = typeof addr.popular_area === "string" ? addr.popular_area : "";
      const matchedGeo = findMatchingGeoEntries([th, en, cn, ru, popularArea].join(" "), geoDict);

      const guarded = await guardNonThaiSeoTitles({
        titleTh: sanitizeSeoTitle(th),
        titleEn: sanitizeSeoTitle(en),
        titleCn: sanitizeSeoTitle(cn),
        titleRu: sanitizeSeoTitle(ru),
        fullGeoDict: geoDict,
        matchedGeo,
        popularArea,
        rewriteWithAi: async (prompt) => {
          if (!generateTextFn) return "{}";
          aiCalls++;
          const res = await generateTextFn(prompt, "gemini-flash-latest");
          return res.text;
        },
      });

      const nextTitle = {
        ...titleObj,
        ...(taintedLangs.includes("en") ? { en: guarded.titleEn } : {}),
        ...(taintedLangs.includes("cn") ? { cn: guarded.titleCn } : {}),
        ...(taintedLangs.includes("ru") ? { ru: guarded.titleRu } : {}),
      };

      console.log(`\n[${row.property_id}] tainted: ${taintedLangs.join(", ")}`);
      if (taintedLangs.includes("en")) {
        console.log(`  EN: "${en}" -> "${guarded.titleEn}"`);
      }
      if (taintedLangs.includes("cn")) {
        console.log(`  CN: "${cn}" -> "${guarded.titleCn}"`);
      }
      if (taintedLangs.includes("ru")) {
        console.log(`  RU: "${ru}" -> "${guarded.titleRu}"`);
      }

      if (apply) {
        const { error: updateErr } = await supabase
          .from("properties_details")
          .update({ title: nextTitle })
          .eq("property_id", row.property_id);

        if (updateErr) {
          console.error(`  ❌ Update failed for ${row.property_id}:`, updateErr.message);
        } else {
          updatedCount++;
          console.log(`  ✅ Updated`);
        }
      }
    }

    if (taintedCount >= maxLimit || rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  console.log(
    `\nSummary: scanned=${scanned}, tainted=${taintedCount}, aiCalls=${aiCalls}, updated=${updatedCount}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
