/**
 * Safe, resumable Property Images Migration: Supabase Storage -> Cloudflare R2
 *
 * Usage:
 *   # Step 1: Copy & verify 1 latest property ONLY (does NOT delete from Supabase)
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --limit=1
 *
 *   # Step 2: Copy, verify on CDN/R2, AND delete verified files from Supabase Storage
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --limit=1 --delete
 *
 *   # Migrate a specific property by ID:
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --property-id=<uuid> --delete
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { uploadToR2 } from "../lib/r2-worker";

const BUCKET = "property-images";
const CDN_ORIGIN = (process.env.NEXT_PUBLIC_CDN_URL || "https://cdn.vccasset.com").replace(/\/+$/, "");

function parseArgs() {
  const args = process.argv.slice(2);
  let limit = 1;
  let shouldDelete = false;
  let propertyId: string | null = null;

  for (const a of args) {
    if (a.startsWith("--limit=")) limit = Math.max(1, Number(a.split("=")[1]) || 1);
    else if (a === "--delete") shouldDelete = true;
    else if (a.startsWith("--property-id=")) propertyId = a.split("=")[1] || null;
  }
  return { limit, shouldDelete, propertyId };
}

function encodePathSegments(path: string): string {
  return path
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join("/");
}

async function verifyOnCdn(storagePath: string): Promise<{ ok: boolean; status: number; cacheHeader: string | null }> {
  const url = `${CDN_ORIGIN}/storage/v1/object/public/${BUCKET}/${encodePathSegments(storagePath)}`;
  const res = await fetch(url, { method: "HEAD" });
  return {
    ok: res.ok,
    status: res.status,
    cacheHeader: res.headers.get("x-media-cache") || res.headers.get("cf-cache-status"),
  };
}

async function main() {
  const { limit, shouldDelete, propertyId } = parseArgs();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
    process.exit(1);
  }
  if (!process.env.R2_WORKER_SECRET?.trim()) {
    console.error("Missing R2_WORKER_SECRET env var");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let propQuery = supabase
    .from("properties_core")
    .select("id, slug, created_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (propertyId) {
    propQuery = supabase
      .from("properties_core")
      .select("id, slug, created_at")
      .eq("id", propertyId)
      .limit(1);
  }

  const { data: properties, error: propErr } = await propQuery;
  if (propErr || !properties || properties.length === 0) {
    console.error("No properties found:", propErr?.message || "empty");
    process.exit(1);
  }

  console.log(`\n=== R2 Migration (${shouldDelete ? "COPY + VERIFY + DELETE FROM SUPABASE" : "COPY + VERIFY ONLY (DRY DELETE)"}) ===`);
  console.log(`Target properties: ${properties.length}\n`);

  let totalUploaded = 0;
  let totalDeleted = 0;
  let totalFreedBytes = 0;
  let totalErrors = 0;

  for (const prop of properties) {
    console.log(`🏠 Property: ${prop.id} (${prop.slug})`);

    const { data: mediaRows, error: mediaErr } = await supabase
      .from("property_media_v3")
      .select("id, storage_path, url")
      .eq("property_id", prop.id)
      .order("sort_order", { ascending: true });

    if (mediaErr || !mediaRows || mediaRows.length === 0) {
      console.log(`   ⚠️ No media rows found, skipping.`);
      continue;
    }

    const basePaths = mediaRows
      .map((m) => {
        if (m.storage_path) return m.storage_path.replace(/^\/+/, "");
        if (m.url && m.url.includes(`/storage/v1/object/public/${BUCKET}/`)) {
          return decodeURIComponent(m.url.split(`/storage/v1/object/public/${BUCKET}/`)[1].split("?")[0]);
        }
        return null;
      })
      .filter((p): p is string => Boolean(p));

    // Include paired -thumb.webp if present
    const candidatePaths = Array.from(
      new Set(
        basePaths.flatMap((p) =>
          p.endsWith(".webp") && !p.endsWith("-thumb.webp") && !p.startsWith("vcc-import/")
            ? [p, p.replace(/\.webp$/i, "-thumb.webp")]
            : [p]
        )
      )
    );

    console.log(`   📸 Found ${basePaths.length} media rows (${candidatePaths.length} candidate files incl. thumbs)`);

    const verifiedToDelete: string[] = [];

    for (const storagePath of candidatePaths) {
      // 1. Download directly from Supabase Storage (confirms it still exists in Supabase)
      const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(storagePath);
      if (dlErr || !blob) {
        // Already migrated or thumb doesn't exist in Supabase — verify if CDN/R2 already serves it
        const check = await verifyOnCdn(storagePath);
        if (check.ok) {
          console.log(`   ⏭️  Already in R2/CDN (not in Supabase): ${storagePath} [${check.status} ${check.cacheHeader}]`);
        } else if (!storagePath.endsWith("-thumb.webp")) {
          console.log(`   ⚠️  Missing in both Supabase & CDN: ${storagePath}`);
          totalErrors++;
        }
        continue;
      }

      const buf = Buffer.from(await blob.arrayBuffer());
      const contentType = blob.type || (storagePath.endsWith(".webp") ? "image/webp" : "image/jpeg");

      // 2. Upload to Cloudflare R2
      const up = await uploadToR2(`${BUCKET}/${storagePath}`, buf, contentType);
      if (!up.ok) {
        console.error(`   ❌ Failed R2 PUT: ${storagePath}`);
        totalErrors++;
        continue;
      }
      totalUploaded++;

      // 3. Verify live via CDN HEAD before allowing Supabase deletion
      const verified = await verifyOnCdn(storagePath);
      if (!verified.ok) {
        console.error(`   ❌ CDN verification failed (${verified.status}) for ${storagePath} — will NOT delete from Supabase!`);
        totalErrors++;
        continue;
      }

      totalFreedBytes += buf.byteLength;
      verifiedToDelete.push(storagePath);
      console.log(`   ✅ Migrated & verified: ${storagePath} (${(buf.byteLength / 1024).toFixed(1)} KB, CDN=${verified.status} ${verified.cacheHeader})`);
    }

    // 4. Delete verified files from Supabase Storage ONLY if --delete is set
    if (shouldDelete && verifiedToDelete.length > 0) {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove(verifiedToDelete);
      if (rmErr) {
        console.error(`   ❌ Supabase remove error:`, rmErr.message);
        totalErrors++;
      } else {
        totalDeleted += verifiedToDelete.length;
        console.log(`   🗑️  Removed ${verifiedToDelete.length} verified files from Supabase Storage.`);

        // 5. Post-delete smoke test on the first 3 files to prove they STILL serve 200 OK from R2!
        const sample = verifiedToDelete.slice(0, 3);
        for (const p of sample) {
          const postCheck = await verifyOnCdn(p);
          console.log(`   🔎 Post-delete CDN check: ${p} -> ${postCheck.status} (${postCheck.cacheHeader})`);
          if (!postCheck.ok) {
            console.error(`   🚨 ALERT: Post-delete check failed for ${p}!`);
            totalErrors++;
          }
        }
      }
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`Uploaded to R2:       ${totalUploaded} files`);
  console.log(`Deleted from Supabase: ${totalDeleted} files`);
  console.log(`Freed on Supabase:     ${(totalFreedBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Errors:                ${totalErrors}`);
}

main().catch((err) => {
  console.error("Fatal migration error:", err);
  process.exit(1);
});
