const SUPABASE_ORIGIN = "https://qaihjhvdwfafawezxivb.supabase.co";
const APP_ORIGIN = "https://vccasset.com";
const PUBLIC_PREFIX = "/storage/v1/object/public/";
const INTERNAL_R2_PREFIX = "/internal/r2/";
const INTERNAL_R2_SIGNED_PREFIX = "/internal/r2-signed/";
const OG_PROPERTY_PATH = "/og/property";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_BUCKETS = new Set([
  "property-images",
  "blog-images",
  "service-images",
  "avatars",
  "user-assets",
]);

const ALLOWED_CACHE_JSON = new Set([
  "/cache/map-pins.json",
  "/cache/search-suggestions.json",
  "/cache/popular-areas.json",
  "/cache/feed-meta.xml",
  "/cache/feed-livinginsider.xml",
]);

const SIGNED_UPLOAD_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

const ALLOWED_SIGNED_PREFIXES = ["property-images/vcc-import-v2/"];
const ALLOWED_SIGNED_CONTENT_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

function isAuthorizedInternal(request, env) {
  const secret = env.INTERNAL_UPLOAD_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("Authorization") || "";
  return auth === `Bearer ${secret}`;
}

function hexToBytes(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/i.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function handleSignedR2Upload(request, env, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: SIGNED_UPLOAD_CORS_HEADERS });
  }

  if (request.method !== "PUT") {
    return new Response(JSON.stringify({ ok: false, error: "Method Not Allowed" }), {
      status: 405,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const secret = (env.INTERNAL_UPLOAD_SECRET || "").trim();
  if (!secret || !env.MEDIA_CACHE) {
    return new Response(JSON.stringify({ ok: false, error: "Worker R2 not configured" }), {
      status: 500,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const rawKey = url.pathname.slice(INTERNAL_R2_SIGNED_PREFIX.length);
  let r2Key = "";
  try {
    r2Key = rawKey
      .split("/")
      .filter(Boolean)
      .map((seg) => decodeURIComponent(seg))
      .join("/");
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid key encoding" }), {
      status: 400,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  if (
    !r2Key ||
    r2Key.length > 512 ||
    r2Key.includes("..") ||
    !ALLOWED_SIGNED_PREFIXES.some((prefix) => r2Key.startsWith(prefix))
  ) {
    return new Response(JSON.stringify({ ok: false, error: "Forbidden upload prefix" }), {
      status: 403,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const exp = Number(url.searchParams.get("exp"));
  const ct = (url.searchParams.get("ct") || "").trim().toLowerCase();
  const maxBytes = Number(url.searchParams.get("max"));
  const sigHex = url.searchParams.get("sig") || "";

  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(exp) || exp < now) {
    return new Response(JSON.stringify({ ok: false, error: "Upload URL expired" }), {
      status: 403,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  if (
    !ALLOWED_SIGNED_CONTENT_TYPES.has(ct) ||
    !Number.isFinite(maxBytes) ||
    maxBytes < 1024 ||
    maxBytes > 15 * 1024 * 1024
  ) {
    return new Response(JSON.stringify({ ok: false, error: "Invalid upload constraints" }), {
      status: 400,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes) {
    return new Response(JSON.stringify({ ok: false, error: "Invalid signature format" }), {
      status: 403,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const canonical = `PUT\n${r2Key}\n${ct}\n${maxBytes}\n${exp}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    cryptoKey,
    sigBytes,
    new TextEncoder().encode(canonical)
  );
  if (!valid) {
    return new Response(JSON.stringify({ ok: false, error: "Invalid signature" }), {
      status: 403,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const reqCt = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (reqCt && reqCt !== ct) {
    return new Response(JSON.stringify({ ok: false, error: "Content-Type mismatch" }), {
      status: 415,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const buf = await request.arrayBuffer();
  if (buf.byteLength < 100 || buf.byteLength > maxBytes) {
    return new Response(JSON.stringify({ ok: false, error: "Payload size out of bounds" }), {
      status: 413,
      headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  await env.MEDIA_CACHE.put(r2Key, buf, {
    httpMetadata: {
      contentType: ct,
      cacheControl: "public, max-age=31536000, immutable",
    },
  });

  return new Response(JSON.stringify({ ok: true, key: r2Key, bytes: buf.byteLength }), {
    status: 200,
    headers: { ...SIGNED_UPLOAD_CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input) {
  const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Global R2 Read-Through Cache for `/og/property?...`
 * Generates each property OG image on Vercel ONCE globally across all 300+ Cloudflare PoPs,
 * saving ~285 MB/day of Vercel Fast Origin Transfer and ~2m/day of Fluid Active CPU.
 */
async function handleOgPropertyProxy(request, env, ctx, url, cache) {
  if (url.search.length > 2400) {
    return new Response("Bad Request", { status: 400 });
  }
  const propId = (url.searchParams.get("id") || "").trim();
  if (!UUID_RE.test(propId)) {
    return new Response("Not Found", {
      status: 404,
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  }

  // Canonicalize query params for deterministic cache key
  const sortedEntries = Array.from(url.searchParams.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const canonicalQuery = new URLSearchParams(sortedEntries).toString();
  const hash = (await sha256Hex(canonicalQuery)).slice(0, 24);
  const r2Key = `og-cache/${propId.toLowerCase()}/${hash}.jpg`;
  const cacheKey = new Request(`https://${url.host}${OG_PROPERTY_PATH}?${canonicalQuery}`, {
    method: "GET",
  });

  // 1. Edge PoP Cache HIT (0ms, 0 R2, 0 Vercel)
  const edgeCached = await cache.match(cacheKey);
  if (edgeCached) {
    return request.method === "HEAD"
      ? new Response(null, { status: edgeCached.status, headers: edgeCached.headers })
      : edgeCached;
  }

  // 2. R2 Global Cache HIT (across all 300+ PoPs — 0 Vercel Transfer, 0 Vercel CPU)
  if (env.MEDIA_CACHE) {
    const r2Obj = await env.MEDIA_CACHE.get(r2Key);
    if (r2Obj) {
      const headers = new Headers();
      r2Obj.writeHttpMetadata(headers);
      if (!headers.get("Content-Type")) headers.set("Content-Type", "image/jpeg");
      headers.set("ETag", r2Obj.httpEtag);
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      headers.set("X-Media-Cache", "R2-OG-HIT");

      const resp = new Response(r2Obj.body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return request.method === "HEAD"
        ? new Response(null, { status: 200, headers })
        : resp;
    }
  }

  // 3. One-Time Origin Fill from Vercel `/api/og/property`
  const originUrl = `${APP_ORIGIN}/api/og/property?${canonicalQuery}`;
  const originRes = await fetch(originUrl, {
    method: "GET",
    headers: { Accept: "image/jpeg,image/png,image/*,*/*;q=0.8" },
  });

  if (!originRes.ok) {
    return new Response("OG Unavailable", {
      status: originRes.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const contentType = (originRes.headers.get("Content-Type") || "image/jpeg").toLowerCase();
  const buf = await originRes.arrayBuffer();
  const isRasterImage =
    (contentType.startsWith("image/jpeg") ||
      contentType.startsWith("image/png") ||
      contentType.startsWith("image/webp")) &&
    buf.byteLength > 1000;

  const outHeaders = new Headers();
  outHeaders.set("Content-Type", contentType);
  outHeaders.set("Access-Control-Allow-Origin", "*");
  outHeaders.set(
    "Cache-Control",
    isRasterImage ? "public, max-age=31536000, s-maxage=31536000, immutable" : "public, max-age=300"
  );
  outHeaders.set("X-Media-Cache", isRasterImage ? "OG-ORIGIN-FILL" : "OG-FALLBACK");

  if (isRasterImage && env.MEDIA_CACHE) {
    ctx.waitUntil(
      env.MEDIA_CACHE.put(r2Key, buf, {
        httpMetadata: {
          contentType,
          cacheControl: "public, max-age=31536000, immutable",
        },
      })
    );
  }

  const finalResp = new Response(buf, { status: 200, headers: outHeaders });
  if (isRasterImage) {
    ctx.waitUntil(cache.put(cacheKey, finalResp.clone()));
  }
  return request.method === "HEAD"
    ? new Response(null, { status: 200, headers: outHeaders })
    : finalResp;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cache = caches.default;

    // 0a. Signed Direct R2 Upload API for Chrome Extension (HMAC-SHA256 via INTERNAL_UPLOAD_SECRET)
    if (url.pathname.startsWith(INTERNAL_R2_SIGNED_PREFIX)) {
      return handleSignedR2Upload(request, env, url);
    }

    // 0b. Internal R2 Write/Delete API (protected by INTERNAL_UPLOAD_SECRET)
    if (url.pathname.startsWith(INTERNAL_R2_PREFIX)) {
      if (!isAuthorizedInternal(request, env)) {
        return new Response("Unauthorized", { status: 401 });
      }
      if (!env.MEDIA_CACHE) {
        return new Response("R2 binding missing", { status: 500 });
      }

      const r2Key = url.pathname.slice(INTERNAL_R2_PREFIX.length).replace(/^\/+/, "");
      if (!r2Key || r2Key.length > 512 || r2Key.includes("..")) {
        return new Response("Invalid key", { status: 400 });
      }

      if (request.method === "PUT") {
        const buf = await request.arrayBuffer();
        const contentType = request.headers.get("Content-Type") || "application/octet-stream";
        const cacheControl =
          request.headers.get("X-R2-Cache-Control") ||
          "public, max-age=31536000, immutable";

        await env.MEDIA_CACHE.put(r2Key, buf, {
          httpMetadata: { contentType, cacheControl },
        });

        // ล้าง Edge cache ของ PoP นี้ทันทีเมื่ออัปเดตไฟล์ snapshot (เช่น cache/*.json)
        if (r2Key.startsWith("cache/")) {
          const publicCacheKey = new Request(`https://${url.host}/${r2Key}`, { method: "GET" });
          ctx.waitUntil(cache.delete(publicCacheKey));
        }

        return new Response(JSON.stringify({ ok: true, key: r2Key, bytes: buf.byteLength }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (request.method === "DELETE") {
        await env.MEDIA_CACHE.delete(r2Key);
        const publicPath = r2Key.startsWith("cache/")
          ? `/${r2Key}`
          : `${PUBLIC_PREFIX}${r2Key}`;
        ctx.waitUntil(
          cache.delete(new Request(`https://${url.host}${publicPath}`, { method: "GET" }))
        );
        return new Response(JSON.stringify({ ok: true, deleted: r2Key }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response("Method Not Allowed", { status: 405 });
    }

    // 1. รับเฉพาะ GET และ HEAD สำหรับ Public Routes
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    // 1a. Global R2 Read-Through Cache for Dynamic OG Images (`/og/property?...`)
    if (url.pathname === OG_PROPERTY_PATH) {
      return handleOgPropertyProxy(request, env, ctx, url, cache);
    }

    // 1b. Static JSON/XML Snapshots จาก R2 (map-pins, search-suggestions, popular-areas, feeds)
    if (ALLOWED_CACHE_JSON.has(url.pathname)) {
      if (!env.MEDIA_CACHE) {
        return new Response("Not Found", { status: 404 });
      }

      const cacheKey = new Request(`https://${url.host}${url.pathname}`, { method: "GET" });
      const cached = await cache.match(cacheKey);
      if (cached) {
        return request.method === "HEAD"
          ? new Response(null, { status: cached.status, headers: cached.headers })
          : cached;
      }

      const r2Key = url.pathname.slice(1); // "cache/..."
      const obj = await env.MEDIA_CACHE.get(r2Key);
      if (!obj) {
        return new Response("Not Found", {
          status: 404,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
          },
        });
      }

      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set(
        "Content-Type",
        url.pathname.endsWith(".xml")
          ? "application/xml; charset=utf-8"
          : "application/json; charset=utf-8"
      );
      headers.set("ETag", obj.httpEtag);
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=86400");
      headers.set("X-Media-Cache", "R2-JSON-HIT");

      const resp = new Response(obj.body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return request.method === "HEAD"
        ? new Response(null, { status: 200, headers })
        : resp;
    }

    // 2. Public Media Proxy (/storage/v1/object/public/*)
    if (url.pathname.length > 512 || !url.pathname.startsWith(PUBLIC_PREFIX)) {
      return new Response("Not Found", {
        status: 404,
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    }

    const restPath = url.pathname.slice(PUBLIC_PREFIX.length);
    const slashIdx = restPath.indexOf("/");
    const bucket = slashIdx > 0 ? restPath.slice(0, slashIdx) : "";
    const objectPath = slashIdx > 0 ? restPath.slice(slashIdx + 1) : "";

    if (!ALLOWED_BUCKETS.has(bucket) || !objectPath) {
      return new Response("Not Found", {
        status: 404,
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    }

    const cacheKey = new Request(`https://${url.host}${url.pathname}`, { method: "GET" });

    // 3. Edge Cache HIT (เร็วสุด — 0 subrequest)
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      return request.method === "HEAD"
        ? new Response(null, { status: cachedResponse.status, headers: cachedResponse.headers })
        : cachedResponse;
    }

    // 4. R2 Global Read-Through Cache HIT (ข้าม Data Center ทั่วโลก — 0 byte จาก Supabase)
    const r2Key = `${bucket}/${objectPath}`;
    if (env.MEDIA_CACHE) {
      const r2Obj = await env.MEDIA_CACHE.get(r2Key);
      if (r2Obj) {
        const r2Headers = new Headers();
        r2Obj.writeHttpMetadata(r2Headers);
        r2Headers.set("ETag", r2Obj.httpEtag);
        r2Headers.set("Access-Control-Allow-Origin", "*");
        r2Headers.set("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
        r2Headers.set("X-Media-Cache", "R2-HIT");

        const r2Resp = new Response(r2Obj.body, { status: 200, headers: r2Headers });
        ctx.waitUntil(cache.put(cacheKey, r2Resp.clone()));
        return request.method === "HEAD"
          ? new Response(null, { status: 200, headers: r2Headers })
          : r2Resp;
      }
    }

    // 5. Origin Fill จาก Supabase Storage (ดึงแค่ครั้งเดียวตลอดกาล แล้วเก็บลง R2)
    const targetUrl = `${SUPABASE_ORIGIN}${url.pathname}`;
    const originResponse = await fetch(targetUrl, {
      method: "GET",
      headers: { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
      cf: {
        cacheEverything: true,
        cacheTtlByStatus: { "200-299": 31536000, "400": 3600, "404": 3600 },
      },
    });

    const isMissing = originResponse.status === 400 || originResponse.status === 404;
    const newHeaders = new Headers(originResponse.headers);
    newHeaders.delete("Set-Cookie");
    newHeaders.delete("Vary");
    newHeaders.set("Access-Control-Allow-Origin", "*");

    if (originResponse.ok) {
      newHeaders.set("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      newHeaders.set("X-Media-Cache", "ORIGIN-FILL");

      const buf = await originResponse.arrayBuffer();
      const contentType = newHeaders.get("Content-Type") || "application/octet-stream";

      if (env.MEDIA_CACHE && buf.byteLength > 0) {
        ctx.waitUntil(
          env.MEDIA_CACHE.put(r2Key, buf, {
            httpMetadata: {
              contentType,
              cacheControl: "public, max-age=31536000, immutable",
            },
          })
        );
      }

      const finalResponse = new Response(buf, { status: 200, headers: newHeaders });
      ctx.waitUntil(cache.put(cacheKey, finalResponse.clone()));
      return request.method === "HEAD"
        ? new Response(null, { status: 200, headers: finalResponse.headers })
        : finalResponse;
    }

    newHeaders.set(
      "Cache-Control",
      isMissing ? "public, max-age=300, s-maxage=3600" : "no-store"
    );

    const errResponse = new Response(originResponse.body, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers: newHeaders,
    });

    if (isMissing) {
      ctx.waitUntil(cache.put(cacheKey, errResponse.clone()));
    }
    return request.method === "HEAD"
      ? new Response(null, { status: errResponse.status, headers: errResponse.headers })
      : errResponse;
  },
};
