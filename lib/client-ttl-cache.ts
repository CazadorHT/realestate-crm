"use client";

/**
 * Lightweight cross-tab TTL cache for non-PII CRM master data & dropdowns.
 * Uses `localStorage` so fresh tabs opened by the Chrome Extension (`?vcc_import=...`)
 * reuse recently fetched master data instead of firing redundant Server Actions & Auth checks.
 * Gracefully falls back to in-memory cache when storage is unavailable or full.
 */

const STORAGE_PREFIX = "vcc_crm_cache_v1:";

interface CacheEnvelope<T> {
  v: T;
  exp: number;
}

const memoryFallback = new Map<string, CacheEnvelope<unknown>>();
const inFlightPromises = new Map<string, Promise<unknown>>();

function fullKey(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

export function getCachedValue<T>(key: string): T | null {
  const now = Date.now();
  const k = fullKey(key);

  // 1. Check in-memory mirror first (fastest, works even if localStorage throws)
  const mem = memoryFallback.get(k);
  if (mem) {
    if (mem.exp > now) {
      return mem.v as T;
    }
    memoryFallback.delete(k);
  }

  // 2. Check cross-tab localStorage
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(k);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= now) {
      window.localStorage.removeItem(k);
      return null;
    }
    memoryFallback.set(k, parsed);
    return parsed.v;
  } catch {
    return null;
  }
}

export function setCachedValue<T>(key: string, value: T, ttlMs: number): void {
  if (ttlMs <= 0) return;
  const k = fullKey(key);
  const envelope: CacheEnvelope<T> = {
    v: value,
    exp: Date.now() + ttlMs,
  };
  memoryFallback.set(k, envelope);

  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(k, JSON.stringify(envelope));
  } catch {
    // Ignore quota exceeded / private browsing restrictions (memoryFallback still works)
  }
}

export function invalidateCachedKey(key: string): void {
  const k = fullKey(key);
  memoryFallback.delete(k);
  inFlightPromises.delete(k);

  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(k);
  } catch {
    // Ignore storage errors
  }
}

export function invalidateCachedPrefix(prefix: string): void {
  const fullPrefix = fullKey(prefix);

  for (const k of Array.from(memoryFallback.keys())) {
    if (k.startsWith(fullPrefix)) memoryFallback.delete(k);
  }
  for (const k of Array.from(inFlightPromises.keys())) {
    if (k.startsWith(fullPrefix)) inFlightPromises.delete(k);
  }

  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Fetch-through helper with cross-tab TTL caching and in-flight deduplication.
 * Optionally accepts `shouldCache` so empty/failed results are never poisoned into cache.
 */
export async function fetchWithClientCache<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options?: {
    forceRefresh?: boolean;
    shouldCache?: (value: T) => boolean;
  }
): Promise<T> {
  if (!options?.forceRefresh) {
    const hit = getCachedValue<T>(key);
    if (hit !== null) return hit;
  }

  const k = fullKey(key);
  const existingInFlight = !options?.forceRefresh
    ? (inFlightPromises.get(k) as Promise<T> | undefined)
    : undefined;
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    const value = await fetcher();
    const okToCache = options?.shouldCache ? options.shouldCache(value) : value !== null && value !== undefined;
    if (okToCache) {
      setCachedValue(key, value, ttlMs);
    }
    return value;
  })().finally(() => {
    if (inFlightPromises.get(k) === promise) {
      inFlightPromises.delete(k);
    }
  });

  inFlightPromises.set(k, promise);
  return promise;
}
