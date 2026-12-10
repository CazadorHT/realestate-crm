import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./lib/constants/security-headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(process.env.NODE_ENV === "development"
    ? {
        logging: {
          fetches: {
            fullUrl: true,
          },
        },
      }
    : {}),
  /* Add your Next.js config here */

  images: {
    unoptimized: true,
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [64, 128, 256, 384],
    formats: ["image/webp"],
    minimumCacheTTL: 2592000,
    qualities: [40, 75, 80, 90, 100],
    remotePatterns: (() => {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!supabaseUrl) return [];

      const { hostname } = new URL(supabaseUrl);

      return [
        {
          protocol: "https",
          hostname,
          pathname: "/storage/v1/object/public/**",
        },
        {
          protocol: "https",
          hostname,
          pathname: "/storage/v1/render/image/public/**",
        },
        {
          protocol: "https",
          hostname: "images.unsplash.com",
        },
        {
          protocol: "https",
          hostname: "api.dicebear.com",
        },
        {
          protocol: "https",
          hostname: "**.livinginsider.com",
        },
        {
          protocol: "https",
          hostname: "**.pgimgs.com",
        },
        {
          protocol: "https",
          hostname: "**.wikimedia.org",
        },
        {
          protocol: "https",
          hostname: "**.freepik.com",
        },
        {
          protocol: "https",
          hostname: "platform-lookaside.fbsbx.com",
        },
        {
          protocol: "https",
          hostname: "**.fbcdn.net",
        },
        {
          protocol: "https",
          hostname: "**.line-scdn.net",
        },
        {
          protocol: "https",
          hostname: "**.cdninstagram.com",
        },
        {
          protocol: "https",
          hostname: "cdn.vccasset.com",
        },
        {
          protocol: "https",
          hostname: "vccasset.com",
        },
      ];
    })(),
  },
  compress: true,
  async redirects() {
    return [
      {
        source: "/rss",
        destination: "/rss.xml",
        permanent: true,
      },
      {
        source: "/feed",
        destination: "/feed.xml",
        permanent: true,
      },
      {
        source: "/blog/rss",
        destination: "/blog/rss.xml",
        permanent: true,
      },
      {
        source: "/blog/feed",
        destination: "/blog/feed.xml",
        permanent: true,
      },
      {
        source: "/feed/posts/default",
        destination: "/feed.xml",
        permanent: true,
      },
      {
        source: "/rss/featured",
        destination: "/rss.xml",
        permanent: true,
      },
      {
        source: "/articles/feed",
        destination: "/blog/feed.xml",
        permanent: true,
      },
      {
        source: "/rss/news.xml",
        destination: "/rss.xml",
        permanent: true,
      },
      {
        source: "/rss/index.html",
        destination: "/rss.xml",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/images/transit/MRT_:prefix(.*)Purple:suffix(.*)",
        destination: "/images/transit/mrt-bangkok-purple-logo.svg",
      },
      {
        source: "/images/transit/MRT_:prefix(.*)Yellow:suffix(.*)",
        destination: "/images/transit/mrt-bangkok-yellow-logo.svg",
      },
      {
        source: "/images/transit/MRT_:prefix(.*)Orange:suffix(.*)",
        destination: "/images/transit/mrt-bangkok-orange-logo.svg",
      },
      {
        source: "/images/transit/MRT_:prefix(.*)Pink:suffix(.*)",
        destination: "/images/transit/mrt-bangkok-pink-logo.svg",
      },
      {
        source: "/images/transit/MRT_:prefix(.*)logo.svg",
        destination: "/images/transit/mrt-bangkok-logo.svg",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/fonts/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/images/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
  experimental: {
    cpus: 4,
    optimizePackageImports: [
      "lucide-react",
      "react-icons",
      "@radix-ui/react-icons",
      "date-fns",
      "lodash",
      "@tiptap/react",
      "@tiptap/starter-kit",
      "framer-motion",
      "recharts",
    ],
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
};

import { withSentryConfig } from "@sentry/nextjs";
import withBundleAnalyzer from "@next/bundle-analyzer";

const withAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

export default withAnalyzer(
  withSentryConfig(nextConfig, {

  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options
  org: "vc-connect-asset",
  project: "vc-connect-portal",
  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // Disabled tunnelRoute to prevent routing telemetry/replays through Vercel Serverless Bandwidth
  // tunnelRoute: "/monitoring",

  // For modern Sentry SDK options — delete sourcemaps after upload to keep Function/Deployment storage slim
  sourcemaps: {
    disable: false,
    deleteSourcemapsAfterUpload: true,
  },

  // Disable reactComponentAnnotation AST pass to cut Vercel Build CPU minutes significantly
  webpack: {
    reactComponentAnnotation: { enabled: false },
    automaticVercelMonitors: false,
    treeshake: {
      removeDebugLogging: true,
    },
  },
}));



