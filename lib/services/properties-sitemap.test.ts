import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

describe("Diff Unit Tests - Sitemap getAllPropertySlugs", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockSupabase.clear();

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockSupabase),
      createPublicClient: vi.fn().mockReturnValue(mockSupabase),
    }));

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
    }));

    vi.doMock("@/features/properties/image-utils", () => ({
      getPublicImageUrl: vi.fn((path: string) =>
        path.startsWith("http") ? path : `https://cdn.example.com/${path}`
      ),
    }));
  });

  it("paginates get_public_property_sitemap RPC in 1,000-row batches", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      slug: `prop-${i}`,
      updated_at: "2026-12-01T00:00:00Z",
      cover_image: i === 0 ? "covers/0.jpg" : null,
      has_en: i % 2 === 0,
      has_zh: false,
      has_ru: false,
    }));
    const page2 = Array.from({ length: 50 }, (_, i) => ({
      slug: `prop-${1000 + i}`,
      updated_at: "2026-12-02T00:00:00Z",
      cover_image: null,
      has_en: true,
      has_zh: true,
      has_ru: true,
    }));

    mockSupabase
      .mockTableResult("_rpc", page1)
      .mockTableResult("_rpc", page2);

    const { getAllPropertySlugs } = await import("./properties");
    const result = await getAllPropertySlugs();

    expect(mockSupabase.rpc).toHaveBeenCalledTimes(2);
    expect(mockSupabase.rpc).toHaveBeenCalledWith("get_public_property_sitemap");
    expect(mockSupabase.range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(mockSupabase.range).toHaveBeenNthCalledWith(2, 1000, 1999);
    expect(result).toHaveLength(1050);
    expect(result[0]).toEqual({
      slug: "prop-0",
      updated_at: "2026-12-01T00:00:00Z",
      image_url: "https://cdn.example.com/covers/0.jpg",
      has_en: true,
      has_zh: false,
      has_ru: false,
    });
    expect(result[1000]).toMatchObject({
      slug: "prop-1000",
      has_en: true,
      has_zh: true,
      has_ru: true,
    });
  });

  it("falls back to properties_core + property_media_v3 when RPC fails", async () => {
    mockSupabase
      .mockTableError("_rpc", { message: "rpc not found" })
      .mockTableResult("properties_core", [
        {
          id: "p1",
          slug: "fallback-slug-1",
          updated_at: "2026-12-01T00:00:00Z",
          details: { title: { en: "Title EN", cn: "标题", ru: "" } },
        },
      ])
      .mockTableResult("property_media_v3", [
        { property_id: "p1", url: "https://cdn.example.com/fallback.jpg", storage_path: null },
      ]);

    const { getAllPropertySlugs } = await import("./properties");
    const result = await getAllPropertySlugs();

    expect(result).toEqual([
      {
        slug: "fallback-slug-1",
        updated_at: "2026-12-01T00:00:00Z",
        image_url: "https://cdn.example.com/fallback.jpg",
        has_en: true,
        has_zh: true,
        has_ru: false,
      },
    ]);
  });

  it("filters out null/empty slugs and handles non-paginated rpcQuery without .range()", async () => {
    vi.resetModules();
    const nonPaginatedClient = {
      rpc: vi.fn().mockResolvedValue({
        data: [
          { slug: null, updated_at: "2026-12-01T00:00:00Z", cover_image: null, has_en: false, has_zh: false, has_ru: false },
          { slug: "", updated_at: "2026-12-01T00:00:00Z", cover_image: null, has_en: false, has_zh: false, has_ru: false },
          { slug: "valid-slug", updated_at: null, cover_image: null, has_en: null, has_zh: null, has_ru: null },
        ],
        error: null,
      }),
    };

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(nonPaginatedClient),
      createPublicClient: vi.fn().mockReturnValue(nonPaginatedClient),
    }));

    const { getAllPropertySlugs } = await import("./properties");
    const result = await getAllPropertySlugs();

    expect(nonPaginatedClient.rpc).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      slug: "valid-slug",
      image_url: undefined,
      has_en: false,
      has_zh: false,
      has_ru: false,
    });
    expect(result[0].updated_at).toBeTruthy();
  });

  it("throws when both RPC and fallback properties_core fail (prevents caching empty sitemap)", async () => {
    mockSupabase
      .mockTableError("_rpc", { message: "rpc unavailable" })
      .mockTableError("properties_core", { message: "connection timeout" })
      .mockTableResult("property_media_v3", []);

    const { getAllPropertySlugs } = await import("./properties");
    await expect(getAllPropertySlugs()).rejects.toThrow(
      "getAllPropertySlugs failed: connection timeout"
    );
  });
});
