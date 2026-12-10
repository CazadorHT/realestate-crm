"use client";

import { useEffect, useRef } from "react";

const BOT_REGEX =
  /bot|spider|crawl|slurp|lighthouse|google|bing|yandex|duckduckbot|baiduspider|skypeuripreview|facebookexternalhit|twitterbot|linkedinbot|embedly|quora|pinterest|slackbot|redditbot|applebot|whatsapp|telegrambot/i;

interface BlogViewCounterProps {
  id: string;
}

/**
 * Silent Client Component that triggers an atomic increment
 * of the blog post's view count via lightweight beacon API
 * (avoids Server Action POSTs that wake up the full `/blog/[slug]` page bundle).
 */
export function BlogViewCounter({ id }: BlogViewCounterProps) {
  const hasIncremented = useRef(false);

  useEffect(() => {
    if (hasIncremented.current || !id) return;
    hasIncremented.current = true;

    if (typeof navigator !== "undefined" && BOT_REGEX.test(navigator.userAgent)) {
      return;
    }

    const sessionKey = `viewed_blog_${id}`;
    if (typeof sessionStorage !== "undefined") {
      if (sessionStorage.getItem(sessionKey)) return;
      sessionStorage.setItem(sessionKey, "1");
    }

    const payload = JSON.stringify({ type: "blog", id });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/public/track-view", new Blob([payload], { type: "application/json" }));
    } else {
      fetch("/api/public/track-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  }, [id]);

  return null;
}
