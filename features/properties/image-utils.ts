/**
 * Helper functions for property images
 */

// Get Supabase project URL from environment
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const BUCKET_NAME = "property-images";

/**
 * Generate public URL from storage path with optional optimization
 * @param storagePath - path in storage like "properties/xxx.jpg"
 * @param bucket - specific storage bucket (default: "property-images")
 * @param options - transformation options (width, quality, format)
 * @returns public URL (optimized if options provided)
 */
export function getPublicImageUrl(
  storagePath?: string | null,
  bucket: string = BUCKET_NAME,
  options?: {
    width?: number;
    height?: number;
    quality?: number;
    format?: "webp" | "origin";
  },
): string {
  if (!storagePath || typeof storagePath !== "string" || !storagePath.trim()) return "";

  // Use dedicated Cloudflare CDN domain to maximize Edge Caching and eliminate Supabase Storage Egress
  const explicitCdn = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const cdnUrl = explicitCdn && explicitCdn !== "none" ? explicitCdn : (explicitCdn === "none" ? "" : "https://cdn.vccasset.com");
  let targetCdn = cdnUrl ? cdnUrl.replace(/\/+$/, "") : "";
  if (targetCdn && !targetCdn.startsWith("http")) targetCdn = `https://${targetCdn}`;

  // 0. If it's already a full URL
  const trimmed = storagePath.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    if (targetCdn && trimmed.includes(".supabase.co/storage/v1/object/public/")) {
      return trimmed.replace(/https?:\/\/[^/]+\.supabase\.co/, targetCdn);
    }
    return trimmed;
  }

  // 0b. Relative Supabase Storage public path (e.g. "/storage/v1/object/public/...")
  if (trimmed.startsWith("/storage/v1/object/public/")) {
    const origin = targetCdn || (process.env.NEXT_PUBLIC_SUPABASE_URL || "https://qaihjhvdwfafawezxivb.supabase.co").replace(/\/+$/, "");
    return `${origin}${trimmed}`;
  }

  // 0c. Local Next.js public/ static assets (never rewrite into Supabase Storage!)
  if (
    trimmed.startsWith("/images/") ||
    trimmed.startsWith("/icons/") ||
    trimmed.startsWith("/assets/") ||
    trimmed.startsWith("/hero-") ||
    trimmed.startsWith("/logo") ||
    trimmed.startsWith("/favicon")
  ) {
    return trimmed;
  }

  const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://qaihjhvdwfafawezxivb.supabase.co";
  let baseUrl = rawSupabaseUrl.replace(/\/+$/, "");
  if (baseUrl && !baseUrl.startsWith("http")) {
    baseUrl = `https://${baseUrl}`;
  }

  // 2. Clean up storagePath (remove leading/trailing slashes, strip duplicate bucket name, and encode special chars)
  let cleanPath = storagePath?.trim().replace(/^\/+|\/+$/g, "") || "";
  let activeBucket = bucket;

  if (cleanPath.startsWith("blog/")) {
    activeBucket = "blog-images";
  } else if (cleanPath.startsWith("services/") || cleanPath.startsWith("service/")) {
    activeBucket = "service-images";
  } else if (cleanPath.startsWith("avatars/") || cleanPath.startsWith("avatar/")) {
    activeBucket = "avatars";
  }

  if (cleanPath.startsWith(`${activeBucket}/`)) {
    cleanPath = cleanPath.replace(new RegExp(`^${activeBucket}/`), "");
  }

  if (!cleanPath) return "";

  // Encode the path to handle spaces and special characters correctly
  const encodedPath = cleanPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  let originUrl = targetCdn || baseUrl;
  if (originUrl && !originUrl.startsWith("http")) {
    originUrl = `https://${originUrl}`;
  }

  // Return public object URL routed via Cloudflare Worker CDN domain
  return `${originUrl}/storage/v1/object/public/${activeBucket}/${encodedPath}`;
}

