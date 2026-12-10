import { createHmac, timingSafeEqual } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicImageUrl } from "@/features/properties/image-utils";

function getCdnOrigin(): string {
  const explicit = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const base = explicit && explicit !== "none" ? explicit : "https://cdn.vccasset.com";
  const cleaned = base.replace(/\/+$/, "");
  return cleaned.startsWith("http") ? cleaned : `https://${cleaned}`;
}

/**
 * Internal write/delete origin for Worker `/internal/r2/*`.
 * Uses `R2_WORKER_INTERNAL_URL` (defaulting to workers.dev) so server-to-server
 * PUT/DELETE calls from Vercel AWS IPs bypass Cloudflare Free Bot Fight Mode (403)
 * on the custom `vccasset.com` zone while public reads still use `cdn.vccasset.com`.
 */
function getInternalWorkerOrigin(): string {
  const explicit = process.env.R2_WORKER_INTERNAL_URL?.trim();
  const base =
    explicit && explicit !== "none"
      ? explicit
      : "https://supabase-media-proxy.hunter-patarapol.workers.dev";
  const cleaned = base.replace(/\/+$/, "");
  return cleaned.startsWith("http") ? cleaned : `https://${cleaned}`;
}

function getR2WorkerSecret(): string | null {
  const secret = process.env.R2_WORKER_SECRET?.trim();
  return secret ? secret : null;
}

export function isR2WorkerConfigured(): boolean {
  return Boolean(getR2WorkerSecret());
}

function encodeR2Path(r2Key: string): string {
  return r2Key
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/**
 * Uploads an object directly to Cloudflare R2 via the internal endpoint on
 * `supabase-media-proxy` Worker (zero AWS SDK dependencies, zero Supabase egress).
 */
export async function uploadToR2(
  r2Key: string,
  body: Buffer | Uint8Array | string,
  contentType: string,
  cacheControl = "public, max-age=31536000, immutable",
  timeoutMs = 30000
): Promise<{ ok: boolean; publicUrl: string | null; error?: string }> {
  const secret = getR2WorkerSecret();
  if (!secret) {
    return { ok: false, publicUrl: null, error: "R2_WORKER_SECRET not set" };
  }

  const encodedKey = encodeR2Path(r2Key);
  if (!encodedKey) return { ok: false, publicUrl: null, error: "Empty key" };
  const cdnOrigin = getCdnOrigin();
  const workerOrigin = getInternalWorkerOrigin();
  const putUrl = `${workerOrigin}/internal/r2/${encodedKey}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const payload =
      typeof body === "string"
        ? body
        : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);

    const res = await fetch(putUrl, {
      method: "PUT",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": contentType,
        "X-R2-Cache-Control": cacheControl,
      },
      body: payload as BodyInit,
    });
    clearTimeout(timer);

    if (!res.ok) {
      console.warn(`[R2 Worker] PUT ${encodedKey} failed with ${res.status}`);
      return { ok: false, publicUrl: null, error: `HTTP ${res.status}` };
    }

    const publicUrl = encodedKey.startsWith("cache/")
      ? `${cdnOrigin}/${encodedKey}`
      : `${cdnOrigin}/storage/v1/object/public/${encodedKey}`;

    return { ok: true, publicUrl };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[R2 Worker] PUT ${encodedKey} error:`, err);
    return { ok: false, publicUrl: null, error: msg };
  }
}

/**
 * Deletes an object from Cloudflare R2 via `supabase-media-proxy` Worker.
 */
export async function deleteFromR2(r2Key: string): Promise<boolean> {
  const secret = getR2WorkerSecret();
  if (!secret) return false;

  const encodedKey = encodeR2Path(r2Key);
  if (!encodedKey) return false;
  const workerOrigin = getInternalWorkerOrigin();
  const delUrl = `${workerOrigin}/internal/r2/${encodedKey}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(delUrl, {
      method: "DELETE",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${secret}` },
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Uploads a temporary social media image (Facebook/IG cover or TikTok JPEG)
 * directly to Cloudflare R2 when configured (0 Supabase Storage Egress),
 * automatically falling back to Supabase Storage if R2_WORKER_SECRET is unset or unavailable.
 */
