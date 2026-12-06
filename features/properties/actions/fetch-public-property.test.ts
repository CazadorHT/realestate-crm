import { describe, it, expect, vi, beforeEach } from "vitest";

interface QueryStep {
  table: string;
  ops: Array<{ method: string; args: any[] }>;
}

function createRoutingSupabase(
  resolver: (step: QueryStep) => { data: any; error: any },
  rpcImpl?: (fn: string) => any
) {
  const history: QueryStep[] = [];

  const from = vi.fn((table: string) => {
    const step: QueryStep = { table, ops: [] };
    history.push(step);

    const builder: any = {
      select: (...args: any[]) => {
        step.ops.push({ method: "select", args });
        return builder;
      },
      eq: (...args: any[]) => {
        step.ops.push({ method: "eq", args });
        return builder;
      },
      is: (...args: any[]) => {
        step.ops.push({ method: "is", args });
        return builder;
      },
      not: (...args: any[]) => {
        step.ops.push({ method: "not", args });
        return builder;
      },
      filter: (...args: any[]) => {
        step.ops.push({ method: "filter", args });
        return builder;
      },
      contains: (...args: any[]) => {
        step.ops.push({ method: "contains", args });
        return builder;
      },
      order: (...args: any[]) => {
        step.ops.push({ method: "order", args });
        return builder;
      },
      limit: (...args: any[]) => {
        step.ops.push({ method: "limit", args });
        return builder;
      },
      maybeSingle: () => Promise.resolve(resolver(step)),
      then: (resolve: any, reject?: any) =>
        Promise.resolve(resolver(step)).then(resolve, reject),
    };
    return builder;
  });

  const client: any = { from };
  if (rpcImpl) {
    client.rpc = vi.fn(rpcImpl);
  }
  return { client, history };
}

