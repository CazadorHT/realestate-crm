import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

describe("Diff Unit Tests - Public Projects & Areas", () => {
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
  });

  describe("getPublicProjects chunked media lookup", () => {
    it("samples up to 2 properties per project and chunks property_media_v3 queries by 100", async () => {
      const projectCount = 105;
      const projects = Array.from({ length: projectCount }, (_, i) => ({
        id: `proj-${i}`,
        name: { th: `โครงการ ${i}`, en: `Project ${i}` },
        slug: `project-${i}`,
        developer: null,
        property_type: 1,
        province: "กรุงเทพมหานคร",
        district: "วัฒนา",
        subdistrict: "คลองตันเหนือ",
        latitude: null,
        longitude: null,
        year_completed: 2024,
        total_units: 100,
        description: null,
        image_url: null,
        gallery_urls: [],
        facilities: [],
        nearest_station_code: null,
        nearest_station_distance: null,
        seo_title: null,
        seo_description: null,
        sort_order: i,
        updated_at: "2026-12-01T00:00:00Z",
        created_at: "2026-12-01T00:00:00Z",
      }));

      // 3 properties per project -> should sample at most 2 per project = 210 IDs -> 3 chunks (100, 100, 10)
      const coreProps = projects.flatMap((p) => [
        { id: `${p.id}-u1`, project_id: p.id, sale_price: 5000000, rent_price: null, updated_at: "2026-12-01T00:00:00Z", created_at: "2026-12-03T00:00:00Z" },
        { id: `${p.id}-u2`, project_id: p.id, sale_price: 6000000, rent_price: null, updated_at: "2026-12-01T00:00:00Z", created_at: "2026-12-02T00:00:00Z" },
        { id: `${p.id}-u3`, project_id: p.id, sale_price: 7000000, rent_price: null, updated_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" },
      ]);

      mockSupabase
        .mockTableResult("projects", projects)
        .mockTableResult(
          "mv_project_property_stats",
          projects.map((p) => ({
            project_id: p.id,
            property_count: 3,
            price_min: 5000000,
            price_max: 7000000,
            rental_min: null,
            rental_max: null,
            primary_popular_area: "อโศก",
          }))
        )
        .mockTableResult("popular_areas_v3", [])
        .mockTableResult("properties_core", coreProps)
        // 3 chunks for property_media_v3
        .mockTableResult("property_media_v3", [
          { property_id: "proj-0-u1", url: "https://cdn.example.com/p0.jpg", storage_path: null, is_cover: true, sort_order: 0 },
        ])
        .mockTableResult("property_media_v3", [])
        .mockTableResult("property_media_v3", []);

      const { getPublicProjects } = await import("./projects");
      const result = await getPublicProjects();

      expect(result).toHaveLength(105);
      expect(result[0].imageUrl).toBe("https://cdn.example.com/p0.jpg");

      const mediaInCalls = mockSupabase.in.mock.calls.filter(
        ([col]: unknown[]) => col === "property_id"
      );
      expect(mediaInCalls).toHaveLength(3);
      expect(mediaInCalls[0][1]).toHaveLength(100);
      expect(mediaInCalls[1][1]).toHaveLength(100);
      expect(mediaInCalls[2][1]).toHaveLength(10);
    });

    it("skips property_media_v3 query when no active project properties exist and falls back to 2nd sampled unit storage_path", async () => {
      // Case A: 0 properties -> should NOT query property_media_v3
      mockSupabase
        .mockTableResult("projects", [
          {
            id: "proj-empty",
            name: { th: "โครงการว่าง", en: "Empty Project" },
            slug: "empty-project",
            developer: null,
            property_type: 1,
            province: null,
            district: null,
            subdistrict: null,
            latitude: null,
            longitude: null,
            year_completed: null,
            total_units: null,
            description: null,
            image_url: "https://cdn.example.com/own.jpg",
            gallery_urls: [],
            facilities: [],
            nearest_station_code: null,
            nearest_station_distance: null,
            seo_title: null,
            seo_description: null,
            sort_order: 1,
            updated_at: null,
            created_at: "2026-12-01T00:00:00Z",
          },
        ])
        .mockTableResult("mv_project_property_stats", [])
        .mockTableResult("popular_areas_v3", [])
        .mockTableResult("properties_core", []);

      const { getPublicProjects } = await import("./projects");
      const emptyRes = await getPublicProjects();

      expect(emptyRes).toHaveLength(1);
      expect(emptyRes[0].imageUrl).toBe("https://cdn.example.com/own.jpg");
      expect(mockSupabase.from).not.toHaveBeenCalledWith("property_media_v3");

      // Case B: 1st unit has no cover, 2nd unit has storage_path only
      mockSupabase.clear();
      mockSupabase
        .mockTableResult("projects", [
          {
            id: "proj-2",
            name: { th: "โครงการ 2", en: "Project 2" },
            slug: "project-2",
            developer: null,
            property_type: 1,
            province: null,
            district: null,
            subdistrict: null,
            latitude: null,
            longitude: null,
            year_completed: null,
            total_units: null,
            description: null,
            image_url: null,
            gallery_urls: [],
            facilities: [],
            nearest_station_code: null,
            nearest_station_distance: null,
            seo_title: null,
            seo_description: null,
            sort_order: 1,
            updated_at: null,
            created_at: "2026-12-01T00:00:00Z",
          },
        ])
        .mockTableResult("mv_project_property_stats", [])
        .mockTableResult("popular_areas_v3", [])
        .mockTableResult("properties_core", [
          { id: "u1", project_id: "proj-2", sale_price: 5000000, rent_price: null, updated_at: null, created_at: "2026-12-02T00:00:00Z" },
          { id: "u2", project_id: "proj-2", sale_price: 6000000, rent_price: null, updated_at: null, created_at: "2026-12-01T00:00:00Z" },
        ])
        .mockTableResult("property_media_v3", [
          { property_id: "u2", url: null, storage_path: "https://cdn.example.com/u2-storage.jpg", is_cover: true, sort_order: 0 },
        ]);

      const fallbackRes = await getPublicProjects();
      expect(fallbackRes[0].imageUrl).toBe("https://cdn.example.com/u2-storage.jpg");
    });
  });

  describe("getPopularAreas (areas.ts)", () => {
    it("uses get_public_area_stats RPC when available", async () => {
      mockSupabase
        .mockTableResult("_rpc", [
          { popular_area: "อโศก", property_count: 12, cover_image: "https://cdn.example.com/asoke.jpg" },
          { popular_area: "ทองหล่อ", property_count: 8, cover_image: null },
        ])
        .mockTableResult("popular_areas_v3", [
          { id: "a1", name: { th: "อโศก", en: "Asoke" }, description: {}, image_url: null, is_popular: true, sort_order: 1 },
          { id: "a2", name: { th: "ทองหล่อ", en: "Thonglor" }, description: {}, image_url: "https://cdn.example.com/thonglor.jpg", is_popular: true, sort_order: 2 },
        ]);

      const { getPopularAreas } = await import("./areas");
      const areas = await getPopularAreas(6);

      expect(mockSupabase.rpc).toHaveBeenCalledWith("get_public_area_stats", {
        p_provinces: null,
      });
      expect(areas).toHaveLength(2);
      expect(areas[0]).toMatchObject({
        name: { th: "อโศก", en: "Asoke" },
        count: 12,
        imageUrl: "https://cdn.example.com/asoke.jpg",
      });
      expect(areas[1]).toMatchObject({
        name: { th: "ทองหล่อ", en: "Thonglor" },
        count: 8,
        imageUrl: "https://cdn.example.com/thonglor.jpg",
      });
    });

    it("falls back to properties_core when get_public_area_stats RPC fails", async () => {
      mockSupabase
        .mockTableError("_rpc", { message: "rpc missing" })
        .mockTableResult("properties_core", [
          { id: "p1", details: { address_info: { popular_area: "พร้อมพงษ์" } } },
          { id: "p2", details: { address_info: { popular_area: "พร้อมพงษ์" } } },
        ])
        .mockTableResult("popular_areas_v3", [
          { id: "a3", name: { th: "พร้อมพงษ์", en: "Phrom Phong" }, description: {}, image_url: "https://cdn.example.com/pp.jpg", is_popular: true, sort_order: 1 },
        ]);

      const { getPopularAreas } = await import("./areas");
      const areas = await getPopularAreas(6);

      expect(areas).toHaveLength(1);
      expect(areas[0]).toMatchObject({
        name: { th: "พร้อมพงษ์", en: "Phrom Phong" },
        count: 2,
      });
    });

    it("trims whitespace and aggregates duplicate popular_area rows from RPC", async () => {
      mockSupabase
        .mockTableResult("_rpc", [
          { popular_area: " อโศก ", property_count: 4, cover_image: "https://cdn.example.com/first.jpg" },
          { popular_area: "อโศก", property_count: 6, cover_image: "https://cdn.example.com/second.jpg" },
          { popular_area: "   ", property_count: 99, cover_image: null },
        ])
        .mockTableResult("popular_areas_v3", [
          { id: "a1", name: { th: "อโศก", en: "Asoke" }, description: {}, image_url: null, is_popular: true, sort_order: 1 },
        ]);

      const { getPopularAreas } = await import("./areas");
      const areas = await getPopularAreas(6);

      expect(areas).toHaveLength(1);
      expect(areas[0]).toMatchObject({
        count: 10,
        imageUrl: "https://cdn.example.com/first.jpg",
      });
    });
  });
});