export async function uploadTempSocialImage(
  storagePath: string,
  jpegBuf: Buffer
): Promise<{ url: string | null; storedInR2: boolean; error?: string }> {
  const cleanPath = storagePath.replace(/^\/+/, "");
  const r2Key = `property-images/${cleanPath}`;

  if (isR2WorkerConfigured()) {
    const r2Res = await uploadToR2(
      r2Key,
      jpegBuf,
      "image/jpeg",
      "public, max-age=31536000, immutable"
    );
    if (r2Res.ok && r2Res.publicUrl) {
      return { url: r2Res.publicUrl, storedInR2: true };
    }
  }

  // Seamless fallback to Supabase Storage
  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase.storage
    .from("property-images")
    .upload(cleanPath, jpegBuf, {
      contentType: "image/jpeg",
      cacheControl: "31536000",
      upsert: true,
    });

  if (error) {
    return { url: null, storedInR2: false, error: error.message };
  }

  return {
    url: `${getCdnOrigin()}/storage/v1/object/public/property-images/${cleanPath}`,
    storedInR2: false,
  };
}

/**
 * Uploads a property image (main or -thumb.webp) directly to Cloudflare R2 first
 * (0 Supabase Storage space & 0 Supabase Storage Egress), automatically falling
 * back to Supabase Storage if R2_WORKER_SECRET is unset or the Worker is unreachable.
 */
export async function uploadPropertyImageR2First(
  storagePath: string,
  buffer: Buffer,
  contentType = "image/webp",
  options?: { upsert?: boolean; bucket?: string }
): Promise<{ ok: boolean; storedInR2: boolean; error?: string }> {
  const bucket = options?.bucket || "property-images";
  const cleanPath = storagePath.replace(/^\/+/, "");
  const r2Key = `${bucket}/${cleanPath}`;

  if (isR2WorkerConfigured()) {
    const r2Res = await uploadToR2(
      r2Key,
      buffer,
      contentType,
      "public, max-age=31536000, immutable"
    );
    if (r2Res.ok) {
      return { ok: true, storedInR2: true };
    }
  }

  const adminSupabase = createAdminClient();
  const { error } = await adminSupabase.storage
    .from(bucket)
    .upload(cleanPath, buffer, {
      contentType,
      cacheControl: "31536000",
      upsert: options?.upsert ?? true,
    });

  if (error) {
    return { ok: false, storedInR2: false, error: error.message };
  }

  return { ok: true, storedInR2: false };
}

/**
 * Best-effort batch deletion of property images from Cloudflare R2 (runs in chunks of 10).
 * Safe to call alongside Supabase storage.remove() so both legacy Supabase files and
 * new R2-first files are cleaned up cleanly.
 */
export async function deletePropertyImagesFromR2(
  paths: string[],
  bucket = "property-images"
): Promise<number> {
  if (!isR2WorkerConfigured() || !Array.isArray(paths) || paths.length === 0) {
    return 0;
  }

  const uniquePaths = Array.from(
    new Set(paths.map((p) => p?.trim().replace(/^\/+/, "")).filter((p): p is string => Boolean(p)))
  );

  let deleted = 0;
  const BATCH_SIZE = 10;
  for (let i = 0; i < uniquePaths.length; i += BATCH_SIZE) {
    const batch = uniquePaths.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map((p) => deleteFromR2(`${bucket}/${p}`))
    );
    for (const r of results) {
      if (r.status === "fulfilled" && r.value) deleted++;
    }
  }
  return deleted;
}

/**
 * Fetches a property image buffer via Cloudflare CDN / R2 first (0 Supabase Egress
 * and works for R2-only images), falling back to Supabase Storage download() if needed.
 */
