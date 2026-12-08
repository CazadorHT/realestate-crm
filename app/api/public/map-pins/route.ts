import { after, NextRequest, NextResponse } from "next/server";
import {
  getPublicMapPins,
  invalidateMapPinsMemoryCache,
} from "@/lib/services/map-pins";
import { isR2WorkerConfigured, uploadToR2 } from "@/lib/r2-worker";

/**
 * Lightweight Full-Inventory Map Pins Endpoint (~20 KB compressed)
 * - Strictly separated from paginated card API (/api/public/properties?limit=12)
 * - Backed by 1-year Next.js Data Cache + Cloudflare Edge Cache
 * - Client filters & clusters in browser memory (0 extra requests on pan/zoom/filter)
 */
export async function GET(request: NextRequest) {
  try {
    const isCacheBust =
      request.nextUrl.searchParams.get("fresh") === "1" ||
      request.nextUrl.searchParams.has("v");
    if (isCacheBust || process.env.NODE_ENV === "development") {
      invalidateMapPinsMemoryCache();
    }
    const payload = await getPublicMapPins();
    const shouldCacheOnCdn = payload.pins.length > 0 && !isCacheBust;

    // Opportunistically warm/refresh static R2 snapshot after response is sent
    // so Vercel keeps the function alive until the R2 PUT completes (no AbortError)
    if (payload.pins.length > 0 && isR2WorkerConfigured()) {
      const serialized = JSON.stringify(payload);
      after(async () => {
        await uploadToR2(
          "cache/map-pins.json",
          serialized,
          "application/json; charset=utf-8",
          "public, max-age=60, s-maxage=31536000, stale-while-revalidate=86400"
        );
      });
    }

    const headers: Record<string, string> = shouldCacheOnCdn
      ? {
          // Browser: always revalidate (max-age=0) — browser cache cannot be purged on-demand.
          "Cache-Control":
            "public, max-age=0, must-revalidate, s-maxage=2592000, stale-while-revalidate=31536000",
          // Vercel Edge CDN: consumes this header and strips s-maxage from Cache-Control downstream
          "Vercel-CDN-Cache-Control":
            "public, s-maxage=2592000, stale-while-revalidate=31536000",
          // Cloudflare Edge CDN (RFC 9213): passed through untouched by Vercel, purged by revalidatePropertyPublicCache
          "Cloudflare-CDN-Cache-Control":
            "public, max-age=2592000, stale-while-revalidate=31536000",
        }
      : {
          "Cache-Control": "no-cache, no-store, must-revalidate",
        };

    return NextResponse.json(payload, { headers });
  } catch (error) {
    console.error("[API /api/public/map-pins] Error:", error);
    return NextResponse.json(
      { pins: [], stations: [], generatedAt: Date.now() },
      {
        status: 200,
        headers: { "Cache-Control": "no-cache, no-store, must-revalidate" },
      }
    );
  }
}
