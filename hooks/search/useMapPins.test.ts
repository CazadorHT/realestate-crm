import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useMapPins, R2_MAP_PINS_URL, __resetMapPinsClientCacheForTest } from "./useMapPins";
import type { MapPinsPayload, SlimMapPin } from "@/lib/services/map-pins";

function makePin(id: string): SlimMapPin {
  return {
    id,
    slug: `slug-${id}`,
    title: `Property ${id}`,
    property_type: "CONDO",
    listing_type: "RENT",
    price: null,
    rental_price: 25000,
    latitude: 13.73,
    longitude: 100.56,
  } as unknown as SlimMapPin;
}

function makePayload(ids: string[]): MapPinsPayload {
  return {
    pins: ids.map(makePin),
    stations: [],
    generatedAt: Date.now(),
  };
}

describe("useMapPins", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    __resetMapPinsClientCacheForTest();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("does NOT trigger cache-bust refetch when all requiredIds are already present", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => makePayload(["p1", "p2"]),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useMapPins(true, null, ["p1", "p2"]));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.pins.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(R2_MAP_PINS_URL);
  });

  it("falls back to /api/public/map-pins when R2 snapshot returns 404", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p1", "p2"]),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useMapPins(true, null, ["p1", "p2"]));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.pins.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(R2_MAP_PINS_URL);
    expect(fetchMock.mock.calls[1][0]).toBe("/api/public/map-pins");
  });

  it("triggers exactly ONE cache-bust refetch when a requiredId is missing and updates pins", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p1"]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p2", "p1"]),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useMapPins(true, null, ["p2", "p1"]));

    await waitFor(() => expect(result.current.pins.map((p) => p.id)).toEqual(["p2", "p1"]));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/^\/api\/public\/map-pins\?v=\d+$/);
  });

  it("never wipes existing pins if the cache-bust refetch returns an empty error-fallback payload", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p1"]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ pins: [], stations: [], generatedAt: Date.now() }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useMapPins(true, null, ["p2", "p1"]));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    // Existing valid pin must remain intact
    expect(result.current.pins.map((p) => p.id)).toEqual(["p1"]);
  });

  it("does not loop infinitely if missing ID still isn't in pins after bust refetch, but re-checks if a newer requiredKey arrives", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p1"]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p1"]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makePayload(["p3", "p1"]),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const { result, rerender } = renderHook(
      ({ ids }) => useMapPins(true, null, ids),
      { initialProps: { ids: ["p2", "p1"] } }
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    // Re-rendering with same IDs must NOT trigger another fetch
    rerender({ ids: ["p2", "p1"] });
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Navigating/receiving a newer listing ID in same session DOES check once
    rerender({ ids: ["p3", "p1"] });
    await waitFor(() => expect(result.current.pins.map((p) => p.id)).toEqual(["p3", "p1"]));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
