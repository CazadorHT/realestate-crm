import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getCachedValue,
  setCachedValue,
  invalidateCachedKey,
  invalidateCachedPrefix,
  fetchWithClientCache,
} from "./client-ttl-cache";

describe("client-ttl-cache (cross-tab localStorage TTL cache)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    window.localStorage.clear();
    invalidateCachedPrefix("");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("caches values in localStorage across reads and expires cleanly after TTL", async () => {
    const fetcher = vi.fn().mockResolvedValue(["ทองหล่อ", "เอกมัย"]);

    const first = await fetchWithClientCache("popular_areas:กรุงเทพมหานคร", 60_000, fetcher);
    expect(first).toEqual(["ทองหล่อ", "เอกมัย"]);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Hit within TTL -> 0 extra fetcher calls
    vi.advanceTimersByTime(30_000);
    const second = await fetchWithClientCache("popular_areas:กรุงเทพมหานคร", 60_000, fetcher);
    expect(second).toEqual(["ทองหล่อ", "เอกมัย"]);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Expire past TTL -> refetches
    vi.advanceTimersByTime(31_000);
    fetcher.mockResolvedValueOnce(["ทองหล่อ", "เอกมัย", "พร้อมพงษ์"]);
    const third = await fetchWithClientCache("popular_areas:กรุงเทพมหานคร", 60_000, fetcher);
    expect(third).toEqual(["ทองหล่อ", "เอกมัย", "พร้อมพงษ์"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent in-flight requests for the same key", async () => {
    let resolveFn!: (val: string[]) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveFn = resolve;
        }),
    );

    const p1 = fetchWithClientCache("transit_stations", 60_000, fetcher);
    const p2 = fetchWithClientCache("transit_stations", 60_000, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    resolveFn(["BTS_ASOK", "MRT_SUKHUMVIT"]);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(["BTS_ASOK", "MRT_SUKHUMVIT"]);
    expect(r2).toEqual(["BTS_ASOK", "MRT_SUKHUMVIT"]);
  });

  it("invalidates single keys and prefixes cleanly (e.g. after adding a new area or station)", () => {
    setCachedValue("popular_areas:กรุงเทพมหานคร", ["อโศก"], 60_000);
    setCachedValue("popular_areas:ภูเก็ต", ["บางเทา"], 60_000);
    setCachedValue("transit_stations", ["BTS_ASOK"], 60_000);

    invalidateCachedPrefix("popular_areas:");
    expect(getCachedValue("popular_areas:กรุงเทพมหานคร")).toBeNull();
    expect(getCachedValue("popular_areas:ภูเก็ต")).toBeNull();
    expect(getCachedValue("transit_stations")).toEqual(["BTS_ASOK"]);

    invalidateCachedKey("transit_stations");
    expect(getCachedValue("transit_stations")).toBeNull();
  });

  it("does not poison cache when shouldCache returns false (e.g. empty error fallback)", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["BTS"]);

    const first = await fetchWithClientCache("transit_types", 60_000, fetcher, {
      shouldCache: (arr) => Array.isArray(arr) && arr.length > 0,
    });
    expect(first).toEqual([]);

    const second = await fetchWithClientCache("transit_types", 60_000, fetcher, {
      shouldCache: (arr) => Array.isArray(arr) && arr.length > 0,
    });
    expect(second).toEqual(["BTS"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("falls back to in-memory cache gracefully if localStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });

    setCachedValue("commission_rules:global", { flatPercentage: 3 }, 60_000);
    expect(getCachedValue("commission_rules:global")).toEqual({ flatPercentage: 3 });
  });
});
