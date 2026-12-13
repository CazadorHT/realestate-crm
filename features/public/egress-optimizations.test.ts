import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

describe("PostgREST Egress Optimizations & Surgical Cache Invalidation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockSupabase.clear();

    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockSupabase),
      createPublicClient: vi.fn().mockReturnValue(mockSupabase),
    }));
  });

  it("getMasterTransitStationsList uses lean JSON path select and normalizes numeric/empty coords", async () => {
    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
    }));

    mockSupabase.mockTableResult("ref_master_data", [
      {
        code: "BTS_ASOKE",
        label: { th: "อโศก", en: "Asok" },
        sort_order: 1,
        slug: "bts-asok",
        transit_type: "BTS",
        line_name: "BTS Sukhumvit",
        line_color: "#22C55E",
        latitude: "13.7367",
        longitude: "100.5603",
      },
      {
        code: "MRT_YELLOW_SI_LASALLE",
        label: { th: "ศรีลาซาล", en: "Si Lasalle" },
        sort_order: 2,
        slug: null,
        transit_type: "MRT_YELLOW",
        line_name: null,
        line_color: null,
        latitude: "",
        longitude: null,
      },
    ]);

    const { getMasterTransitStationsList } = await import("./stations");
    const rows = await getMasterTransitStationsList();

    // Must NOT pull raw `metadata` column in bulk list
    const selectArg = String(mockSupabase.select.mock.calls[0]?.[0] || "");
    expect(selectArg).toContain("slug:metadata->>slug");
    expect(selectArg).not.toMatch(/(^|,\s*)metadata(\s*,|$)/);

    expect(rows).toHaveLength(2);
    expect(rows[0].metadata).toEqual({
      slug: "bts-asok",
      transit_type: "BTS",
      line_name: "BTS Sukhumvit",
      line_color: "#22C55E",
      latitude: 13.7367,
      longitude: 100.5603,
    });
    expect(rows[1].metadata.latitude).toBeUndefined();
    expect(rows[1].metadata.longitude).toBeUndefined();
  });

  it("getStationBySlug fetches full SEO metadata for ONLY the matched station (and skips metadata query for unknown slugs)", async () => {
    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
    }));

    mockSupabase
      // 1. Lean master list
      .mockTableResult("ref_master_data", [
        {
          code: "BTS_ASOKE",
          label: { th: "อโศก", en: "Asok" },
          sort_order: 1,
          slug: "bts-asok",
          transit_type: "BTS",
          line_name: "BTS",
          line_color: "#22C55E",
          latitude: "13.7367",
          longitude: "100.5603",
        },
      ])
      // 2. Property count near station (> 0)
      .mockTableResult("properties_public_list", [{ id: "p1" }], 5)
      // 3. Single-row full metadata lookup
      .mockTableResult("ref_master_data", {
        metadata: {
          seo_title: "คอนโดใกล้ BTS อโศก",
          seo_description: "รวมคอนโดใกล้ BTS อโศก",
          description: { th: "บทความไทย", en: "English essay" },
          bg_image: "https://cdn.vccasset.com/asok.jpg",
        },
      });

    const { getStationBySlug } = await import("./stations");
    const detail = await getStationBySlug("bts-asok");

    expect(detail).not.toBeNull();
    expect(detail!.seoTitle).toBe("คอนโดใกล้ BTS อโศก");
    expect(detail!.description?.en).toBe("English essay");
    expect(detail!.bgImage).toBe("https://cdn.vccasset.com/asok.jpg");

    // Weird case: unknown slug returns null immediately without hitting DB for metadata
    mockSupabase.clear();
    mockSupabase.mockTableResult("ref_master_data", [
      {
        code: "BTS_ASOKE",
        label: { th: "อโศก", en: "Asok" },
        sort_order: 1,
        slug: "bts-asok",
        transit_type: "BTS",
        line_name: "BTS",
        line_color: "#22C55E",
        latitude: "13.7367",
        longitude: "100.5603",
      },
    ]);
    const missing = await getStationBySlug("non-existent-station");
    expect(missing).toBeNull();
    expect(mockSupabase.from).toHaveBeenCalledTimes(1);
  });

  it("getProjectBySlug tags cache surgically with project-<slug> (not broad 'projects' tag)", async () => {
    const capturedCalls: Array<{ keys?: string[]; opts?: { tags?: string[] } }> = [];
    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb, keys, opts) => {
        capturedCalls.push({ keys, opts });
        return cb;
      }),
    }));

    mockSupabase
      .mockTableResult("projects", {
        id: "proj-1",
        name: { th: "นิว ดิสทริค อาร์ 9", en: "NUE District R9" },
        slug: "nue-district-r9",
        developer: "Noble",
        property_type: 1,
        province: "กรุงเทพมหานคร",
        district: "ห้วยขวาง",
        subdistrict: "ห้วยขวาง",
        latitude: 13.75,
        longitude: 100.56,
        year_completed: 2025,
        total_units: 1441,
        description: { th: "รายละเอียดเต็ม" },
        image_url: "https://cdn.vccasset.com/p.jpg",
        gallery_urls: [],
        facilities: [],
        nearest_station_code: "MRT_RAMA9",
        nearest_station_distance: 180,
        seo_title: null,
        seo_description: null,
        sort_order: 1,
        google_maps_url: null,
      })
      .mockTableResult("mv_project_property_stats", {
        property_count: 12,
        price_min: 3900000,
        price_max: 9500000,
        rental_min: 18000,
        rental_max: 45000,
        primary_popular_area: "พระราม 9",
      })
      .mockTableResult("popular_areas_v3", [
        {
          name: { th: "พระราม 9", en: "Rama 9", cn: "拉玛九", ru: "Рама 9" },
          name_th: "พระราม 9",
          name_en: "Rama 9",
          name_cn: "拉玛九",
          name_ru: "Рама 9",
          slug: "rama-9",
        },
      ]);

    const { getProjectBySlug } = await import("./projects");
    const proj = await getProjectBySlug("nue-district-r9");

    expect(proj?.popularAreaEn).toBe("Rama 9");
    expect(proj?.popularAreaCn).toBe("拉玛九");

    const projectCall = capturedCalls.find((c) => c.keys?.[0] === "public-project-by-slug-v4");
    expect(projectCall?.opts?.tags).toContain("project-nue-district-r9");
    expect(projectCall?.opts?.tags).toContain("project-detail");
    expect(projectCall?.opts?.tags).not.toContain("projects");
  });

  it("revalidatePropertyPublicCache scopes tags cleanly for single-property, Thai slug, project CRUD, and bulk mutations", async () => {
    const revalidateTagSpy = vi.fn();
    const revalidatePathSpy = vi.fn();
    const inngestSendSpy = vi.fn().mockResolvedValue({});

    vi.doMock("next/cache", () => ({
      revalidateTag: revalidateTagSpy,
      revalidatePath: revalidatePathSpy,
      unstable_cache: vi.fn((cb) => cb),
    }));
    vi.doMock("@/lib/cloudflare", () => ({
      purgeCloudflareCache: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock("@/lib/redis", () => ({ redis: null }));
    vi.doMock("@/lib/inngest/client", () => ({
      inngest: { send: inngestSendSpy },
    }));

    const prevEnv = process.env.INNGEST_EVENT_KEY;
    process.env.INNGEST_EVENT_KEY = "test-key";

    try {
      const { revalidatePropertyPublicCache } = await import(
        "@/features/properties/actions/revalidate-property-cache"
      );

      // Case A: Single property save with Thai project slug -> NEVER wipes global "projects" or "property-detail"
      await revalidatePropertyPublicCache({
        slug: "condo-r9",
        projectSlug: "เดอะ-ซิตี้",
      });

      const tier1TagsA = revalidateTagSpy.mock.calls.map(([t]) => t);
      expect(tier1TagsA).toContain("property-condo-r9");
      expect(tier1TagsA).toContain("project-เดอะ-ซิตี้");
      expect(tier1TagsA).toContain(`project-${encodeURI("เดอะ-ซิตี้")}`);
      expect(tier1TagsA).not.toContain("projects");
      expect(tier1TagsA).not.toContain("property-detail");
      expect(tier1TagsA).not.toContain("project-detail");

      const tier2PayloadA = inngestSendSpy.mock.calls[0]?.[0]?.data;
      expect(tier2PayloadA.tags).not.toContain("projects");
      expect(tier2PayloadA.tags).not.toContain("property-detail");

      // Case B: Project-only CRUD (no property slug) -> Tier 2 refreshes "projects" & "project-slugs"
      revalidateTagSpy.mockClear();
      inngestSendSpy.mockClear();
      await revalidatePropertyPublicCache({ projectSlug: "new-tower" });

      const tier2PayloadB = inngestSendSpy.mock.calls[0]?.[0]?.data;
      expect(tier2PayloadB.tags).toContain("projects");
      expect(tier2PayloadB.tags).toContain("project-slugs");
      expect(tier2PayloadB.tags).not.toContain("property-detail");

      // Case C: Bulk mutation (no slug & no projectSlug) -> Tier 2 refreshes all detail caches
      inngestSendSpy.mockClear();
      await revalidatePropertyPublicCache();
      const tier2PayloadC = inngestSendSpy.mock.calls[0]?.[0]?.data;
      expect(tier2PayloadC.tags).toContain("property-detail");
      expect(tier2PayloadC.tags).toContain("project-detail");
      expect(tier2PayloadC.tags).toContain("projects");
    } finally {
      if (prevEnv === undefined) delete process.env.INNGEST_EVENT_KEY;
      else process.env.INNGEST_EVENT_KEY = prevEnv;
    }
  });
});
