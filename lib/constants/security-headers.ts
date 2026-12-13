/**
 * Content Security Policy (CSP) configuration
 * Grouped by directive for better maintainability.
 */
export const CSP_DIRECTIVES = {
  "default-src": ["'self'"],
  "script-src": [
    "'self'",
    "'unsafe-eval'",
    "'unsafe-inline'",
    "blob:",
    "https://www.googletagmanager.com",
    "https://www.google-analytics.com",
    "https://connect.facebook.net",
    "https://analytics.tiktok.com",
    "https://*.tiktok.com",
    "https://maps.googleapis.com",
    "https://maps.gstatic.com",
    "https://static.cloudflareinsights.com",
  ],
  "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
  "img-src": [
    "'self'",
    "blob:",
    "data:",
    "https://*.supabase.co",
    "https://cdn.vccasset.com",
    "https://*.vccasset.com",
    "https://supabase-media-proxy.hunter-patarapol.workers.dev",
    "https://images.unsplash.com",
    "https://api.dicebear.com",
    "https://www.google-analytics.com",
    "https://www.googletagmanager.com",
    "https://www.facebook.com",
    "https://*.facebook.com",
    "https://*.facebook.net",
    "https://*.fbcdn.net",
    "https://*.cdninstagram.com",
    "https://*.fbsbx.com",
    "https://*.lookaside.fbsbx.com",
    "https://*.line-scdn.net",
    "https://*.line.me",
    "https://*.google.com",
    "https://*.gstatic.com",
    "https://*.livinginsider.com",
    "https://*.pgimgs.com",
    "https://analytics.tiktok.com",
    "https://*.tiktok.com",
    "https://*.wikimedia.org",
    "https://*.freepik.com",
    "https://www.transparenttextures.com",
    "https://*.transparenttextures.com",
    "https://tiles.openfreemap.org",
    "https://*.openfreemap.org",
    "https://basemaps.cartocdn.com",
    "https://*.basemaps.cartocdn.com",
  ],
  "font-src": ["'self'", "https://fonts.gstatic.com", "data:", "https://tiles.openfreemap.org"],
  "connect-src": [
    "'self'",
    "blob:",
    "data:",
    "https://*.supabase.co",
    "https://cdn.vccasset.com",
    "https://*.vccasset.com",
    "https://supabase-media-proxy.hunter-patarapol.workers.dev",
    "https://*.google-analytics.com",
    "https://analytics.google.com",
    "https://stats.g.doubleclick.net",
    "https://api.dicebear.com",
    "https://www.facebook.com",
    "https://*.facebook.com",
    "https://analytics.tiktok.com",
    "https://*.tiktok.com",
    "https://www.google.com",
    "https://maps.googleapis.com",
    "https://cloudflareinsights.com",
    "https://tiles.openfreemap.org",
    "https://*.openfreemap.org",
    "https://basemaps.cartocdn.com",
    "https://*.basemaps.cartocdn.com",
    "wss://*.supabase.co",
  ],
  "frame-src": [
    "'self'",
    "https://www.google.com",
    "https://maps.google.com",
    "https://www.facebook.com",
  ],
  "media-src": ["'self'"],
  "worker-src": ["'self'", "blob:"],
  "child-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'", "https://www.facebook.com"],
  "frame-ancestors": ["'none'"],
  "upgrade-insecure-requests": [],
} as const;

/**
 * Helper to generate CSP string from directives object
 */
export const generateCSP = (directives: any): string => {
  return Object.entries(directives)
    .map(([key, values]) => {
      const vals = values as string[];
      if (vals.length === 0) return key;
      return `${key} ${vals.join(" ")}`;
    })
    .join("; ");
};

/**
 * Standard Security Headers
 */
export const SECURITY_HEADERS = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "origin-when-cross-origin",
  },
  {
    key: "Content-Security-Policy",
    value: generateCSP(CSP_DIRECTIVES),
  },
];
