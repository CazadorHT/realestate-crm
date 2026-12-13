/**
 * Client-side WebP encoder (Full + Thumbnail + Optional VCC Watermark)
 * + Direct Cloudflare R2 Signed PUT Uploader for CRM PropertyImageUploader.
 *
 * Eliminates Vercel Fast Origin Transfer In & sharp Active CPU on /protected/properties/new
 * while producing identical Full (1920px WebP) + Thumb (800px WebP) assets stored directly in R2.
 */

export type ClientWatermarkPosition =
  | "southeast"
  | "southwest"
  | "northeast"
  | "northwest"
  | "center";

export type ClientWatermarkScale = "sm" | "md" | "lg";

export interface ClientWatermarkOptions {
  enabled: boolean;
  position: ClientWatermarkPosition;
  scale: ClientWatermarkScale;
}

export interface SignedUploadSlot {
  storagePath: string;
  thumbPath: string;
  publicUrl: string;
  mainUploadUrl: string;
  thumbUploadUrl: string;
  expiresAt: number;
  maxMainBytes: number;
  maxThumbBytes: number;
}

export interface EncodedWebpPair {
  mainBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}

const DEFAULT_MAIN_MAX_EDGE = 1920;
const DEFAULT_MAIN_QUALITY = 0.86;
const DEFAULT_THUMB_MAX_EDGE = 800;
const DEFAULT_THUMB_QUALITY = 0.80;
const MAX_SIGNED_MAIN_BYTES = 5 * 1024 * 1024;
const MAX_SIGNED_THUMB_BYTES = 1 * 1024 * 1024;
const SIGNED_BATCH_CHUNK_SIZE = 25;

const WATERMARK_SCALE_CONFIG: Record<
  ClientWatermarkScale,
  {
    boxW: number;
    boxH: number;
    imgW: number;
    imgH: number;
    padX: number;
    padY: number;
    rx: number;
    fontSize: number;
  }
> = {
  sm: { boxW: 170, boxH: 46, imgW: 148, imgH: 32, padX: 11, padY: 7, rx: 10, fontSize: 12 },
  md: { boxW: 220, boxH: 58, imgW: 192, imgH: 40, padX: 14, padY: 9, rx: 12, fontSize: 14 },
  lg: { boxW: 280, boxH: 74, imgW: 248, imgH: 52, padX: 16, padY: 11, rx: 14, fontSize: 17 },
};

/**
 * Computes resized dimensions preserving aspect ratio without upscaling.
 */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
): { width: number; height: number } {
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { width: 1, height: 1 };
  }
  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= maxEdge) {
    return { width: Math.round(srcWidth), height: Math.round(srcHeight) };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  };
}

/**
 * Validates that a storage path belongs strictly to the direct-R2 signed import namespace
 * (used by both client upload validation and server-side delete authorization).
 */
export function isValidDirectR2PropertyImagePath(storagePath: unknown): storagePath is string {
  return (
    typeof storagePath === "string" &&
    !storagePath.includes("..") &&
    /^vcc-import-v2\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/\d{2}(?:-thumb)?\.webp$/i.test(
      storagePath,
    )
  );
}

/**
 * Computes watermark pill box coordinates matching server-side Sharp placement.
 */
export function computeWatermarkRect(
  canvasWidth: number,
  canvasHeight: number,
  position: ClientWatermarkPosition,
  scale: ClientWatermarkScale,
): {
  x: number;
  y: number;
  boxW: number;
  boxH: number;
  imgX: number;
  imgY: number;
  imgW: number;
  imgH: number;
  rx: number;
  fontSize: number;
} {
  const cfg = WATERMARK_SCALE_CONFIG[scale] || WATERMARK_SCALE_CONFIG.sm;
  const safeW = Math.max(1, canvasWidth);
  const safeH = Math.max(1, canvasHeight);
  // Scale down proportionally if the image is narrower or shorter than the watermark pill
  const maxAllowedW = Math.max(1, Math.floor(safeW * 0.65));
  const maxAllowedH = Math.max(1, Math.floor(safeH * 0.65));
  const shrink = Math.min(1, maxAllowedW / cfg.boxW, maxAllowedH / cfg.boxH);

  const boxW = Math.max(1, Math.round(cfg.boxW * shrink));
  const boxH = Math.max(1, Math.round(cfg.boxH * shrink));
  const imgW = Math.max(1, Math.round(cfg.imgW * shrink));
  const imgH = Math.max(1, Math.round(cfg.imgH * shrink));
  const padX = Math.round(cfg.padX * shrink);
  const padY = Math.round(cfg.padY * shrink);
  const rx = Math.round(cfg.rx * shrink);
  const fontSize = Math.max(8, Math.round(cfg.fontSize * shrink));
  const margin = Math.min(Math.round(20 * shrink), Math.floor(Math.min(safeW - boxW, safeH - boxH) / 2));

  let x = Math.max(0, margin);
  let y = Math.max(0, margin);
  switch (position) {
    case "southeast":
      x = Math.max(0, safeW - boxW - Math.max(0, margin));
      y = Math.max(0, safeH - boxH - Math.max(0, margin));
      break;
    case "southwest":
      x = Math.max(0, margin);
      y = Math.max(0, safeH - boxH - Math.max(0, margin));
      break;
    case "northeast":
      x = Math.max(0, safeW - boxW - Math.max(0, margin));
      y = Math.max(0, margin);
      break;
    case "northwest":
      x = Math.max(0, margin);
      y = Math.max(0, margin);
      break;
    case "center":
    default:
      x = Math.max(0, Math.round((safeW - boxW) / 2));
      y = Math.max(0, Math.round((safeH - boxH) / 2));
      break;
  }

  return {
    x,
    y,
    boxW,
    boxH,
    imgX: x + padX,
    imgY: y + padY,
    imgW,
    imgH,
    rx,
    fontSize,
  };
}

