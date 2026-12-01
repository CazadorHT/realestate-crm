import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "path";
import {
  getPropertyTypeFromDb,
  inferUnitLayoutFromText,
} from "../features/properties/labels";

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

function extractText(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    return [rec.th, rec.en].filter((x) => typeof x === "string").join(" ");
  }
  return "";
}

async function main() {
  console.log(`Mode: ${apply ? "APPLY (writing to DB)" : "DRY RUN (no DB writes)"}`);

  const { data: rows, error } = await supabase
    .from("properties_core")
    .select(
      `
      id,
      property_type,
      bedrooms,
      properties_details (
        property_id,
        title,
        description,
        amenities
      )
    `,
    )
    .is("deleted_at", null)
    .limit(5000);

  if (error) {
    console.error("Query error:", error);
    process.exit(1);
  }

  let scanned = 0;
  let alreadySet = 0;
  let toUpdate = 0;
  let updated = 0;
  const breakdown: Record<string, number> = {};
  const samples: Array<{ id: string; layout: string; title: string }> = [];

  for (const row of (rows || []) as Array<Record<string, unknown>>) {
    scanned++;
    const detailsRaw = Array.isArray(row.properties_details)
      ? row.properties_details[0]
      : row.properties_details;
    if (!detailsRaw || typeof detailsRaw !== "object") continue;

    const details = detailsRaw as {
      property_id?: string;
      title?: unknown;
      description?: unknown;
      amenities?: Record<string, unknown> | null;
    };
    const amenities = (details.amenities || {}) as Record<string, unknown>;

    if (typeof amenities.unit_layout === "string" && amenities.unit_layout.trim()) {
      alreadySet++;
      continue;
    }

    const pt = getPropertyTypeFromDb((row.property_type as number | null) ?? 1);
    const bedrooms = typeof row.bedrooms === "number" ? row.bedrooms : null;
    const titleText = extractText(details.title);
    const descText = extractText(details.description).replace(/<[^>]+>/g, " ");
    const combined = `${titleText} ${descText}`;

    let layout = inferUnitLayoutFromText(combined, {
      propertyType: pt,
      bedrooms,
      defaultCondoSimplex: true,
    });

    if (!layout && amenities.is_high_ceiling === true && pt === "CONDO") {
      layout = "LOFT";
    }

    if (!layout) continue;

    toUpdate++;
    breakdown[layout] = (breakdown[layout] || 0) + 1;
    if (samples.length < 15 && layout !== "SIMPLEX") {
      samples.push({
        id: String(row.id),
        layout,
        title: titleText.slice(0, 70),
      });
    }

    if (apply) {
      const targetId = details.property_id || String(row.id);
      const { error: upErr } = await supabase
        .from("properties_details")
        .update({
          amenities: {
            ...amenities,
            unit_layout: layout,
          },
        })
        .eq("property_id", targetId);

      if (upErr) {
        console.error(`Failed updating ${targetId}:`, upErr.message);
      } else {
        updated++;
      }
    }
  }

  console.log({ scanned, alreadySet, toUpdate, updated, breakdown });
  console.log("Non-Simplex samples:", samples);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
