import { NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { applySecurityHeaders } from "@/lib/security";
import { 
  getClientIp, 
  getFingerprint,
  isWhitelisted, 
  isInternalBypass, 
  ratelimitGeneral, 
  ratelimitAuth,
  ratelimitAI,
  ratelimitActions
} from "@/lib/redis";

/**
 * 🔒 Centralized Security Middleware (Auth -> Rate Limit -> CSP)
 * [PREMIUM HARDENING] This middleware protects against:
 * 1. Brute-force (Auth rate limits)
 * 2. AI Scraping & Cost Abuse (AI rate limits)
 * 3. Crawler blocking issues (White-listing Google/FB bots)
 * 4. CSP Violations (Centralized security headers)
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const path = pathname.toLowerCase();

  const ua = request.headers.get("user-agent")?.toLowerCase() || "";

  // 0. 🤖 Block high-volume AI scrapers & SEO crawlers that burn Vercel ISR Writes & Supabase PostgREST Egress
  // (Search engines like Googlebot/Bingbot/Yandex/Baidu and social preview bots FB/LINE/TikTok/WhatsApp remain allowed)
  const BLOCKED_BOT_PATTERNS = [
    "bytespider",
    "gptbot",
    "chatgpt-user",
    "claudebot",
    "claude-web",
    "anthropic-ai",
    "ccbot",
    "amazonbot",
    "petalbot",
    "semrushbot",
    "ahrefsbot",
    "mj12bot",
    "dotbot",
    "blexbot",
    "dataforseobot",
    "barkrowler",
    "omgili",
    "meta-externalagent",
  ];
  if (
    ua &&
    path !== "/robots.txt" &&
    !path.startsWith("/api/webhook") &&
    BLOCKED_BOT_PATTERNS.some((bot) => ua.includes(bot))
  ) {
    return new NextResponse("Forbidden", {
      status: 403,
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  const isCrawler = 
    ua.includes("googlebot") || 
    ua.includes("google-certificates-bridge") ||
    ua.includes("google-compliance-checking") ||
    ua.includes("bingbot") || 
    ua.includes("tiktokbot") || 
    ua.includes("facebookexternalhit") || 
    ua.includes("facebot") || 
    ua.includes("facebookplatform") || 
    ua.includes("linebot");

  // 1. 🛡️ Check Path Exclusion (Static files & System paths)
  const STATIC_EXTENSIONS = [
    ".js", ".css", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", 
    ".woff", ".woff2", ".ttf", ".eot", ".json", ".webp", ".mp4",
    ".map", ".txt", ".pdf", ".csv", ".mjs"
  ];
  const isStaticExtension = STATIC_EXTENSIONS.some(ext => path.endsWith(ext));
  
  const isExcludedPath = 
    path.startsWith("/_next") || 
    path.startsWith("/fonts") ||
    path.startsWith("/api/og") ||
    path.startsWith("/api/proxy") ||
    path.startsWith("/monitoring") ||
    path.includes("/blocking") ||
    path === "/robots.txt" ||
    path === "/sitemap.xml" ||
    isStaticExtension;

  if (isExcludedPath) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", pathname);
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  // 2. 🔑 Supabase Session Management (Auth Refresh)
  // [OPTIMIZATION] Only run session management on protected & auth routes
  const isPublicApi = path.startsWith("/api/public");
  const isAuthOrProtected = 
    path.startsWith("/protected") || 
    path.startsWith("/auth") || 
    path.startsWith("/api/protected") ||
    path.startsWith("/api/admin");
  
  let response = NextResponse.next();
  let user = null;

  if (isAuthOrProtected) {
    const { response: authResponse, user: sessionUser } = await updateSession(request);
    response = authResponse;
    user = sessionUser;
    
    if (response.status === 307 || response.status === 308) {
      return response;
    }
  }

  // 🌏 Auto-Language Detection & URL Path Localization
  // Primary locales: th (default without prefix), en, zh (Standard ISO), ru
  const SUPPORTED_LOCALES = ["th", "en", "zh", "ru"];
  const pathParts = pathname.split("/");
  const firstPart = pathParts[1]?.toLowerCase();

  // 301 Permanent Redirect: /cn/... -> /zh/... (Strict ISO 639-1 standardization for SEO)
  if (firstPart === "cn") {
    const canonicalZhPath = "/" + ["zh", ...pathParts.slice(2)].join("/");
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = canonicalZhPath;
    return NextResponse.redirect(redirectUrl, { status: 301 });
  }

  // 301 Permanent Redirect: /th/... -> /... (Root is the canonical default for Thai SEO)
  if (firstPart === "th") {
    const rawPath = "/" + pathParts.slice(2).join("/");
    const canonicalThPath = rawPath === "" ? "/" : rawPath;
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = canonicalThPath;
    return NextResponse.redirect(redirectUrl, { status: 301 });
  }

  const isLocalePath = SUPPORTED_LOCALES.includes(firstPart);
  
  let detectedLang: string | null = null;
  let pathnameWithoutLocale = pathname;

  if (isLocalePath) {
    detectedLang = firstPart;
    pathnameWithoutLocale = "/" + pathParts.slice(2).join("/");
    if (pathnameWithoutLocale === "") {
      pathnameWithoutLocale = "/";
    }
  }

  const currentCookieLang = request.cookies.get("app-language")?.value;

  // Active language for downstream routing (No Set-Cookie on public paths to preserve Edge CDN cache)
  const activeLang = detectedLang || currentCookieLang || "th";

  // 3. 🛡️ Identification & Bypass Logic
  const ip = getClientIp(request);
  const isWhitelistedIp = isWhitelisted(ip);
  const isBypassed = isInternalBypass(request);
  
  // Use isCrawler declared at the top

  const isWebhook = ["/api/webhook", "/api/callback", "/auth/callback", "/api/auth/callback", "/api/line-webhook"].some(p => path.startsWith(p));
  const isBypassPath = isWebhook || isCrawler;

  // 4. 🚦 Rate Limiting Check
  if (!isWhitelistedIp && !isBypassed && !isBypassPath) {
    let identifier = user?.id || ip || getFingerprint(request);
    let limiter = ratelimitGeneral;
    let limiterName = "general";

    const isHeavyResource = ["analytics", "audit-logs", "executive", "inventory"].some(key => path.includes(key));
    const isPublicAPI = path.startsWith("/api/public");
    const isAiTarget = (path.includes("/ai-") || path.startsWith("/api/ai") || path.includes("/translate")) && 
                      !path.includes("-monitor") && !path.includes("-config") && !path.includes("smart-match");

    // ⚡ [CPU OPTIMIZATION] Public GET requests bypass Redis rate-limiting
    // Cloudflare WAF + Bot Fight Mode protects the public edge.
    // Saving ~50ms of Serverless Function Active CPU on every public pageview.
    const isPublicGet =
      request.method === "GET" &&
      !path.startsWith("/protected") &&
      !path.startsWith("/auth") &&
      !isAiTarget &&
      !isHeavyResource;

    if (isPublicGet) {
      limiter = null;
    } else if (path.startsWith("/auth")) {
      limiter = ratelimitAuth;
      limiterName = "auth";
      identifier = ip || getFingerprint(request); 
    } else if (isAiTarget) {
      limiter = ratelimitAI;
      limiterName = "ai";
    } else if (isHeavyResource) {
      limiter = ratelimitActions;
      limiterName = "heavy-resource";
    } else if (
      request.method !== "GET" ||
      path.includes("/actions") ||
      path.startsWith("/api/protected") ||
      path.includes("-config") ||
      path.includes("smart-match")
    ) {
      limiter = ratelimitActions;
      limiterName = "actions";
    } else if (path.startsWith("/protected")) {
      limiter = ratelimitGeneral;
      identifier = `${identifier}:${path}`;
    } else {
      limiter = null;
    }

    if (limiter) {
      try {
        const { success, limit, reset, remaining } = await limiter.limit(identifier);
        response.headers.set("X-RateLimit-Limit", limit.toString());
        response.headers.set("X-RateLimit-Remaining", remaining.toString());
        response.headers.set("X-RateLimit-Reset", reset.toString());

        if (!success) {
          // 📊 [SECURITY LOG] Stdout Logging for "Elite" Monitoring
          console.error(JSON.stringify({
            event: "rate_limit_blocked",
            ip,
            userId: user?.id || "anonymous",
            path: pathname,
            limiter: limiterName,
            timestamp: new Date().toISOString(),
          }));

          const retryAfterSeconds = Math.ceil((reset - Date.now()) / 1000);
          const url = request.nextUrl.clone();
          url.pathname = "/blocking";
          url.searchParams.set("retry", retryAfterSeconds.toString());
          
          const blockingResponse = NextResponse.rewrite(url, {
            status: 429,
            headers: response.headers
          });
          
          blockingResponse.headers.set("Retry-After", retryAfterSeconds.toString());
          blockingResponse.headers.set("Cache-Control", "no-store");

          // 🛡️ [ELITE HARDENING] Apply Security Headers even to the blocking response
          return applySecurityHeaders(request, blockingResponse);
        }
      } catch (redisError) {
        console.error("[SECURITY] Redis Rate Limit Error (Fail-open):", redisError);
      }
    }
  }

  // 5. 🛡️ Final Prep: Apply Security Headers & Pass x-pathname
  try {
    // [CRITICAL] Create a fresh next response to modify request headers safely
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", pathname);
    requestHeaders.set("x-locale", detectedLang || (pathname.startsWith("/protected") || pathname.startsWith("/auth") ? activeLang : "th"));

    // Inject active language into Cookie header for downstream Server Components
    let cookieHeader = request.headers.get("cookie") || "";
    if (cookieHeader.includes("app-language=")) {
      cookieHeader = cookieHeader.replace(/app-language=[^;]*/, `app-language=${activeLang}`);
    } else {
      cookieHeader = cookieHeader ? `${cookieHeader}; app-language=${activeLang}` : `app-language=${activeLang}`;
    }
    requestHeaders.set("cookie", cookieHeader);

    let finalResponse;
    // Routes natively supported by app/(public)/[lang] MUST NOT be rewritten
    // (100% Static ISR Edge Caching across /en, /zh, /ru)
    const NATIVE_LANG_STATIC_PATHS = new Set([
      "/",
      "/map",
      "/projects",
      "/areas",
      "/near-station",
      "/services",
      "/about",
      "/contact",
      "/deposit",
      "/privacy-policy",
      "/terms",
      "/favorites",
      "/compare",
      "/search",
      "/properties/short-term-rent",
      "/properties/office-for-rent",
      "/properties/pet-friendly-condo",
      "/properties/prime-cbd",
      "/properties/luxury-villa",
    ]);
    const isNativeLangSlugRoute =
      /^\/(?:properties|projects|areas|blog|near-station|services)\/[^/]+$/.test(pathnameWithoutLocale);
    const isNativeLangRoute =
      ["en", "zh", "ru"].includes(firstPart) &&
      (NATIVE_LANG_STATIC_PATHS.has(pathnameWithoutLocale) || isNativeLangSlugRoute);

    if (isLocalePath && !isNativeLangRoute) {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = pathnameWithoutLocale;
      finalResponse = NextResponse.rewrite(rewriteUrl, {
        request: {
          headers: requestHeaders,
        },
      });
    } else {
      finalResponse = NextResponse.next({
        request: {
          headers: requestHeaders,
        },
      });
    }

    // Sync cookies from authResponse/language logic to the final response
    response.cookies.getAll().forEach((cookie) => {
      finalResponse.cookies.set(cookie.name, cookie.value, cookie);
    });

    // Sync security headers
    applySecurityHeaders(request, finalResponse);
    
    // Sync ratelimit headers if they exist
    const rateLimitHeaders = ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"];
    rateLimitHeaders.forEach(h => {
      const val = response.headers.get(h);
      if (val) finalResponse.headers.set(h, val);
    });

    // 🛡️ [GOOGLE OAUTH FIX] Explicitly set Content-Type and X-Robots-Tag for legal pages
    // This prevents Google's bot from thinking the page is a download/document.
    const isLegalPath = pathname.startsWith("/privacy-policy") || pathname.startsWith("/terms");
    if (isLegalPath) {
      finalResponse.headers.set("Content-Type", "text/html; charset=utf-8");
      finalResponse.headers.set("X-Robots-Tag", "all");
    }

    return finalResponse;
  } catch (syncError) {
    console.error("[SECURITY] Middleware Final Sync Error (Fail-open):", syncError);
    // 🛡️ [FAIL-OPEN] Return the original response if sync fails to prevent 500 error
    return response;
  }
}

export default proxy;

export const config = {
  matcher: [
    // Skip Next.js internals, static assets (fonts/js/css/images/xml/json), and self-authenticated/cached APIs
    // at the routing layer so Vercel doesn't invoke Node.js proxy Function + Observability Events on them.
    "/((?!_next/static|_next/image|favicon\\.ico|fonts/|monitoring|robots\\.txt|sitemap\\.xml|rss\\.xml|feed\\.xml|blog/rss\\.xml|blog/feed\\.xml|api/extension/|api/public/|api/webhook/|api/webhooks/|api/line-webhook|api/cron/|api/proxy/|api/og|api/syndication/|api/thai-address/|api/inngest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|mjs|css|woff|woff2|ttf|eot|json|xml|txt|mp4|pdf|csv|map|webmanifest)$).*)",
  ],
};
