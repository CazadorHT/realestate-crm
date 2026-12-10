import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { requireAuthContext } from "@/lib/authz";

export const maxDuration = 60;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_SIGNED_MAIN_BYTES = 5 * 1024 * 1024;
const MAX_SIGNED_THUMB_BYTES = 1 * 1024 * 1024;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

async function isAuthorizedRequest(req: NextRequest): Promise<boolean> {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  const authHeader = req.headers.get("authorization") || "";
  const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (expectedToken && provided && provided === expectedToken) {
    return true;
  }
  try {
    const { user } = await requireAuthContext();
    return Boolean(user);
  } catch {
    return false;
  }
}

function isSafeExternalImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "0.0.0.0" ||
      h === "::1" ||
      h === "[::1]" ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const authorized = await isAuthorizedRequest(req);
    if (!authorized) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
    }

    const body = (await req.json()) as {
      mode?: "signed" | "server";
      count?: number;
      urls?: string[];
    };

    // Fast path (0 sharp CPU on Vercel): Issue short-lived HMAC signed Worker upload URLs
    // so the Chrome Extension can convert WebP locally and PUT directly to Cloudflare R2.
    if (body.mode === "signed" || (typeof body.count === "number" && !Array.isArray(body.urls))) {
      const requestedCount = Math.floor(Number(body.count || 0));
      if (!Number.isFinite(requestedCount) || requestedCount < 1 || requestedCount > 30) {
        return NextResponse.json(
          { ok: false, error: "count must be between 1 and 30" },
          { status: 400, headers: CORS_HEADERS },
        );
      }

      const { createSignedR2UploadUrl, isR2WorkerConfigured } = await import("@/lib/r2-worker");
      if (!isR2WorkerConfigured()) {
        return NextResponse.json(
          { ok: false, error: "R2 Worker is not configured on server" },
          { status: 503, headers: CORS_HEADERS },
        );
      }

      const batchId = randomUUID();
      const expiresInSeconds = 300;
      const uploads = [];

      for (let i = 0; i < requestedCount; i++) {
        const num = String(i + 1).padStart(2, "0");
        const storagePath = `vcc-import-v2/${batchId}/${num}.webp`;
        const thumbPath = `vcc-import-v2/${batchId}/${num}-thumb.webp`;
        const mainSigned = createSignedR2UploadUrl(`property-images/${storagePath}`, {
          expiresInSeconds,
          contentType: "image/webp",
          maxBytes: MAX_SIGNED_MAIN_BYTES,
        });
        const thumbSigned = createSignedR2UploadUrl(`property-images/${thumbPath}`, {
          expiresInSeconds,
          contentType: "image/webp",
          maxBytes: MAX_SIGNED_THUMB_BYTES,
        });

        if (!mainSigned || !thumbSigned) {
          return NextResponse.json(
            { ok: false, error: "Failed to generate signed upload URLs" },
            { status: 500, headers: CORS_HEADERS },
          );
        }

        uploads.push({
          index: i,
          storagePath,
          thumbPath,
          mainUploadUrl: mainSigned.uploadUrl,
          thumbUploadUrl: thumbSigned.uploadUrl,
          publicUrl: mainSigned.publicUrl,
          thumbPublicUrl: thumbSigned.publicUrl,
        });
      }

      return NextResponse.json(
        {
          ok: true,
          mode: "signed",
          batchId,
          expiresInSeconds,
          uploads,
        },
        { headers: CORS_HEADERS },
      );
    }

    const uniqueUrls = Array.from(
      new Set((body.urls ?? []).filter((u) => typeof u === "string" && isSafeExternalImageUrl(u))),
    ).slice(0, 30);

    if (uniqueUrls.length === 0) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบลิงก์รูปภาพที่ถูกต้อง" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const batchId = randomUUID();
    const uploadedPaths: string[] = [];

    const BATCH_SIZE = 4;
    for (let i = 0; i < uniqueUrls.length; i += BATCH_SIZE) {
      const batch = uniqueUrls.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async (url, idx) => {
          const num = String(i + idx + 1).padStart(2, "0");
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 12000);
            const res = await fetch(url, {
              signal: controller.signal,
              headers: {
                "User-Agent":
                  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
              },
            });
            clearTimeout(timer);
            if (!res.ok) return null;

            const contentLength = Number(res.headers.get("content-length") || 0);
            if (contentLength > MAX_IMAGE_BYTES) return null;

            const rawBuf = Buffer.from(await res.arrayBuffer());
            if (rawBuf.length < 2000 || rawBuf.length > MAX_IMAGE_BYTES) return null;

            const [webpBuf, thumbBuf] = await Promise.all([
              sharp(rawBuf)
                .rotate()
                .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
                .webp({ quality: 84 })
                .toBuffer(),
              sharp(rawBuf)
                .rotate()
                .resize({ width: 720, height: 720, fit: "inside", withoutEnlargement: true })
                .webp({ quality: 78 })
                .toBuffer(),
            ]);

            // Use vcc-import-v2/ prefix so getThumbnailUrl() serves -thumb.webp without breaking legacy vcc-import/ assets
            const storagePath = `vcc-import-v2/${batchId}/${num}.webp`;
            const thumbPath = `vcc-import-v2/${batchId}/${num}-thumb.webp`;
            const { uploadPropertyImageR2First } = await import("@/lib/r2-worker");
            const [mainRes] = await Promise.all([
              uploadPropertyImageR2First(storagePath, webpBuf, "image/webp", { upsert: true }),
              uploadPropertyImageR2First(thumbPath, thumbBuf, "image/webp", { upsert: true }).catch(
                () => ({ ok: false, storedInR2: false })
              ),
            ]);

            if (!mainRes.ok) return null;
            return storagePath;
          } catch {
            return null;
          }
        }),
      );

      for (const p of results) {
        if (p) uploadedPaths.push(p);
      }
    }

    return NextResponse.json(
      {
        ok: uploadedPaths.length > 0,
        paths: uploadedPaths,
        count: uploadedPaths.length,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[UploadUrls] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
