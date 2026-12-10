import { after, NextRequest } from "next/server";
import { gzipSync } from "zlib";
import { generateLivingInsiderXML } from "@/lib/services/syndication";
import { generateMetaCatalogFeed } from "@/lib/services/meta-catalog";
import { isR2WorkerConfigured, uploadToR2 } from "@/lib/r2-worker";

function getCdnOrigin(): string {
  const explicit = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const base = explicit && explicit !== "none" ? explicit : "https://cdn.vccasset.com";
  const cleaned = base.replace(/\/+$/, "");
  return cleaned.startsWith("http") ? cleaned : `https://${cleaned}`;
}

async function fetchR2CachedFeed(r2CachePath: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${getCdnOrigin()}/${r2CachePath}`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const xml = await res.text();
    if (xml && xml.length > 200 && (xml.includes("<listing") || xml.includes("<item") || xml.includes("<property"))) {
      return xml;
    }
    return null;
  } catch {
    return null;
  }
}

function isValidFeedXml(xml: string): boolean {
  return Boolean(
    xml &&
      xml.length > 200 &&
      (xml.includes("<listing") || xml.includes("<item") || xml.includes("<property"))
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ portal: string }> },
) {
  const { portal: portalParam } = await params;
  const portal = portalParam.toLowerCase();

  const searchParams = req.nextUrl.searchParams;
  const isForceRefresh =
    searchParams.get("refresh") === "1" ||
    searchParams.get("force") === "1" ||
    searchParams.get("bypass") === "1";

  const acceptEncoding = req.headers.get("accept-encoding") || "";
  const supportsGzip = acceptEncoding.includes("gzip");

  const cacheControlHeader = isForceRefresh
    ? "no-cache, no-store, must-revalidate"
    : "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400";

  const createCompressedResponse = (xml: string, cacheStatus: string) => {
    if (supportsGzip) {
      const gzipped = gzipSync(Buffer.from(xml, "utf-8"));
      return new Response(gzipped, {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Content-Encoding": "gzip",
          "Cache-Control": cacheControlHeader,
          "X-Feed-Cache": cacheStatus,
        },
      });
    }

    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": cacheControlHeader,
        "X-Feed-Cache": cacheStatus,
      },
    });
  };

  try {
    if (portal === "meta" || portal === "facebook" || portal === "instagram") {
      if (!isForceRefresh) {
        const cachedXml = await fetchR2CachedFeed("cache/feed-meta.xml");
        if (cachedXml) return createCompressedResponse(cachedXml, "R2-HIT");
      }

      const xml = await generateMetaCatalogFeed(isForceRefresh);
      if (isValidFeedXml(xml) && isR2WorkerConfigured()) {
        after(async () => {
          await uploadToR2(
            "cache/feed-meta.xml",
            xml,
            "application/xml; charset=utf-8",
            "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400"
          );
        });
      }
      return createCompressedResponse(xml, "ORIGIN");
    }

    if (portal === "livinginsider") {
      if (!isForceRefresh) {
        const cachedXml = await fetchR2CachedFeed("cache/feed-livinginsider.xml");
        if (cachedXml) return createCompressedResponse(cachedXml, "R2-HIT");
      }

      const xml = await generateLivingInsiderXML();
      if (isValidFeedXml(xml) && isR2WorkerConfigured()) {
        after(async () => {
          await uploadToR2(
            "cache/feed-livinginsider.xml",
            xml,
            "application/xml; charset=utf-8",
            "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400"
          );
        });
      }
      return createCompressedResponse(xml, "ORIGIN");
    }

    return new Response("Portal not supported", { status: 404 });
  } catch (error) {
    console.error(`Error generating feed for ${portal}:`, error);
    return new Response("Internal Server Error", { status: 500 });
  }
}
