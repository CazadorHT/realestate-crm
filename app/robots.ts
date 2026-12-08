import { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site-config";

const BLOCKED_BOTS = [
  "Bytespider",
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "CCBot",
  "Amazonbot",
  "PetalBot",
  "SemrushBot",
  "AhrefsBot",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "Barkrowler",
  "omgili",
  "omgilibot",
  "Meta-ExternalAgent",
];

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteConfig.url;

  return {
    rules: [
      {
        userAgent: BLOCKED_BOTS,
        disallow: "/",
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/protected/",
          "/admin/",
          "/api/auth/",
          "/api/internal/",
          "/api/webhooks/",
          "/*?sort=",
          "/*?view=",
          "/*?minPrice=",
          "/*?maxPrice=",
          "/*?min_price=",
          "/*?max_price=",
          "/*?min_size=",
          "/*?max_size=",
          "/*?bedrooms=",
          "/*?bathrooms=",
          "/*?ids=",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