/**
 * Splits a requested file count into valid <= maxChunk batches for /api/extension/upload-urls.
 */
export function chunkCounts(total: number, maxChunk = SIGNED_BATCH_CHUNK_SIZE): number[] {
  if (!Number.isFinite(total) || total <= 0) return [];
  const safeMax = Math.max(1, Math.floor(maxChunk));
  const chunks: number[] = [];
  let remaining = Math.floor(total);
  while (remaining > 0) {
    const take = Math.min(remaining, safeMax);
    chunks.push(take);
    remaining -= take;
  }
  return chunks;
}

// Cached brand watermark logo bitmap in browser memory (loaded once per session)
let cachedWatermarkLogoPromise: Promise<HTMLImageElement | null> | null = null;

function loadWatermarkLogo(): Promise<HTMLImageElement | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (cachedWatermarkLogoPromise) return cachedWatermarkLogoPromise;

  cachedWatermarkLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => {
      cachedWatermarkLogoPromise = null;
      resolve(null);
    };
    img.src = "/images/branding/vcc-asset/png/logo-light.png";
  });

  return cachedWatermarkLogoPromise;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

async function encodeCanvasToWebp(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  quality: number,
  watermark?: ClientWatermarkOptions,
): Promise<Blob | null> {
  const logoImg = watermark?.enabled ? await loadWatermarkLogo() : null;

  const drawFrame = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);

    if (watermark?.enabled) {
      const rect = computeWatermarkRect(width, height, watermark.position, watermark.scale);
      ctx.save();
      drawRoundedRectPath(ctx, rect.x, rect.y, rect.boxW, rect.boxH, rect.rx);
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fill();

      if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
        // Fit logo cleanly inside rect.imgW x rect.imgH preserving aspect ratio
        const logoRatio = Math.min(rect.imgW / logoImg.naturalWidth, rect.imgH / logoImg.naturalHeight);
        const drawW = logoImg.naturalWidth * logoRatio;
        const drawH = logoImg.naturalHeight * logoRatio;
        const drawX = rect.imgX + (rect.imgW - drawW) / 2;
        const drawY = rect.imgY + (rect.imgH - drawH) / 2;
        ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${rect.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("VCC ASSET", rect.x + rect.boxW / 2, rect.y + rect.boxH / 2);
      }
      ctx.restore();
    }
  };

  if (typeof OffscreenCanvas !== "undefined") {
    const offscreen = new OffscreenCanvas(width, height);
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;
    drawFrame(ctx);
    const blob = await offscreen.convertToBlob({ type: "image/webp", quality });
    return blob.type === "image/webp" ? blob : null;
  }

  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    drawFrame(ctx);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/webp", quality),
    );
    return blob && blob.type === "image/webp" ? blob : null;
  }

  return null;
}

/**
 * Decodes an image File once in the browser and encodes both Full (1920px WebP, optional watermark)
 * and Thumbnail (800px WebP, no watermark) blobs.
 */
