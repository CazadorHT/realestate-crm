"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { format } from "date-fns";
import { th } from "date-fns/locale";
import { FaLine, FaTiktok, FaFacebook } from "react-icons/fa";
import { RiInstagramFill } from "react-icons/ri";
import { Check, Loader2 } from "lucide-react";
import { SocialPostDialog } from "@/features/properties/components/SocialPostDialog";
import { useLanguage } from "@/components/providers/LanguageProvider";
import {
  clearSocialPostQueued,
  getQueuedSocialEntries,
  getSocialPostQueuedAt,
  hasAnyQueuedSocialPosts,
  subscribeToSocialQueueChanges,
} from "@/lib/social-post-events";
import { getSocialStatusTimestampsAction } from "@/features/properties/actions/social";

// Low-egress singleton poller:
// - Pauses when tab is hidden
// - Queries ONLY 5 tiny timestamp columns for queued property IDs (~150 bytes/row)
// - Calls router.refresh() ONLY ONCE when a queued post actually finishes
// - Uses 10s interval for FB/TikTok, 30s when only IG (5m throttle) is queued
let sharedPollTimeout: ReturnType<typeof setTimeout> | null = null;
let sharedRefreshFn: (() => void) | null = null;
let isPollingInFlight = false;

function scheduleNextPoll() {
  if (sharedPollTimeout) return;
  const entries = getQueuedSocialEntries();
  if (entries.length === 0) return;

  const onlyInstagram = entries.every((e) => e.platform === "INSTAGRAM");
  const delayMs = onlyInstagram ? 30000 : 10000;

  sharedPollTimeout = setTimeout(async () => {
    sharedPollTimeout = null;
    if (typeof document !== "undefined" && document.hidden) {
      scheduleNextPoll();
      return;
    }
    if (isPollingInFlight) {
      scheduleNextPoll();
      return;
    }

    const currentEntries = getQueuedSocialEntries();
    if (currentEntries.length === 0) return;

    isPollingInFlight = true;
    try {
      const ids = Array.from(new Set(currentEntries.map((e) => e.propertyId)));
      const res = await getSocialStatusTimestampsAction(ids);
      if (res.success && res.rows.length > 0) {
        const byId = new Map(res.rows.map((r) => [r.id, r]));
        let anyCompleted = false;
        for (const entry of currentEntries) {
          const row = byId.get(entry.propertyId);
          if (!row) continue;
          const postedAt =
            entry.platform === "FACEBOOK"
              ? row.posted_to_facebook_at
              : entry.platform === "INSTAGRAM"
                ? row.posted_to_instagram_at
                : entry.platform === "LINE"
                  ? row.posted_to_line_at
                  : row.posted_to_tiktok_at;
          if (postedAt) {
            const postedMs = new Date(postedAt).getTime();
            if (!Number.isNaN(postedMs) && postedMs >= entry.queuedAt - 5000) {
              clearSocialPostQueued(entry.propertyId, entry.platform);
              anyCompleted = true;
            }
          }
        }
        if (anyCompleted) {
          sharedRefreshFn?.();
        }
      }
    } catch {
      // Ignore transient network errors; retry on next tick
    } finally {
      isPollingInFlight = false;
      if (hasAnyQueuedSocialPosts()) {
        scheduleNextPoll();
      }
    }
  }, delayMs);
}

function ensureQueuePoller(refresh: () => void) {
  sharedRefreshFn = refresh;
  if (hasAnyQueuedSocialPosts()) {
    scheduleNextPoll();
  }
}

interface SocialStatusBadgesProps {
  propertyId?: string;
  propertyTitle?: string;
  facebookAt?: string | null;
  instagramAt?: string | null;
  lineAt?: string | null;
  tiktokAt?: string | null;
  facebookError?: string | null;
  instagramError?: string | null;
  lineError?: string | null;
  tiktokError?: string | null;
  className?: string;
}

type Platform = "FACEBOOK" | "INSTAGRAM" | "LINE" | "TIKTOK";

