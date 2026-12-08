import { describe, it, expect } from "vitest";
import {
  getThumbnailUrl,
  getPublicImageUrl,
  getPublicAvatarUrl,
  getCoverImageUrl,
  rewriteSupabaseStorageUrls,
} from "./image-utils";

describe("image-utils - getThumbnailUrl", () => {
  it("should return empty string for empty, null, or undefined input", () => {
    expect(getThumbnailUrl("")).toBe("");
    expect(getThumbnailUrl(null)).toBe("");
    expect(getThumbnailUrl(undefined)).toBe("");
  });

  it("should convert a .webp storage path or URL to -thumb.webp", () => {
    const storagePath = "properties/user-123/session-456/photo.webp";
    const thumbUrl = getThumbnailUrl(storagePath);
    expect(thumbUrl).toContain("photo-thumb.webp");
  });

  it("should not double-append -thumb if already a thumbnail", () => {
    const thumbUrl = "https://cdn.vccasset.com/storage/v1/object/public/property-images/photo-thumb.webp";
    expect(getThumbnailUrl(thumbUrl)).toBe(thumbUrl);
  });

  it("should leave non-webp extensions unchanged as fallback", () => {
    const jpgUrl = "https://cdn.vccasset.com/storage/v1/object/public/property-images/photo.jpg";
    expect(getThumbnailUrl(jpgUrl)).toBe(jpgUrl);
  });

  it("should correctly handle webp URLs with query parameters", () => {
    const webpWithQuery = "https://cdn.vccasset.com/storage/v1/object/public/property-images/photo.webp?t=123456";
    expect(getThumbnailUrl(webpWithQuery)).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/photo-thumb.webp?t=123456"
    );
  });

  it("should not append -thumb.webp to external third-party webp URLs (e.g. Unsplash, Freepik)", () => {
    const unsplashWebp = "https://images.unsplash.com/photo-1560518883.webp?auto=format";
    expect(getThumbnailUrl(unsplashWebp)).toBe(unsplashWebp);

    const externalWebp = "https://cdn.livinginsider.com/assets/banner.webp";
    expect(getThumbnailUrl(externalWebp)).toBe(externalWebp);
  });

  it("should return empty string for whitespace strings", () => {
    expect(getThumbnailUrl("   ")).toBe("");
  });

  it("should NOT append -thumb.webp for vcc-import, blog, or avatar paths (prevents 400/404 storms)", () => {
    const vccImport = "https://qaihjhvdwfafawezxivb.supabase.co/storage/v1/object/public/property-images/vcc-import/abc/01.webp";
    expect(getThumbnailUrl(vccImport)).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import/abc/01.webp"
    );

    const blogImg = "https://qaihjhvdwfafawezxivb.supabase.co/storage/v1/object/public/blog-images/blog/2026/06/test.webp";
    expect(getThumbnailUrl(blogImg)).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/blog-images/blog/2026/06/test.webp"
    );
  });
});

describe("image-utils - CDN enforcement helpers", () => {
  it("should rewrite Supabase Storage URLs in getPublicAvatarUrl", () => {
    const raw = "https://qaihjhvdwfafawezxivb.supabase.co/storage/v1/object/public/user-assets/user-profiles/u1/a.png";
    expect(getPublicAvatarUrl(raw)).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/user-assets/user-profiles/u1/a.png"
    );
  });

  it("should rewrite Supabase Storage URLs in getCoverImageUrl", () => {
    const raw = "https://qaihjhvdwfafawezxivb.supabase.co/storage/v1/object/public/property-images/abc.webp";
    expect(getCoverImageUrl([{ image_url: raw, is_cover: true, sort_order: 0 }])).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/abc.webp"
    );
  });

  it("should rewrite all inline Supabase Storage URLs in HTML via rewriteSupabaseStorageUrls", () => {
    const html = `<p><img src="https://qaihjhvdwfafawezxivb.supabase.co/storage/v1/object/public/blog-images/blog/1.webp" /></p>`;
    expect(rewriteSupabaseStorageUrls(html)).toBe(
      `<p><img src="https://cdn.vccasset.com/storage/v1/object/public/blog-images/blog/1.webp" /></p>`
    );
  });

  it("should preserve local static public/ paths and handle relative /storage/v1/object/public/ paths", () => {
    expect(getPublicImageUrl("/images/hero-realestate.png")).toBe("/images/hero-realestate.png");
    expect(getPublicImageUrl("/favicon.png")).toBe("/favicon.png");
    expect(getPublicImageUrl("/storage/v1/object/public/property-images/abc.webp")).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/abc.webp"
    );
  });

  it("should serve -thumb.webp for new vcc-import-v2/ paths while skipping legacy vcc-import/ paths", () => {
    expect(getThumbnailUrl("vcc-import-v2/batch1/01.webp")).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import-v2/batch1/01-thumb.webp"
    );
    expect(getThumbnailUrl("vcc-import/legacy1/01.webp")).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import/legacy1/01.webp"
    );
  });
});
