import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

describe("Detail Page ISR Cache Isolation & Shared Pool Optimization", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockSupabase.clear();
  });

  it("SameProjectPropertiesSection shares 1 cache entry per project, excludes currentPropertyId, and never tags global 'properties'", async () => {
    const cacheCalls: Array<{ keys: string[]; opts: { revalidate?: number; tags?: string[] } }> = [];
    const fetchUncached = vi.fn().mockResolvedValue({
      properties: [
        { id: "prop-1", project_id: "proj-a", title: "Unit 1" },
        { id: "prop-2", project_id: "proj-a", title: "Unit 2" },
        { id: "prop-3", project_id: "proj-a", title: "Unit 3" },
        { id: "prop-4", project_id: "proj-a", title: "Unit 4" },
        { id: "prop-5", project_id: "proj-a", title: "Unit 5" },
      ],
      facets: null,
    });
    const cachedGetPublicProperties = vi.fn();

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb, keys, opts) => {
        cacheCalls.push({ keys, opts });
        return cb;
      }),
    }));
    vi.doMock("@/lib/services/properties", () => ({
      fetchPublicPropertiesUncached: fetchUncached,
      getPublicProperties: cachedGetPublicProperties,
    }));
    vi.doMock("./SameProjectPropertiesClient", () => ({
      SameProjectPropertiesClient: (props: any) => props,
    }));

    const { SameProjectPropertiesSection } = await import("./SameProjectPropertiesSection");

    const el1: any = await SameProjectPropertiesSection({
      currentPropertyId: "prop-1",
      projectId: "proj-a",
      projectSlug: "the-line-sukhumvit",
      limit: 3,
    });
    const el2: any = await SameProjectPropertiesSection({
      currentPropertyId: "prop-2",
      projectId: "proj-a",
      projectSlug: "the-line-sukhumvit",
      limit: 3,
    });

    // Both sibling units MUST produce the exact same cache key (no currentPropertyId in key)
    expect(cacheCalls).toHaveLength(2);
    expect(cacheCalls[0].keys).toEqual(cacheCalls[1].keys);
    expect(cacheCalls[0].keys).not.toContain("prop-1");
    expect(cacheCalls[0].keys).not.toContain("prop-2");

    // Must NOT attach global "properties" tag, and MUST NOT call nested getPublicProperties
    expect(cacheCalls[0].opts.tags).not.toContain("properties");
    expect(cacheCalls[0].opts.tags).toContain("project-the-line-sukhumvit");
    expect(cacheCalls[0].opts.tags).toContain("project-id-proj-a");
    expect(cachedGetPublicProperties).not.toHaveBeenCalled();

    // Must filter out the exact currentPropertyId and slice to limit
    expect(el1.props.properties.map((p: any) => p.id)).toEqual(["prop-2", "prop-3", "prop-4"]);
    expect(el2.props.properties.map((p: any) => p.id)).toEqual(["prop-1", "prop-3", "prop-4"]);
  });

  it("SimilarPropertiesSection shares 1 area bucket across different properties/projects, short-circuits extra tiers, and never tags 'properties'", async () => {
    const cacheCalls: Array<{ keys: string[]; opts: { revalidate?: number; tags?: string[] } }> = [];
    const fetchUncached = vi.fn().mockResolvedValue({
      properties: [
        { id: "a1", project_id: "p1", title: "P1-1" },
        { id: "a2", project_id: "p1", title: "P1-2" },
        { id: "a3", project_id: "p2", title: "P2-1" },
        { id: "a4", project_id: "p3", title: "P3-1" },
        { id: "a5", project_id: "p4", title: "P4-1" },
        { id: "a6", project_id: "p5", title: "P5-1" },
        { id: "a7", project_id: "p6", title: "P6-1" },
        { id: "a8", project_id: "p7", title: "P7-1" },
      ],
      facets: null,
    });
    const cachedGetPublicProperties = vi.fn();

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb, keys, opts) => {
        cacheCalls.push({ keys, opts });
        return cb;
      }),
    }));
    vi.doMock("@/lib/services/properties", () => ({
      fetchPublicPropertiesUncached: fetchUncached,
      getPublicProperties: cachedGetPublicProperties,
    }));
    vi.doMock("./SimilarPropertiesClient", () => ({
      SimilarPropertiesClient: (props: any) => props,
    }));

    const { SimilarPropertiesSection } = await import("./SimilarPropertiesSection");

    const elA: any = await SimilarPropertiesSection({
      currentPropertyId: "a1",
      projectId: "p1",
      propertyType: "CONDO",
      province: "กรุงเทพมหานคร",
      popularArea: "ทองหล่อ",
      district: "วัฒนา",
      limit: 4,
    });
    const elB: any = await SimilarPropertiesSection({
      currentPropertyId: "a3",
      projectId: "p2",
      propertyType: "CONDO",
      province: "กรุงเทพมหานคร",
      popularArea: "ทองหล่อ",
      district: "วัฒนา",
      limit: 4,
    });

    // Different properties & projects in the same area MUST share the EXACT same cache key
    expect(cacheCalls).toHaveLength(2);
    expect(cacheCalls[0].keys).toEqual(cacheCalls[1].keys);
    expect(cacheCalls[0].keys).not.toContain("a1");
    expect(cacheCalls[0].keys).not.toContain("p1");
    expect(cacheCalls[0].keys).not.toContain("a3");
    expect(cacheCalls[0].keys).not.toContain("p2");

    // Must NOT attach global "properties" tag & must NOT call nested getPublicProperties
    expect(cacheCalls[0].opts.tags).not.toContain("properties");
    expect(cacheCalls[0].opts.tags).toContain("similar-properties");
    expect(cachedGetPublicProperties).not.toHaveBeenCalled();

    // Since Tier 1 has 8 items across 7 projects (worst-case remaining = 6 >= 6), Tier 1.5/2/3 must NOT run
    // 1 call per render in uncached mock = 2 total (not 8!)
    expect(fetchUncached).toHaveBeenCalledTimes(2);

    // Property a1 (project p1) excludes a1 and sibling a2
    expect(elA.props.properties.map((p: any) => p.id)).toEqual(["a3", "a4", "a5", "a6"]);
    expect(elA.props.sameAreaMatchCount).toBe(7);

    // Property a3 (project p2) excludes a3, keeps p1 units
    expect(elB.props.properties.map((p: any) => p.id)).toEqual(["a1", "a2", "a4", "a5"]);
    expect(elB.props.sameAreaMatchCount).toBe(7);
  });

  it("SimilarPropertiesSection falls back to district/province tiers when Tier 1 is dominated by 1 project", async () => {
    const fetchUncached = vi
      .fn()
      // Tier 1: 5 units all in the SAME project p1 (worst-case remaining = 0 < 6!)
      .mockResolvedValueOnce({
        properties: [
          { id: "p1-u1", project_id: "p1" },
          { id: "p1-u2", project_id: "p1" },
          { id: "p1-u3", project_id: "p1" },
          { id: "p1-u4", project_id: "p1" },
          { id: "p1-u5", project_id: "p1" },
        ],
        facets: null,
      })
      // Tier 2 (district): 6 distinct projects
      .mockResolvedValueOnce({
        properties: [
          { id: "d1", project_id: "p2" },
          { id: "d2", project_id: "p3" },
          { id: "d3", project_id: "p4" },
          { id: "d4", project_id: "p5" },
          { id: "d5", project_id: "p6" },
          { id: "d6", project_id: "p7" },
        ],
        facets: null,
      });

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
    }));
    vi.doMock("@/lib/services/properties", () => ({
      fetchPublicPropertiesUncached: fetchUncached,
    }));
    vi.doMock("@/lib/utils/nearby-areas", () => ({
      getStrictNearbyNeighborhoods: vi.fn().mockReturnValue([]),
    }));
    vi.doMock("./SimilarPropertiesClient", () => ({
      SimilarPropertiesClient: (props: any) => props,
    }));

    const { SimilarPropertiesSection } = await import("./SimilarPropertiesSection");

    const el: any = await SimilarPropertiesSection({
      currentPropertyId: "p1-u1",
      projectId: "p1",
      propertyType: "CONDO",
      province: "กรุงเทพมหานคร",
      popularArea: "บางนา",
      district: "บางนา",
      limit: 4,
    });

    // Tier 2 ran to rescue p1 viewers, and Tier 3 short-circuited because worst-case remaining is now 6
    expect(fetchUncached).toHaveBeenCalledTimes(2);
    expect(el.props.properties.map((p: any) => p.id)).toEqual(["d1", "d2", "d3", "d4"]);
    expect(el.props.properties.every((p: any) => p.matchTier === "nearby_area")).toBe(true);
  });

  it("getRelatedProjects and getPropertiesInProject omit global 'properties' tag so detail pages stay warm on ISR", async () => {
    const cacheCalls: Array<{ keys: string[]; opts: { revalidate?: number; tags?: string[] } }> = [];

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb, keys, opts) => {
        cacheCalls.push({ keys, opts });
        return cb;
      }),
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: vi.fn().mockResolvedValue(mockSupabase),
      createPublicClient: vi.fn().mockReturnValue(mockSupabase),
    }));
    vi.doMock("@/features/public/popular-areas", () => ({
      getPopularAreasLookupMap: vi.fn().mockResolvedValue({}),
    }));

    mockSupabase
      .mockTableResult("projects", [
        {
          id: "proj-2",
          name: { th: "โครงการสอง", en: "Project Two" },
          slug: "project-two",
          province: "กรุงเทพมหานคร",
          district: "วัฒนา",
        },
      ])
      .mockTableResult("mv_project_property_stats", [])
      .mockTableResult("properties_core", [])
      .mockTableResult("properties_public_list", [{ id: "u1", slug: "unit-1" }], 1)
      .mockTableResult("property_media_v3", []);

    const { getRelatedProjects, getPropertiesInProject } = await import("@/features/public/projects");

    await getRelatedProjects("proj-1", "วัฒนา", "กรุงเทพมหานคร", 4);
    await getPropertiesInProject("proj-1", { limit: 12, projectSlug: "project-one" });

    const discoveryCall = cacheCalls.find((c) => c.keys[0] === "public-projects-discovery-v1");
    const projectUnitsCall = cacheCalls.find((c) => c.keys[0] === "public-properties-in-project-v2");

    expect(discoveryCall).toBeDefined();
    expect(discoveryCall?.opts.tags).not.toContain("properties");
    expect(discoveryCall?.opts.tags).toContain("projects");

    expect(projectUnitsCall).toBeDefined();
    expect(projectUnitsCall?.opts.tags).not.toContain("properties");
    expect(projectUnitsCall?.opts.tags).toContain("project-project-one");
    expect(projectUnitsCall?.opts.tags).toContain("project-id-proj-1");
  });

  it("revalidatePropertyPublicCache invalidates project-id-<id> tags for /api/public/projects/[id]/properties immediately", async () => {
    const revalidatedTags: string[] = [];
    vi.doMock("next/cache", () => ({
      revalidateTag: vi.fn((tag: string) => revalidatedTags.push(tag)),
      revalidatePath: vi.fn(),
    }));
    vi.doMock("@/lib/cloudflare", () => ({
      purgeCloudflareCache: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock("@/lib/inngest/client", () => ({
      inngest: { send: vi.fn().mockResolvedValue(undefined) },
    }));
    vi.doMock("@/lib/redis", () => ({ redis: null }));

    const { revalidatePropertyPublicCache } = await import(
      "@/features/properties/actions/revalidate-property-cache"
    );

    await revalidatePropertyPublicCache({
      slug: "unit-a",
      projectId: "proj-new",
      oldProjectId: "proj-old",
      projectSlug: "new-condo",
      oldProjectSlug: "old-condo",
    });

    expect(revalidatedTags).toContain("property-unit-a");
    expect(revalidatedTags).toContain("project-new-condo");
    expect(revalidatedTags).toContain("project-old-condo");
    expect(revalidatedTags).toContain("project-id-proj-new");
    expect(revalidatedTags).toContain("project-id-proj-old");
  });
});
