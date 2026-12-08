/**
 * Safe, resumable Property Images Migration: Supabase Storage -> Cloudflare R2
 * + Auto-generates missing 720px `-thumb.webp` companion files directly to R2
 *   (eliminating legacy 400 errors on `/properties/.../<uuid>-thumb.webp`).
 *
 * Usage:
 *   # Step 1: Copy, backfill missing thumbs & verify 1 property (does NOT delete from Supabase)
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --limit=1
 *
 *   # Step 2: Migrate, backfill thumbs, verify on CDN/R2, AND delete verified files from Supabase
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --limit=5 --delete
 *
 *   # Step 3: Migrate ALL properties in batches (resumable & idempotent)
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --all --delete
 *
 *   # Migrate a specific property by ID:
 *   R2_WORKER_SECRET=... npx tsx scripts/migrate-property-images-to-r2.ts --property-id=<uuid> --delete
 */

import "dotenv/config";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { uploadToR2 } from "../lib/r2-worker";

const BUCKET = "property-images";
const CDN_ORIGIN = (process.env.NEXT_PUBLIC_CDN_URL || "https://cdn.vccasset.com").replace(/\/+$/, "");

const NON_THUMB_PREFIXES = [
  "vcc-import/",
  "social-covers/",
  "deposit-previews/",
  "blog/",
  "avatars/",
  "user-profiles/",
  "service-images/",
  "chat-attachments/",
];

function needsThumbCompanion(storagePath: string): boolean {
  const lower = storagePath.toLowerCase();
  if (!lower.endsWith(".webp") || lower.endsWith("-thumb.webp")) return false;
  return !NON_THUMB_PREFIXES.some((prefix) => lower.startsWith(prefix) || lower.includes(`/${prefix}`));
}

function toThumbPath(storagePath: string): string {
  return storagePath.replace(/\.webp$/i, "-thumb.webp");
}

function parseArgs() {
  const args = process.argv.slice(2);
  let limit = 1;
  let offset = 0;
  let all = false;
  let shouldDelete = false;
  let propertyId: string | null = null;
  let onlyOldProperties = false;

  for (const a of args) {
    if (a.startsWith("--limit=")) limit = Math.max(1, Number(a.split("=")[1]) || 1);
    else if (a.startsWith("--offset=")) offset = Math.max(0, Number(a.split("=")[1]) || 0);
    else if (a === "--all") all = true;
    else if (a === "--delete") shouldDelete = true;
    else if (a === "--oldest-first") onlyOldProperties = true;
    else if (a.startsWith("--property-id=")) propertyId = a.split("=")[1] || null;
  }
  return { limit, offset, all, shouldDelete, propertyId, onlyOldProperties };
}

function normalizeStoragePath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  let value = raw.trim();
  if (!value) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  if (value.includes(marker)) {
    value = value.split(marker)[1].split("?")[0];
    try {
      value = decodeURIComponent(value);
    } catch {
      // keep raw if malformed URI encoding
    }
  } else if (value.startsWith("http://") || value.startsWith("https://")) {
    // External non-Supabase URL — skip
    return null;
  }
  value = value.replace(/^\/+/, "");
  if (value.startsWith(`${BUCKET}/`)) {
    value = value.slice(`${BUCKET}/`.length);
  }
  return value || null;
}
function encodePathSegments(path: string): string {
  return path
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join("/");
}

function buildCdnUrl(storagePath: string): string {
  return `${CDN_ORIGIN}/storage/v1/object/public/${BUCKET}/${encodePathSegments(storagePath)}`;
}

async function verifyOnCdn(
  storagePath: string,
  bustEdgeCache = false
): Promise<{ ok: boolean; status: number; cacheHeader: string | null }> {
  const baseUrl = buildCdnUrl(storagePath);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = bustEdgeCache ? `${baseUrl}?v=${Date.now()}` : baseUrl;
      const res = await fetch(url, { method: "HEAD" });
      return {
        ok: res.ok,
        status: res.status,
        cacheHeader: res.headers.get("x-media-cache") || res.headers.get("cf-cache-status"),
      };
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
  }
  return { ok: false, status: 0, cacheHeader: null };
}