export async function encodePropertyImagePairInBrowser(
  file: File,
  watermark?: ClientWatermarkOptions,
): Promise<EncodedWebpPair | null> {
  if (typeof createImageBitmap !== "function") return null;

  let sourceBitmap: ImageBitmap | null = null;
  try {
    sourceBitmap = await createImageBitmap(file);
    const mainDims = computeTargetDimensions(
      sourceBitmap.width,
      sourceBitmap.height,
      DEFAULT_MAIN_MAX_EDGE,
    );
    const thumbDims = computeTargetDimensions(
      sourceBitmap.width,
      sourceBitmap.height,
      DEFAULT_THUMB_MAX_EDGE,
    );

    let mainBlob = await encodeCanvasToWebp(
      sourceBitmap,
      mainDims.width,
      mainDims.height,
      DEFAULT_MAIN_QUALITY,
      watermark,
    );
    if (!mainBlob) return null;

    if (mainBlob.size > MAX_SIGNED_MAIN_BYTES) {
      mainBlob = await encodeCanvasToWebp(
        sourceBitmap,
        mainDims.width,
        mainDims.height,
        0.72,
        watermark,
      );
      if (!mainBlob || mainBlob.size > MAX_SIGNED_MAIN_BYTES) return null;
    }

    let thumbBlob = await encodeCanvasToWebp(
      sourceBitmap,
      thumbDims.width,
      thumbDims.height,
      DEFAULT_THUMB_QUALITY,
    );
    if (!thumbBlob) return null;

    if (thumbBlob.size > MAX_SIGNED_THUMB_BYTES) {
      thumbBlob = await encodeCanvasToWebp(
        sourceBitmap,
        thumbDims.width,
        thumbDims.height,
        0.68,
      );
      if (!thumbBlob || thumbBlob.size > MAX_SIGNED_THUMB_BYTES) return null;
    }

    return {
      mainBlob,
      thumbBlob,
      width: mainDims.width,
      height: mainDims.height,
    };
  } catch (err) {
    console.warn("[ClientR2Upload] Browser WebP encoding failed, will fallback:", err);
    return null;
  } finally {
    sourceBitmap?.close();
  }
}

/**
 * Requests HMAC-signed direct R2 upload URLs for `count` images from /api/extension/upload-urls.
 * Automatically chunks requests > 25 to respect route caps.
 */
export async function requestSignedPropertyUploadSlots(
  count: number,
): Promise<SignedUploadSlot[] | null> {
  const batches = chunkCounts(count, SIGNED_BATCH_CHUNK_SIZE);
  if (batches.length === 0) return [];

  const allSlots: SignedUploadSlot[] = [];
  for (const batchCount of batches) {
    try {
      const res = await fetch("/api/extension/upload-urls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "signed", count: batchCount }),
      });
      if (!res.ok) {
        console.warn(`[ClientR2Upload] Signed URL request failed: HTTP ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { ok?: boolean; uploads?: SignedUploadSlot[] };
      if (!json?.ok || !Array.isArray(json.uploads) || json.uploads.length < batchCount) {
        return null;
      }
      allSlots.push(...json.uploads.slice(0, batchCount));
    } catch (err) {
      console.warn("[ClientR2Upload] Signed URL request error:", err);
      return null;
    }
  }

  return allSlots;
}

async function putWebpToSignedUrl(url: string, blob: Blob, retries = 1): Promise<boolean> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "image/webp" },
        body: blob,
      });
      if (res.ok) return true;
      const errBody = await res.text().catch(() => "");
      console.warn(
        `[ClientR2Upload] PUT failed (attempt ${attempt + 1}/${retries + 1}): HTTP ${res.status} ${errBody.slice(0, 120)}`,
      );
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        return false; // Client/signature error won't succeed on retry
      }
    } catch (err) {
      console.warn(`[ClientR2Upload] PUT network error (attempt ${attempt + 1}/${retries + 1}):`, err);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return false;
}

/**
 * Encodes & uploads one image pair (main + thumb) directly to Cloudflare R2 using a pre-issued slot.
 * Returns { path, publicUrl } on full success (both main & thumb uploaded), or null to trigger fallback.
 */
export async function uploadPropertyImageDirectToR2(
  file: File,
  slot: SignedUploadSlot,
  watermark?: ClientWatermarkOptions,
): Promise<{ path: string; publicUrl: string } | null> {
  const encoded = await encodePropertyImagePairInBrowser(file, watermark);
  if (!encoded) return null;

  if (encoded.mainBlob.size > slot.maxMainBytes || encoded.thumbBlob.size > slot.maxThumbBytes) {
    return null;
  }

  const [mainOk, thumbOk] = await Promise.all([
    putWebpToSignedUrl(slot.mainUploadUrl, encoded.mainBlob, 1),
    putWebpToSignedUrl(slot.thumbUploadUrl, encoded.thumbBlob, 1),
  ]);

  if (!mainOk || !thumbOk) return null;

  return {
    path: slot.storagePath,
    publicUrl: slot.publicUrl,
  };
}