function getCdnBaseUrl(): string {
  const explicitCdn = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const cdnUrl =
    explicitCdn && explicitCdn !== "none"
      ? explicitCdn
      : explicitCdn === "none"
        ? ""
        : "https://cdn.vccasset.com";
  let targetCdn = cdnUrl ? cdnUrl.replace(/\/+$/, "") : "";
  if (targetCdn && !targetCdn.startsWith("http")) targetCdn = `https://${targetCdn}`;
  return targetCdn;
}

/**
 * Rewrite all Supabase public Storage URLs inside a text or HTML blob
 * (e.g., blog post body HTML) to the Cloudflare CDN domain so zero image
 * requests bypass the CDN.
 */
export function rewriteSupabaseStorageUrls(input?: string | null): string {
  if (!input || typeof input !== "string") return "";
  const targetCdn = getCdnBaseUrl();
  if (!targetCdn || !input.includes(".supabase.co/storage/v1/object/public/")) {
    return input;
  }
  return input.replace(
    /https:\/\/[^/"'\s)]+\.supabase\.co(\/storage\/v1\/object\/public\/)/gi,
    `${targetCdn}$1`,
  );
}

/**
 * Generate public URL specifically for an avatar (always routed via CDN when on Supabase Storage)
 * @param storagePath - path in 'avatars' bucket or full URL
 * @returns public URL
 */
export function getPublicAvatarUrl(storagePath?: string | null): string | null {
  if (!storagePath || !storagePath.trim()) return null;
  const resolved = getPublicImageUrl(storagePath, "avatars");
  return resolved || null;
}

/**
 * Extract cover image from property images array (always routed via CDN)
 * @param images - array of property images
 * @returns cover image URL or null
 */
export function getCoverImageUrl(
  images: { image_url: string; is_cover: boolean; sort_order: number }[],
): string | null {
  if (!images || images.length === 0) return null;

  // Try to find is_cover = true
  const coverImage = images.find((img) => img.is_cover);
  if (coverImage?.image_url) return getPublicImageUrl(coverImage.image_url) || null;

  // Fallback to first image (lowest sort_order)
  const sortedImages = [...images].sort((a, b) => a.sort_order - b.sort_order);
  const firstUrl = sortedImages[0]?.image_url;
  return firstUrl ? getPublicImageUrl(firstUrl) || null : null;
}

const NON_THUMBNAIL_PATH_PATTERNS = [
  "/vcc-import/",
  "/social-covers/",
  "/deposit-previews/",
  "/blog-images/",
  "/blog/",
  "/user-assets/",
  "/user-profiles/",
  "/avatars/",
  "/service-images/",
  "/chat-attachments/",
];

/**
 * Generate thumbnail URL (600px) from a property image URL or storage path.
 * For WebP property images with generated thumbs, returns the '-thumb.webp' variant.
 * Skips paths without generated thumbnails (e.g. vcc-import, blog, avatars) to prevent 400/404 storms.
 */
export function getThumbnailUrl(
  pathOrUrl?: string | null,
  bucket: string = BUCKET_NAME,
): string {
  if (!pathOrUrl || typeof pathOrUrl !== "string" || !pathOrUrl.trim()) return "";
  const publicUrl = getPublicImageUrl(pathOrUrl, bucket);
  if (!publicUrl) return "";

  // If already a thumbnail, return as-is
  if (publicUrl.includes("-thumb.webp")) return publicUrl;

  // Only apply -thumb.webp to internal Supabase/CDN storage assets (prevent breaking external WebP URLs)
  const isInternalStorage =
    publicUrl.includes("cdn.vccasset.com") ||
    publicUrl.includes(".supabase.co") ||
    publicUrl.includes("/storage/v1/object/public/") ||
    !publicUrl.startsWith("http");

  if (!isInternalStorage) {
    return publicUrl;
  }

  // Skip storage paths that do not have a generated -thumb.webp variant (prevents 400/404 origin misses)
  const lowerUrl = publicUrl.toLowerCase();
  if (NON_THUMBNAIL_PATH_PATTERNS.some((pattern) => lowerUrl.includes(pattern))) {
    return publicUrl;
  }

  // If webp format, append -thumb
  if (publicUrl.includes(".webp")) {
    return publicUrl.replace(/\.webp($|\?)/i, "-thumb.webp$1");
  }

  return publicUrl;
}