async function fetchBufferFromCdn(storagePath: string): Promise<Buffer | null> {
  try {
    const res = await fetch(buildCdnUrl(storagePath));
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

async function generateThumbWebp(sourceBuf: Buffer): Promise<Buffer> {
  return sharp(sourceBuf)
    .rotate()
    .resize({ width: 720, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
}

async function main() {
  const { limit, offset, all, shouldDelete, propertyId, onlyOldProperties } = parseArgs();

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

  let properties: Array<{ id: string; slug: string | null; created_at: string }> = [];

  if (propertyId) {
    const { data, error } = await supabase
      .from("properties_core")
      .select("id, slug, created_at")
      .eq("id", propertyId)
      .limit(1);
    if (error) throw error;
    properties = data || [];
  } else if (all) {
    // Paginate through all non-deleted properties (including ARCHIVED/SOLD/RENTED)
    const pageSize = 500;
    let from = offset;
    while (true) {
      const { data, error } = await supabase
        .from("properties_core")
        .select("id, slug, created_at")
        .is("deleted_at", null)
        .order("created_at", { ascending: onlyOldProperties })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      properties.push(...data);
      if (data.length < pageSize) break;
      from += pageSize;
    }
  } else {
    const { data, error } = await supabase
      .from("properties_core")
      .select("id, slug, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: onlyOldProperties })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    properties = data || [];
  }

  if (properties.length === 0) {
    console.error("No properties found.");
    process.exit(1);
  }

  console.log(`\n=== R2 Migration + Missing -thumb.webp Backfill ===`);
  console.log(`Mode:              ${shouldDelete ? "COPY + VERIFY + DELETE FROM SUPABASE" : "COPY + VERIFY ONLY (DRY DELETE)"}`);
  console.log(`Target properties: ${properties.length}\n`);

  let totalUploaded = 0;
  let totalThumbsGenerated = 0;
  let totalDeleted = 0;
  let totalFreedBytes = 0;
  let totalErrors = 0;

  for (let i = 0; i < properties.length; i++) {
    const prop = properties[i];
    console.log(`[${i + 1}/${properties.length}] 🏠 Property: ${prop.id} (${prop.slug || "no-slug"})`);

    const { data: mediaRows, error: mediaErr } = await supabase
      .from("property_media_v3")
      .select("id, storage_path, url")
      .eq("property_id", prop.id)
      .order("sort_order", { ascending: true });

    if (mediaErr || !mediaRows || mediaRows.length === 0) {
      console.log(`   ⚠️ No media rows found, skipping.`);
      continue;
    }

    const basePaths = Array.from(
      new Set(
        mediaRows
          .map((m) => normalizeStoragePath(m.storage_path) || normalizeStoragePath(m.url))
          .filter((p): p is string => Boolean(p))
      )
    );

    console.log(`   📸 Found ${basePaths.length} unique media files`);

    const verifiedToDelete: string[] = [];

    const processMainPath = async (mainPath: string) => {
      let mainBuf: Buffer | null = null;

      // 1. Migrate main file if still in Supabase Storage
      const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(mainPath);
      if (!dlErr && blob) {
        mainBuf = Buffer.from(await blob.arrayBuffer());
        const contentType = blob.type || (mainPath.endsWith(".webp") ? "image/webp" : "image/jpeg");

        const up = await uploadToR2(`${BUCKET}/${mainPath}`, mainBuf, contentType);
        if (!up.ok) {
          console.error(`   ❌ Failed R2 PUT: ${mainPath}`);
          totalErrors++;
          return;
        }
        totalUploaded++;

        const verified = await verifyOnCdn(mainPath);
        if (!verified.ok) {
          console.error(`   ❌ CDN verification failed (${verified.status}) for ${mainPath} — will NOT delete from Supabase!`);
          totalErrors++;
          return;
        }

        totalFreedBytes += mainBuf.byteLength;
        verifiedToDelete.push(mainPath);
        console.log(`   ✅ Migrated main: ${mainPath} (${(mainBuf.byteLength / 1024).toFixed(1)} KB, CDN=${verified.status} ${verified.cacheHeader})`);
      } else {
        const check = await verifyOnCdn(mainPath);
        if (check.ok) {
          console.log(`   ⏭️  Main already in R2/CDN: ${mainPath} [${check.status} ${check.cacheHeader}]`);
        } else {
          console.log(`   ⚠️  Main missing in both Supabase & CDN: ${mainPath}`);
          totalErrors++;
          return;
        }
      }

      // 2. Ensure paired `-thumb.webp` exists in R2 (migrate from Supabase OR generate via sharp)
      if (!needsThumbCompanion(mainPath)) return;
      const thumbPath = toThumbPath(mainPath);

      const { data: thumbBlob, error: thumbDlErr } = await supabase.storage.from(BUCKET).download(thumbPath);
      if (!thumbDlErr && thumbBlob) {
        const thumbBuf = Buffer.from(await thumbBlob.arrayBuffer());
        const up = await uploadToR2(`${BUCKET}/${thumbPath}`, thumbBuf, "image/webp");
        if (!up.ok) {
          console.error(`   ❌ Failed R2 PUT (thumb): ${thumbPath}`);
          totalErrors++;
          return;
        }
        totalUploaded++;

        const verified = await verifyOnCdn(thumbPath);
        if (!verified.ok) {
          console.error(`   ❌ CDN verification failed (${verified.status}) for ${thumbPath}`);
          totalErrors++;
          return;
        }

        totalFreedBytes += thumbBuf.byteLength;
        verifiedToDelete.push(thumbPath);
        console.log(`   ✅ Migrated thumb: ${thumbPath} (${(thumbBuf.byteLength / 1024).toFixed(1)} KB, CDN=${verified.status} ${verified.cacheHeader})`);
      } else {
        const thumbCheck = await verifyOnCdn(thumbPath);
        if (thumbCheck.ok) {
          console.log(`   ⏭️  Thumb already in R2/CDN: ${thumbPath} [${thumbCheck.status} ${thumbCheck.cacheHeader}]`);
          return;
        }

        if (!mainBuf) {
          mainBuf = await fetchBufferFromCdn(mainPath);
        }
        if (!mainBuf) {
          console.error(`   ❌ Could not load main buffer to generate thumb for: ${mainPath}`);
          totalErrors++;
          return;
        }

        try {
          const generatedThumb = await generateThumbWebp(mainBuf);
          const up = await uploadToR2(`${BUCKET}/${thumbPath}`, generatedThumb, "image/webp");
          if (!up.ok) {
            console.error(`   ❌ Failed R2 PUT (generated thumb): ${thumbPath}`);
            totalErrors++;
            return;
          }
          const verified = await verifyOnCdn(thumbPath, true);
          if (!verified.ok) {
            console.error(`   ❌ CDN verification failed (${verified.status}) for generated thumb: ${thumbPath}`);
            totalErrors++;
            return;
          }
          totalThumbsGenerated++;
          console.log(`   ✨ Generated & uploaded missing thumb: ${thumbPath} (${(generatedThumb.byteLength / 1024).toFixed(1)} KB, CDN=${verified.status} ${verified.cacheHeader})`);
        } catch (sharpErr) {
          console.error(`   ❌ Sharp thumb generation failed for ${mainPath}:`, sharpErr);
          totalErrors++;
        }
      }
    };

    const FILE_CONCURRENCY = 5;
    for (let idx = 0; idx < basePaths.length; idx += FILE_CONCURRENCY) {
      await Promise.all(basePaths.slice(idx, idx + FILE_CONCURRENCY).map(processMainPath));
    }

    // 3. Delete verified files from Supabase Storage ONLY if --delete is set
    if (shouldDelete && verifiedToDelete.length > 0) {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove(verifiedToDelete);
      if (rmErr) {
        console.error(`   ❌ Supabase remove error:`, rmErr.message);
        totalErrors++;
      } else {
        totalDeleted += verifiedToDelete.length;
        console.log(`   🗑️  Removed ${verifiedToDelete.length} verified files from Supabase Storage.`);

        // Post-delete smoke test on first 2 files
        for (const p of verifiedToDelete.slice(0, 2)) {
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
  console.log(`Migrated to R2:        ${totalUploaded} files`);
  console.log(`Thumbs backfilled:     ${totalThumbsGenerated} files`);
  console.log(`Deleted from Supabase: ${totalDeleted} files`);
  console.log(`Freed on Supabase:     ${(totalFreedBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Errors:                ${totalErrors}`);
}

main().catch((err) => {
  console.error("Fatal migration error:", err);
  process.exit(1);
});
