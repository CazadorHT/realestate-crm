"use client";

import { useState, useEffect, useMemo } from "react";
import type {
  SlimMapPin,
  MapTransitStation,
  MapPinsPayload,
} from "@/lib/services/map-pins";

// Browser-session singleton cache so switching between /properties?view=split and /map triggers 0 extra fetches
let clientPinsSingleton: MapPinsPayload | null = null;
let inflightPromise: Promise<MapPinsPayload> | null = null;
let inflightBustPromise: Promise<MapPinsPayload> | null = null;
let lastFreshCheckedKey: string | null = null;

/** @internal Test helper to reset module-level singleton state between unit tests */
export function __resetMapPinsClientCacheForTest() {
  clientPinsSingleton = null;
  inflightPromise = null;
  inflightBustPromise = null;
  lastFreshCheckedKey = null;
}

function hasPins(p: MapPinsPayload | null | undefined): p is MapPinsPayload {
  return Boolean(p && Array.isArray(p.pins) && p.pins.length > 0);
}

/** Returns true if any of the required IDs is missing from the payload (payload is stale). */
function isMissingIds(payload: MapPinsPayload | null, requiredIds: string[]): boolean {
  if (!hasPins(payload) || requiredIds.length === 0) return false;
  const ids = new Set(payload.pins.map((p) => p.id));
  return requiredIds.some((id) => !ids.has(id));
}

const CDN_ORIGIN = (
  process.env.NEXT_PUBLIC_CDN_URL?.trim() && process.env.NEXT_PUBLIC_CDN_URL.trim() !== "none"
    ? process.env.NEXT_PUBLIC_CDN_URL.trim()
    : "https://cdn.vccasset.com"
).replace(/\/+$/, "");

export const R2_MAP_PINS_URL = `${CDN_ORIGIN}/cache/map-pins.json`;

async function fetchPins(bust: boolean): Promise<MapPinsPayload> {
  // Normal loads read the static R2 snapshot first (0 PostgREST + 0 Vercel Function Invocations),
  // automatically falling back to /api/public/map-pins if R2 hasn't been populated yet.
  if (!bust) {
    try {
      const r2Res = await fetch(R2_MAP_PINS_URL, { method: "GET", cache: "default" });
      if (r2Res.ok) {
        const json = (await r2Res.json()) as MapPinsPayload;
        if (hasPins(json)) {
          clientPinsSingleton = json;
          return json;
        }
      }
    } catch {
      // Fall through to origin API
    }
  }

  // `v` creates a new CDN/browser cache key so a stale edge/browser copy is bypassed.
  const url = bust ? `/api/public/map-pins?v=${Date.now()}` : "/api/public/map-pins";
  const res = await fetch(url, { method: "GET", cache: bust ? "no-store" : "default" });
  if (!res.ok) throw new Error("Failed to load map pins");
  const json = (await res.json()) as MapPinsPayload;
  if (hasPins(json)) clientPinsSingleton = json;
  return json;
}

/**
 * @param requiredIds IDs known to be active from a fresher source (e.g. server-rendered
 *   listings). If the pins payload is missing any of them, it is treated as stale and
 *   re-fetched once with a cache-busting key.
 */
export function useMapPins(
  enabled: boolean,
  initialPayload?: MapPinsPayload | null,
  requiredIds?: string[]
) {
  const hasInitialValidData = hasPins(initialPayload);
  const hasSingletonValidData = hasPins(clientPinsSingleton);

  const requiredKey = useMemo(() => (requiredIds || []).filter(Boolean).join(","), [requiredIds]);

  const [data, setData] = useState<MapPinsPayload | null>(() => {
    if (hasInitialValidData) return initialPayload!;
    if (hasSingletonValidData) return clientPinsSingleton;
    return null;
  });

  const [isLoading, setIsLoading] = useState<boolean>(
    Boolean(enabled && !hasInitialValidData && !hasSingletonValidData)
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hasInitialValidData && !hasSingletonValidData) {
      clientPinsSingleton = initialPayload!;
    }
  }, [hasInitialValidData, hasSingletonValidData, initialPayload]);

  useEffect(() => {
    if (!enabled) return;
    const required = requiredKey ? requiredKey.split(",") : [];

    let cancelled = false;

    const run = (bust: boolean) => {
      if (bust) {
        if (!inflightBustPromise) {
          inflightBustPromise = fetchPins(true).finally(() => {
            inflightBustPromise = null;
          });
        }
        return inflightBustPromise;
      }
      if (!inflightPromise) {
        inflightPromise = fetchPins(false).finally(() => {
          inflightPromise = null;
        });
      }
      return inflightPromise;
    };

    const apply = (payload: MapPinsPayload) => {
      if (cancelled) return;
      setData(payload);
      setIsLoading(false);
    };

    const ensureFresh = (payload: MapPinsPayload) => {
      if (lastFreshCheckedKey !== requiredKey && isMissingIds(payload, required)) {
        lastFreshCheckedKey = requiredKey;
        return run(true)
          .then((freshPayload) => {
            // Never overwrite valid pins with an empty error-fallback payload
            if (hasPins(freshPayload)) {
              apply(freshPayload);
            }
          })
          .catch(() => {
            /* keep current data */
          });
      }
    };

    if (hasPins(clientPinsSingleton)) {
      apply(clientPinsSingleton);
      ensureFresh(clientPinsSingleton);
      return () => {
        cancelled = true;
      };
    }

    setIsLoading(true);
    setError(null);

    run(false)
      .then((payload) => {
        apply(payload);
        ensureFresh(payload);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Map data load error");
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, requiredKey]);

  return {
    pins: (data?.pins || []) as SlimMapPin[],
    stations: (data?.stations || []) as MapTransitStation[],
    isLoading,
    error,
  };
}