describe("Diff Unit Tests - Master Data & Public Property Slug Resolution", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
    }));
  });

  describe("getProvincePropertyCountsAction", () => {
    it("uses get_public_province_counts RPC when available", async () => {
      const { client } = createRoutingSupabase(
        () => ({ data: [], error: null }),
        async (fn) => {
          expect(fn).toBe("get_public_province_counts");
          return {
            data: [
              { province: "กรุงเทพมหานคร", property_count: 42 },
              { province: "ภูเก็ต", property_count: "15" },
            ],
            error: null,
          };
        }
      );

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getProvincePropertyCountsAction } = await import("./fetch-master-data");
      const counts = await getProvincePropertyCountsAction();

      expect(counts).toEqual({
        กรุงเทพมหานคร: 42,
        ภูเก็ต: 15,
      });
      expect(client.from).not.toHaveBeenCalled();
    });

    it("falls back to properties_details aggregation when RPC errors", async () => {
      const { client } = createRoutingSupabase(
        (step) => {
          expect(step.table).toBe("properties_details");
          return {
            data: [
              { province: "กรุงเทพมหานคร" },
              { province: "กรุงเทพมหานคร" },
              { province: " เชียงใหม่ " },
              { province: null },
            ],
            error: null,
          };
        },
        async () => ({ data: null, error: { message: "function does not exist" } })
      );

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getProvincePropertyCountsAction } = await import("./fetch-master-data");
      const counts = await getProvincePropertyCountsAction();

      expect(counts).toEqual({
        กรุงเทพมหานคร: 2,
        เชียงใหม่: 1,
      });
    });

    it("handles missing rpc method, NaN/null counts, and empty province names in RPC", async () => {
      const { client } = createRoutingSupabase(
        () => ({ data: [], error: null }),
        async () => ({
          data: [
            { province: null, property_count: 5 },
            { province: "", property_count: 3 },
            { province: "ชลบุรี", property_count: "not-a-number" },
            { province: "นนทบุรี", property_count: null },
          ],
          error: null,
        })
      );

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getProvincePropertyCountsAction } = await import("./fetch-master-data");
      const counts = await getProvincePropertyCountsAction();

      expect(counts).toEqual({
        ชลบุรี: 0,
        นนทบุรี: 0,
      });
    });

    it("falls back when supabase.rpc is not a function and returns {} when fallback errors", async () => {
      const { client } = createRoutingSupabase(() => ({
        data: null,
        error: { message: "DB connection dropped" },
      }));

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getProvincePropertyCountsAction } = await import("./fetch-master-data");
      const counts = await getProvincePropertyCountsAction();

      expect(counts).toEqual({});
    });
  });

  describe("getPublicPropertyDetail slug lookup order", () => {
    it("skips all slug lookups when given a valid UUID", async () => {
      const validUuid = "123e4567-e89b-12d3-a456-426614174000";
      const { client, history } = createRoutingSupabase(() => ({
        data: null,
        error: null,
      }));

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      const res = await getPublicPropertyDetail(validUuid);

      expect(res).toBeNull();
      expect(history).toHaveLength(1);
      expect(history[0].table).toBe("properties_core");
      expect(
        history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id" && o.args[1] === validUuid)
      ).toBe(true);
    });

    it("returns null immediately without executing detail query when all 4 slug lookups miss", async () => {
      const { client, history } = createRoutingSupabase(() => ({
        data: null,
        error: null,
      }));

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      const res = await getPublicPropertyDetail("non-existent-slug-xyz");

      expect(res).toBeNull();
      expect(history.map((h) => h.table)).toEqual([
        "properties_core", // query builder initialized
        "properties_core", // 1. core.slug
        "properties_details", // 2. meta_data->>slug
        "properties_details", // 3. address_info.slug
        "property_slug_history", // 4. history
      ]);
      expect(history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id")).toBe(false);
    });
    it("resolves via properties_core.slug first without querying properties_details", async () => {
      const { client, history } = createRoutingSupabase((step) => {
        const selectArg = step.ops.find((o) => o.method === "select")?.args[0];
        if (step.table === "properties_core" && selectArg === "id") {
          return { data: { id: "prop-1" }, error: null };
        }
        return { data: null, error: null };
      });

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      await getPublicPropertyDetail("luxury-condo-asoke");

      expect(history.map((h) => h.table)).toEqual([
        "properties_core", // 0. main detail query builder (initialized first)
        "properties_core", // 1. core slug lookup
      ]);
      expect(history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id" && o.args[1] === "prop-1")).toBe(true);
    });

    it("falls back to meta_data->>slug when properties_core.slug misses", async () => {
      const { client, history } = createRoutingSupabase((step) => {
        if (step.table === "properties_details" && step.ops.some((o) => o.method === "filter")) {
          return { data: { property_id: "prop-meta" }, error: null };
        }
        return { data: null, error: null };
      });

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      await getPublicPropertyDetail("meta-slug-test");

      expect(history.map((h) => h.table)).toEqual([
        "properties_core", // main detail query builder
        "properties_core", // 1. core.slug
        "properties_details", // 2. meta_data->>slug
      ]);
      expect(
        history[2].ops.some(
          (o) => o.method === "filter" && o.args[0] === "meta_data->>slug" && o.args[1] === "eq" && o.args[2] === "meta-slug-test"
        )
      ).toBe(true);
      expect(history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id" && o.args[1] === "prop-meta")).toBe(true);
    });

    it("falls back to address_info.slug when both core.slug and meta_data->>slug miss", async () => {
      const { client, history } = createRoutingSupabase((step) => {
        if (step.table === "properties_details" && step.ops.some((o) => o.method === "contains")) {
          return { data: { property_id: "prop-addr" }, error: null };
        }
        return { data: null, error: null };
      });

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      await getPublicPropertyDetail("addr-slug-test");

      expect(history.map((h) => h.table)).toEqual([
        "properties_core", // main detail query builder
        "properties_core", // 1. core.slug
        "properties_details", // 2. meta_data->>slug
        "properties_details", // 3. address_info.slug
      ]);
      expect(
        history[3].ops.some(
          (o) => o.method === "contains" && o.args[0] === "address_info" && o.args[1]?.slug === "addr-slug-test"
        )
      ).toBe(true);
      expect(history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id" && o.args[1] === "prop-addr")).toBe(true);
    });

    it("falls back to property_slug_history when all 3 active slug lookups miss", async () => {
      const { client, history } = createRoutingSupabase((step) => {
        if (step.table === "property_slug_history") {
          return { data: { property_id: "prop-hist" }, error: null };
        }
        return { data: null, error: null };
      });

      vi.doMock("@/lib/supabase/server", () => ({
        createClient: vi.fn().mockResolvedValue(client),
        createPublicClient: vi.fn().mockReturnValue(client),
      }));

      const { getPublicPropertyDetail } = await import("./fetch-public-property");
      await getPublicPropertyDetail("old-legacy-slug");

      expect(history.map((h) => h.table)).toEqual([
        "properties_core", // main detail query builder
        "properties_core", // 1. core.slug
        "properties_details", // 2. meta_data->>slug
        "properties_details", // 3. address_info.slug
        "property_slug_history", // 4. history
      ]);
      expect(history[0].ops.some((o) => o.method === "eq" && o.args[0] === "id" && o.args[1] === "prop-hist")).toBe(true);
    });
  });
});
