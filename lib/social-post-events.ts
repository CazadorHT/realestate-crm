"use client";

import { SocialPostTask } from "@/components/properties/SocialPostMonitor";

const SOCIAL_POST_EVENT = "social-post-event";

export type SocialPostEventData =
  | { type: "STARTED"; task: SocialPostTask }
  | {
      type: "FINISHED";
      id: string;
      status: SocialPostTask["status"];
      message?: string;
    };

export function dispatchSocialPostEvent(data: SocialPostEventData) {
  if (typeof window === "undefined") return;
  const event = new CustomEvent(SOCIAL_POST_EVENT, { detail: data });
  window.dispatchEvent(event);
}

export function subscribeToSocialPostEvents(
  callback: (data: SocialPostEventData) => void,
) {
  if (typeof window === "undefined") return () => {};

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<SocialPostEventData>;
    callback(customEvent.detail);
  };

  window.addEventListener(SOCIAL_POST_EVENT, handler);
  return () => window.removeEventListener(SOCIAL_POST_EVENT, handler);
}

// ---------------------------------------------------------------------------
// Queued Social Post Tracker (sessionStorage + window event)
// Tracks properties currently waiting on Inngest background workers so
// SocialStatusBadges can show a live spinner and auto-refresh until done.
// ---------------------------------------------------------------------------
const SOCIAL_QUEUE_STORAGE_KEY = "vcc_social_post_queue_v1";
const SOCIAL_QUEUE_CHANGE_EVENT = "social-queue-change";
const QUEUE_TTL_MS = 15 * 60 * 1000; // 15 minutes (covers IG 5m throttle)

export type SocialQueuePlatform = "FACEBOOK" | "INSTAGRAM" | "LINE" | "TIKTOK";

function readQueueMap(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(SOCIAL_QUEUE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < QUEUE_TTL_MS) {
        cleaned[k] = ts;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeQueueMap(map: Record<string, number>) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SOCIAL_QUEUE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(SOCIAL_QUEUE_CHANGE_EVENT));
}

export function markSocialPostQueued(
  propertyId: string,
  platform: SocialQueuePlatform,
) {
  if (typeof window === "undefined" || !propertyId) return;
  const map = readQueueMap();
  map[`${propertyId}:${platform}`] = Date.now();
  writeQueueMap(map);
}

export function clearSocialPostQueued(
  propertyId: string,
  platform: SocialQueuePlatform,
) {
  if (typeof window === "undefined" || !propertyId) return;
  const map = readQueueMap();
  const key = `${propertyId}:${platform}`;
  if (key in map) {
    delete map[key];
    writeQueueMap(map);
  }
}

export function getSocialPostQueuedAt(
  propertyId: string,
  platform: SocialQueuePlatform,
): number | null {
  const map = readQueueMap();
  return map[`${propertyId}:${platform}`] ?? null;
}

export function hasAnyQueuedSocialPosts(): boolean {
  return Object.keys(readQueueMap()).length > 0;
}

export function getQueuedSocialEntries(): Array<{
  propertyId: string;
  platform: SocialQueuePlatform;
  queuedAt: number;
}> {
  const map = readQueueMap();
  const entries: Array<{
    propertyId: string;
    platform: SocialQueuePlatform;
    queuedAt: number;
  }> = [];
  for (const [key, queuedAt] of Object.entries(map)) {
    const idx = key.lastIndexOf(":");
    if (idx <= 0) continue;
    const propertyId = key.slice(0, idx);
    const platform = key.slice(idx + 1) as SocialQueuePlatform;
    entries.push({ propertyId, platform, queuedAt });
  }
  return entries;
}

export function subscribeToSocialQueueChanges(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener(SOCIAL_QUEUE_CHANGE_EVENT, handler);
  return () => window.removeEventListener(SOCIAL_QUEUE_CHANGE_EVENT, handler);
}
