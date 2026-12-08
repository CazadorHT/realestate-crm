import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { requireAuthContext } from "@/lib/authz";

export const maxDuration = 60;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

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
    const { user } = await requireAuthContext();
    if (!user) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as { urls?: string[] };
    const uniqueUrls = Array.from(
      new Set((body.urls ?? []).filter((u) => typeof u === "string" && isSafeExternalImageUrl(u))),
    ).slice(0, 30);

    if (uniqueUrls.length === 0) {
      return NextResponse.json({ ok: false, error: "ไม่พบลิงก์รูปภาพที่ถูกต้อง" }, { status: 400 });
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

    return NextResponse.json({
      ok: uploadedPaths.length > 0,
      paths: uploadedPaths,
      count: uploadedPaths.length,
    });
  } catch (err) {
    console.error("[UploadUrls] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 },
    );
  }
}