export function SocialStatusBadges({
  propertyId,
  propertyTitle,
  facebookAt,
  instagramAt,
  lineAt,
  tiktokAt,
  facebookError,
  instagramError,
  lineError,
  tiktokError,
  className,
}: SocialStatusBadgesProps) {
  const router = useRouter();
  const [activePlatform, setActivePlatform] = useState<Platform | null>(null);
  const [queueTick, setQueueTick] = useState(0);
  const { language } = useLanguage();
  const isEn = language === "en";

  useEffect(() => {
    const unsub = subscribeToSocialQueueChanges(() => {
      setQueueTick((t) => t + 1);
      ensureQueuePoller(() => router.refresh());
    });
    if (hasAnyQueuedSocialPosts()) {
      ensureQueuePoller(() => router.refresh());
    }
    return unsub;
  }, [router]);

  // Clear queued indicator as soon as DB timestamp updates past queuedAt
  useEffect(() => {
    if (!propertyId) return;
    const pairs: Array<[Platform, string | null | undefined]> = [
      ["FACEBOOK", facebookAt],
      ["INSTAGRAM", instagramAt],
      ["LINE", lineAt],
      ["TIKTOK", tiktokAt],
    ];
    for (const [plat, postedAt] of pairs) {
      const queuedAt = getSocialPostQueuedAt(propertyId, plat);
      if (queuedAt && postedAt) {
        const postedMs = new Date(postedAt).getTime();
        if (!Number.isNaN(postedMs) && postedMs >= queuedAt - 5000) {
          clearSocialPostQueued(propertyId, plat);
        }
      }
    }
  }, [propertyId, facebookAt, instagramAt, lineAt, tiktokAt, queueTick]);

  const isQueued = (plat: Platform, postedAt?: string | null) => {
    if (!propertyId) return false;
    const queuedAt = getSocialPostQueuedAt(propertyId, plat);
    if (!queuedAt) return false;
    if (postedAt) {
      const postedMs = new Date(postedAt).getTime();
      if (!Number.isNaN(postedMs) && postedMs >= queuedAt - 5000) return false;
    }
    return true;
  };

  const fbQueued = isQueued("FACEBOOK", facebookAt);
  const igQueued = isQueued("INSTAGRAM", instagramAt);
  const lineQueued = isQueued("LINE", lineAt);
  const ttQueued = isQueued("TIKTOK", tiktokAt);

  const handleBadgeClick = (e: React.MouseEvent, platform: Platform) => {
    if (!propertyId) return;
    e.stopPropagation();
    setActivePlatform(platform);
  };

  return (
    <>
      <div className={cn("grid grid-cols-2 gap-1.5 w-fit", className)}>
        {/* Facebook */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => handleBadgeClick(e, "FACEBOOK")}
                className={cn(
                  "relative h-8 w-8 sm:h-7 sm:w-7 p-0! min-h-0! flex items-center justify-center rounded-lg border transition-all duration-200 outline-hidden cursor-pointer hover:scale-110 hover:shadow-xs active:scale-95",
                  fbQueued
                    ? "bg-blue-50 border-blue-300 text-blue-600 animate-pulse"
                    : facebookAt
                      ? "bg-blue-50 border-blue-200 text-blue-600 hover:bg-blue-100/70"
                      : facebookError
                        ? "bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100"
                        : "bg-slate-50 border-slate-100 text-slate-300 hover:text-blue-500 hover:bg-blue-50/50 hover:border-blue-200",
                )}
                aria-label={isEn ? "Share to Facebook" : "แชร์ไปยัง Facebook"}
              >
                <FaFacebook className="h-4 w-4" />
                {fbQueued ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  </span>
                ) : facebookAt ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs ring-1 ring-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                ) : facebookError ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white shadow-xs">
                    !
                  </span>
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p className="text-[11px] font-medium">
                {fbQueued
                  ? (isEn ? "Queued for Facebook • Publishing in background..." : "อยู่ในคิว Facebook • กำลังโพสต์เบื้องหลัง...")
                  : facebookAt
                    ? (isEn
                        ? `Posted on Facebook (${format(new Date(facebookAt), "d MMM yyyy HH:mm")}) • Click to re-share`
                        : `โพสต์บน Facebook แล้ว (${format(new Date(facebookAt), "d MMM yyyy HH:mm", { locale: th })}) • คลิกเพื่อแชร์ใหม่`)
                    : facebookError
                      ? (isEn
                          ? `Facebook post failed: ${facebookError} • Click to retry`
                          : `การโพสต์ Facebook ล้มเหลว: ${facebookError} • คลิกเพื่อลองใหม่`)
                      : (isEn ? "Click to post on Facebook" : "คลิกเพื่อโพสต์บน Facebook")}
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        {/* Instagram */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => handleBadgeClick(e, "INSTAGRAM")}
                className={cn(
                  "relative h-8 w-8 sm:h-7 sm:w-7 p-0! min-h-0! flex items-center justify-center rounded-lg border transition-all duration-200 outline-hidden cursor-pointer hover:scale-110 hover:shadow-xs active:scale-95",
                  igQueued
                    ? "bg-pink-50 border-pink-300 text-pink-600 animate-pulse"
                    : instagramAt
                      ? "bg-pink-50 border-pink-200 text-pink-600 hover:bg-pink-100/70"
                      : instagramError
                        ? "bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100"
                        : "bg-slate-50 border-slate-100 text-slate-300 hover:text-pink-500 hover:bg-pink-50/50 hover:border-pink-200",
                )}
                aria-label={isEn ? "Share to Instagram" : "แชร์ไปยัง Instagram"}
              >
                <RiInstagramFill className="h-4 w-4" />
                {igQueued ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-pink-600 text-white shadow-xs">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  </span>
                ) : instagramAt ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs ring-1 ring-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                ) : instagramError ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white shadow-xs">
                    !
                  </span>
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p className="text-[11px] font-medium">
                {igQueued
                  ? (isEn ? "Queued for Instagram • Paced 1 post / 5m..." : "อยู่ในคิว Instagram • ทยอยโพสต์ทุก 5 นาที...")
                  : instagramAt
                    ? (isEn
                        ? `Posted on Instagram (${format(new Date(instagramAt), "d MMM yyyy HH:mm")}) • Click to re-share`
                        : `โพสต์บน Instagram แล้ว (${format(new Date(instagramAt), "d MMM yyyy HH:mm", { locale: th })}) • คลิกเพื่อแชร์ใหม่`)
                    : instagramError
                      ? (isEn
                          ? `Instagram post failed: ${instagramError} • Click to retry`
                          : `การโพสต์ Instagram ล้มเหลว: ${instagramError} • คลิกเพื่อลองใหม่`)
                      : (isEn ? "Click to post on Instagram" : "คลิกเพื่อโพสต์บน Instagram")}
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        {/* Line */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => handleBadgeClick(e, "LINE")}
                className={cn(
                  "relative h-8 w-8 sm:h-7 sm:w-7 p-0! min-h-0! flex items-center justify-center rounded-lg border transition-all duration-200 outline-hidden cursor-pointer hover:scale-110 hover:shadow-xs active:scale-95",
                  lineQueued
                    ? "bg-green-50 border-green-300 text-green-600 animate-pulse"
                    : lineAt
                      ? "bg-green-50 border-green-200 text-green-600 hover:bg-green-100/70"
                      : lineError
                        ? "bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100"
                        : "bg-slate-50 border-slate-100 text-slate-300 hover:text-green-500 hover:bg-green-50/50 hover:border-green-200",
                )}
                aria-label={isEn ? "Share to LINE" : "แชร์ไปยัง LINE"}
              >
                <FaLine className="h-4 w-4" />
                {lineQueued ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-green-600 text-white shadow-xs">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  </span>
                ) : lineAt ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs ring-1 ring-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                ) : lineError ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white shadow-xs">
                    !
                  </span>
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p className="text-[11px] font-medium">
                {lineAt
                  ? (isEn
                      ? `Shared on Line (${format(new Date(lineAt), "d MMM yyyy HH:mm")}) • Click to re-share`
                      : `แชร์บน Line แล้ว (${format(new Date(lineAt), "d MMM yyyy HH:mm", { locale: th })}) • คลิกเพื่อแชร์ใหม่`)
                  : lineError
                    ? (isEn
                        ? `Line share failed: ${lineError} • Click to retry`
                        : `การแชร์ Line ล้มเหลว: ${lineError} • คลิกเพื่อลองใหม่`)
                    : (isEn ? "Click to share on LINE" : "คลิกเพื่อแชร์บน LINE")}
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        {/* TikTok */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => handleBadgeClick(e, "TIKTOK")}
                className={cn(
                  "relative h-8 w-8 sm:h-7 sm:w-7 p-0! min-h-0! flex items-center justify-center rounded-lg border transition-all duration-200 outline-hidden cursor-pointer hover:scale-110 hover:shadow-xs active:scale-95",
                  ttQueued
                    ? "bg-slate-800 border-slate-600 text-white animate-pulse"
                    : tiktokAt
                      ? "bg-slate-900 border-slate-700 text-white hover:bg-black"
                      : tiktokError
                        ? "bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100"
                        : "bg-slate-50 border-slate-100 text-slate-300 hover:text-slate-800 hover:bg-slate-100 hover:border-slate-300",
                )}
                aria-label={isEn ? "Share to TikTok" : "แชร์ไปยัง TikTok"}
              >
                <FaTiktok className="h-3.5 w-3.5" />
                {ttQueued ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-slate-900 text-white shadow-xs ring-1 ring-white">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  </span>
                ) : tiktokAt ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs ring-1 ring-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                ) : tiktokError ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white shadow-xs">
                    !
                  </span>
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p className="text-[11px] font-medium">
                {ttQueued
                  ? (isEn ? "Queued for TikTok Draft • Converting & sending..." : "อยู่ในคิว TikTok Draft • กำลังแปลงรูปและส่งเข้ากล่องขาเข้า...")
                  : tiktokAt
                    ? (isEn
                        ? `Posted on TikTok (${format(new Date(tiktokAt), "d MMM yyyy HH:mm")}) • Click to re-share`
                        : `โพสต์บน TikTok แล้ว (${format(new Date(tiktokAt), "d MMM yyyy HH:mm", { locale: th })}) • คลิกเพื่อแชร์ใหม่`)
                    : tiktokError
                      ? (isEn
                          ? `TikTok post failed: ${tiktokError} • Click to retry`
                          : `การโพสต์ TikTok ล้มเหลว: ${tiktokError} • คลิกเพื่อลองใหม่`)
                      : (isEn ? "Click to post on TikTok" : "คลิกเพื่อโพสต์บน TikTok")}
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* 🚀 Interactive Social Post Dialog */}
      {propertyId && activePlatform && (
        <SocialPostDialog
          propertyId={propertyId}
          platform={activePlatform}
          propertyTitle={propertyTitle}
          postedStatus={{
            FACEBOOK: facebookAt,
            INSTAGRAM: instagramAt,
            LINE: lineAt,
            TIKTOK: tiktokAt,
          }}
          isOpen={!!activePlatform}
          onOpenChange={(open) => {
            if (!open) setActivePlatform(null);
          }}
        />
      )}
    </>
  );
}

