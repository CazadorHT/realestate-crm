import { NextResponse } from "next/server";
import { getTransitLinesWithStations } from "@/features/public/stations";

/**
 * Public Edge-Cached Transit Lines API (`GET /api/public/transit-lines`)
 * Replaces the client-side Server Action call in `PublicFooter.tsx` so public pages
 * no longer fire `POST <page-url>` (`cache: BYPASS`) on every visit.
 * Cached for 24h on Cloudflare Edge (Rule #7 `/api/public/`) + 1 year in Next.js Data Cache.
 */
export async function GET() {
  try {
    const lines = await getTransitLinesWithStations();
    return NextResponse.json(lines, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
        "CDN-Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch (err) {
    console.error("[GET /api/public/transit-lines] Error:", err);
    return NextResponse.json([], {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
