import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

describe("Public Data - Popular Areas (เทสโหดๆ แบบไม่อวย)", () => {
  let getPublicProvincesAction: any;
  let getPopularAreasAction: any;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    mockSupabase.clear();

    (globalThis as any).__MOCK_SUPABASE__ = mockSupabase;

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockSupabase),
      createPublicClient: vi.fn().mockReturnValue(mockSupabase),
    }));

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb), // Bypass cache wrapper for direct testing
    }));

    const actions = await import("./popular-areas");
    getPublicProvincesAction = actions.getPublicProvincesAction;
    getPopularAreasAction = actions.getPopularAreasAction;
  });

  describe("getPublicProvincesAction", () => {
    it("should fetch unique provinces via RPC and map display names correctly", async () => {
      mockSupabase.mockTableResult("_rpc", [
        { province: "กรุงเทพมหานคร", property_count: 10 },
        { province: "ภูเก็ต", property_count: 5 },
        { province: "เชียงใหม่", property_count: 2 },
      ]);

      const provinces = await getPublicProvincesAction();
      expect(provinces).toHaveLength(3);
      expect(provinces).toEqual([
        { id: "กรุงเทพมหานคร", display: "Bangkok" },
        { id: "ภูเก็ต", display: "Phuket" },
        { id: "เชียงใหม่", display: "Chiang Mai" },
      ]);
    });

    it("should fall back to properties_details when RPC is unavailable", async () => {
      mockSupabase.mockTableError("_rpc", new Error("function does not exist"));
      mockSupabase.mockTableResult("properties_details", [
        { province: "กรุงเทพมหานคร" },
        { province: "ภูเก็ต" },
        { province: "กรุงเทพมหานคร" }, // Duplicate
        { province: "เชียงใหม่" },
      ]);

      const provinces = await getPublicProvincesAction();
      expect(provinces).toHaveLength(3);
      expect(provinces).toEqual([
        { id: "กรุงเทพมหานคร", display: "Bangkok" },
        { id: "ภูเก็ต", display: "Phuket" },
        { id: "เชียงใหม่", display: "Chiang Mai" },
      ]);
    });

    it("should handle error and return empty array", async () => {
      mockSupabase.mockTableError("_rpc", new Error("RPC_ERROR"));
      mockSupabase.mockTableError("properties_details", new Error("DB_ERROR"));

      const provinces = await getPublicProvincesAction();
      expect(provinces).toEqual([]);
    });
  });

  describe("getPopularAreasAction", () => {
    it("should return admin mode area names when onlyActive is false", async () => {
      mockSupabase.mockTableResult("popular_areas_v3", [{ name: "Asoke" }, { name: "Thonglor" }]);

      const areas = await getPopularAreasAction({ onlyActive: false });
      expect(areas).toEqual(["Asoke", "Thonglor"]);
    });

    it("should deduplicate area names (trim + case-insensitive) in admin mode", async () => {
      mockSupabase.mockTableResult("popular_areas_v3", [
        { name: { th: "แบริ่ง" }, province: "กรุงเทพมหานคร" },
        { name: { th: " แบริ่ง " }, province: "สมุทรปราการ" },
        { name: { th: "แบริ่ง" }, province: "สมุทรปราการ" },
        { name: "Asoke", province: "กรุงเทพมหานคร" },
        { name: "asoke ", province: "กรุงเทพมหานคร" },
        { name: { th: "   " }, province: "กรุงเทพมหานคร" },
      ]);

      const areas = await getPopularAreasAction({ onlyActive: false, province: "กรุงเทพมหานคร" });
      expect(areas).toEqual(["แบริ่ง", "Asoke"]);
    });

    it("should aggregate popular areas with cover images in public mode via RPC", async () => {
      mockSupabase
        .mockTableResult("_rpc", [
          { popular_area: "Asoke", province: "กรุงเทพมหานคร", property_count: 2, cover_image: "http://img.com/asoke-prop.jpg" },
          { popular_area: "Thonglor", province: "กรุงเทพมหานคร", property_count: 1, cover_image: null },
        ])
        .mockTableResult("popular_areas_v3", [
          { id: "a1", name: { th: "Asoke", en: "Asoke" }, slug: "asoke", image_url: "http://img.com/asoke.jpg", province: "กรุงเทพมหานคร", is_active: true },
          { id: "a2", name: { th: "Thonglor", en: "Thonglor" }, slug: "thonglor", image_url: "http://img.com/thonglor.jpg", province: "กรุงเทพมหานคร", is_active: true },
        ]);

      const areas = await getPopularAreasAction("Bangkok");
      expect(areas).toHaveLength(2);
      expect(areas[0].name).toBe("Asoke");
      expect(areas[0].count).toBe(2); // 2 properties in Asoke
      expect(areas[0].cover).toBe("http://img.com/asoke-prop.jpg"); // Prioritizes active property cover

      expect(areas[1].name).toBe("Thonglor");
      expect(areas[1].count).toBe(1);
      expect(areas[1].cover).toBe("http://img.com/thonglor.jpg"); // Falls back to master image_url
    });

    it("should not fall back to full-table scan when RPC succeeds with empty array", async () => {
      mockSupabase
        .mockTableResult("_rpc", [])
        .mockTableResult("popular_areas_v3", []);

      const areas = await getPopularAreasAction("เชียงใหม่");
      expect(areas).toEqual([]);
      expect(mockSupabase.from).not.toHaveBeenCalledWith("properties_core");
      expect(mockSupabase.from).not.toHaveBeenCalledWith("property_media_v3");
    });

    it("should fall back to properties_core when RPC fails", async () => {
      mockSupabase
        .mockTableError("_rpc", new Error("function does not exist"))
        .mockTableResult("properties_core", [
          { details: { address_info: { popular_area: "Asoke", province: "กรุงเทพมหานคร" } } },
          { details: { address_info: { popular_area: "Asoke", province: "กรุงเทพมหานคร" } } },
          { details: { address_info: { popular_area: "Thonglor", province: "กรุงเทพมหานคร" } } },
        ])
        .mockTableResult("property_media_v3", [])
        .mockTableResult("popular_areas_v3", [
          { id: "a1", name: { th: "Asoke", en: "Asoke" }, slug: "asoke", image_url: "http://img.com/asoke.jpg", province: "กรุงเทพมหานคร", is_active: true },
          { id: "a2", name: { th: "Thonglor", en: "Thonglor" }, slug: "thonglor", image_url: "http://img.com/thonglor.jpg", province: "กรุงเทพมหานคร", is_active: true },
        ]);

      const areas = await getPopularAreasAction("Bangkok");
      expect(areas).toHaveLength(2);
      expect(areas[0].name).toBe("Asoke");
      expect(areas[0].count).toBe(2);
    });

    it("should return empty array if no active properties found", async () => {
      mockSupabase.mockTableResult("_rpc", []);

      const areas = await getPopularAreasAction();
      expect(areas).toEqual([]);
    });

    it("should handle error gracefully in public mode", async () => {
      mockSupabase.mockTableError("_rpc", new Error("RPC_ERROR"));
      mockSupabase.mockTableError("properties_core", new Error("PROP_ERROR"));

      const areas = await getPopularAreasAction();
      expect(areas).toEqual([]);
    });
  });
});