export async function fetchPropertyImageBuffer(
  storagePath: string,
  bucket = "property-images"
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cleanPath = storagePath.trim().replace(/^\/+/, "");
  if (!cleanPath) return null;

  // 1. Try Cloudflare CDN / R2 first
  const cdnUrl = getPublicImageUrl(cleanPath, bucket);
  if (cdnUrl && /^https?:\/\//i.test(cdnUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(cdnUrl, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "image/webp,image/png,image/jpeg,image/*,*/*" },
      });
      clearTimeout(timer);
      if (res.ok) {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > 0) {
          return {
            buffer: Buffer.from(ab),
            contentType: res.headers.get("content-type") || "image/webp",
          };
        }
      }
    } catch {
      // Fall through to Supabase Storage download
    }
  }

  // 2. Fallback to Supabase Storage download (for legacy or uncached objects)
  try {
    const adminSupabase = createAdminClient();
    const { data, error } = await adminSupabase.storage.from(bucket).download(cleanPath);
    if (!error && data) {
      const ab = await data.arrayBuffer();
      if (ab.byteLength > 0) {
        return {
          buffer: Buffer.from(ab),
          contentType: data.type || "image/webp",
        };
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export interface SignedR2UploadOptions {
  expiresInSeconds?: number;
  contentType?: string;
  maxBytes?: number;
}

export interface SignedR2UploadResult {
  uploadUrl: string;
  publicUrl: string;
  r2Key: string;
  expiresAt: number;
  contentType: string;
  maxBytes: number;
}

/**
 * Builds the canonical HMAC-SHA256 signing string shared between Vercel (signer)
 * and Cloudflare Worker `supabase-media-proxy` (verifier).
 */
export function buildSignedR2CanonicalString(params: {
  r2Key: string;
  contentType: string;
  maxBytes: number;
  exp: number;
}): string {
  return `PUT\n${params.r2Key}\n${params.contentType}\n${params.maxBytes}\n${params.exp}`;
}

/**
 * Issues a short-lived HMAC-SHA256 signed upload URL targeting Cloudflare Worker
 * `PUT /internal/r2-signed/<r2Key>` so browsers/extensions can upload WebP images
 * directly to Cloudflare R2 with 0 Vercel image CPU and without exposing R2_WORKER_SECRET.
 */
export function createSignedR2UploadUrl(
  r2Key: string,
  options?: SignedR2UploadOptions
): SignedR2UploadResult | null {
  const secret = getR2WorkerSecret();
  if (!secret) return null;

  const cleanKey = r2Key.trim().replace(/^\/+/, "");
  if (!cleanKey || cleanKey.includes("..")) return null;

  const expiresInSeconds = Math.max(30, Math.min(options?.expiresInSeconds ?? 300, 900));
  const contentType = (options?.contentType || "image/webp").trim().toLowerCase();
  const maxBytes = Math.max(1024, Math.min(options?.maxBytes ?? 5 * 1024 * 1024, 15 * 1024 * 1024));
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;

  const canonical = buildSignedR2CanonicalString({
    r2Key: cleanKey,
    contentType,
    maxBytes,
    exp,
  });
  const sig = createHmac("sha256", secret).update(canonical).digest("hex");

  const encodedKey = encodeR2Path(cleanKey);
  const workerOrigin = getInternalWorkerOrigin();
  const cdnOrigin = getCdnOrigin();

  const qs = new URLSearchParams({
    exp: String(exp),
    ct: contentType,
    max: String(maxBytes),
    sig,
  });

  const uploadUrl = `${workerOrigin}/internal/r2-signed/${encodedKey}?${qs.toString()}`;
  const publicUrl = cleanKey.startsWith("cache/")
    ? `${cdnOrigin}/${encodedKey}`
    : `${cdnOrigin}/storage/v1/object/public/${encodedKey}`;

  return {
    uploadUrl,
    publicUrl,
    r2Key: cleanKey,
    expiresAt: exp,
    contentType,
    maxBytes,
  };
}

/**
 * Constant-time verification helper (mirrors the Cloudflare Worker Web Crypto check).
 */
export function verifySignedR2UploadSignature(params: {
  r2Key: string;
  contentType: string;
  maxBytes: number;
  exp: number;
  sig: string;
  nowEpochSeconds?: number;
}): boolean {
  const secret = getR2WorkerSecret();
  if (!secret) return false;
  const now = params.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(params.exp) || params.exp < now) return false;
  if (!/^[0-9a-f]{64}$/i.test(params.sig)) return false;

  const canonical = buildSignedR2CanonicalString({
    r2Key: params.r2Key,
    contentType: params.contentType,
    maxBytes: params.maxBytes,
    exp: params.exp,
  });
  const expected = createHmac("sha256", secret).update(canonical).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(params.sig.toLowerCase(), "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
