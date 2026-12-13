import { inngest } from "../client";
import { createAdminClient } from "../../supabase/admin";
import { logger } from "../../logger";
import { purgeCloudflareCache } from "../../cloudflare";
import { sendAdminNotification } from "../../telegram";
import { generateText } from "../../ai/gemini";

const TEMP_MEDIA_BUCKET = "property-images";
const TEMP_FOLDERS = ["social-covers", "tiktok-cache", "tiktok-temp"] as const;
const REMOVE_BATCH_SIZE = 100;

function buildStationSlug(
  code: string,
  labelEn?: string | null,
  transitType?: string | null,
): string {
  const fromCode = (code || "")
    .toLowerCase()
    .trim()
    .replace(/_/g, "-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (fromCode) return fromCode;

  const prefix = (transitType || "bts")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const namePart = (labelEn || "station")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${prefix}-${namePart}`.replace(/-+/g, "-");
}

/**
 * 1. Auto-Delete Temp Social/TikTok Media After Platform Fetch (default 15m)
 * Eliminates storage bloat from social-covers/ and tiktok-cache/ immediately after posting.
 */
export const delayedTempMediaCleanup = inngest.createFunction(
  {
    id: "delayed-temp-media-cleanup",
    name: "Auto-Delete Temp Social/TikTok Media",
    retries: 3,
    triggers: [{ event: "storage.temp_media.schedule_delete" }],
  },
  async ({ event, step }) => {
    const { bucket, paths, delayMinutes = 15, reason } = event.data;
    const validPaths: string[] = (Array.isArray(paths) ? paths : []).filter(
      (p: unknown): p is string => typeof p === "string" && p.trim().length > 0
    );
    if (validPaths.length === 0) {
      return { status: "skipped", reason: "No paths provided" };
    }

    const safeDelay = Math.max(1, Math.min(delayMinutes, 1440));
    await step.sleep("wait-for-social-platform-fetch", `${safeDelay}m`);

    const deletedCount = await step.run("delete-temp-media-files", async () => {
      const supabase = createAdminClient();
      let removed = 0;
      for (let i = 0; i < validPaths.length; i += REMOVE_BATCH_SIZE) {
        const chunk = validPaths.slice(i, i + REMOVE_BATCH_SIZE);
        const { error } = await supabase.storage.from(bucket).remove(chunk);
        if (error) {
          logger.error(`[Inngest] Failed to delete temp media in ${bucket}`, error, { chunk, reason });
          throw error;
        }
        removed += chunk.length;
      }
      return removed;
    });

    return { status: "completed", bucket, deletedCount, reason: reason || null };
  }
);

/**
 * 2. Debounced Hub Cache Purge (Next.js ISR + Data Cache Tags + Redis + Cloudflare CDN)
 * Coalesces rapid property/admin edits within 3 minutes into a single hub purge
 * to prevent repeated Supabase PostgREST origin storms and Vercel ISR Write spikes.
 */
export const debouncedCachePurge = inngest.createFunction(
  {
    id: "debounced-cache-purge",
    name: "Debounced Hub Cache Purge (ISR + Redis + Cloudflare)",
    debounce: {
      period: "10m",
      timeout: "20m",
    },
    retries: 2,
    triggers: [{ event: "cache.purge.requested" }],
  },
  async ({ event, step }) => {
    const rawPaths = Array.isArray(event.data.paths) ? event.data.paths : [];
    const uniquePaths = Array.from(
      new Set(rawPaths.filter((p): p is string => typeof p === "string" && p.trim().length > 0))
    );
    const rawTags = Array.isArray(event.data.tags) ? event.data.tags : [];
    const uniqueTags = Array.from(
      new Set(rawTags.filter((t): t is string => typeof t === "string" && t.trim().length > 0))
    );
    const rawRedisKeys = Array.isArray(event.data.redisKeys) ? event.data.redisKeys : [];
    const uniqueRedisKeys = Array.from(
      new Set(rawRedisKeys.filter((k): k is string => typeof k === "string" && k.trim().length > 0))
    );

    if (uniquePaths.length === 0 && uniqueTags.length === 0 && uniqueRedisKeys.length === 0) {
      return { status: "skipped", purged: 0 };
    }

    const ACTIVE_PROPS_KEY = "vcc_ext_active_props_v6:all";
    const shouldPrewarmExtension = uniqueRedisKeys.includes(ACTIVE_PROPS_KEY);
    const redisKeysToDeleteOnly = uniqueRedisKeys.filter((k) => k !== ACTIVE_PROPS_KEY);
    const shouldSyncR2Snapshots =
      uniquePaths.includes("/api/public/map-pins") ||
      uniquePaths.includes("/api/public/search-suggestions") ||
      uniquePaths.includes("/api/public/popular-areas");
    const shouldRefreshStationMv =
      shouldSyncR2Snapshots ||
      uniqueTags.includes("stations") ||
      uniqueTags.includes("transit-lines") ||
      uniqueTags.includes("properties");

    // Step 1 (Merged): Refresh Station MV (0 Egress) + Revalidate Next.js ISR/Tags + Redis/Extension Prewarm
    // Consolidating these into 1 step cuts Inngest step count & Vercel /api/inngest invocations by ~60%.
    await step.run("refresh-mv-and-revalidate-caches", async () => {
      let stationMvRefreshed = false;
      if (shouldRefreshStationMv) {
        try {
          const supabase = createAdminClient();
          const { error: mvErr } = await (supabase as any).rpc("refresh_station_property_stats");
          if (mvErr) {
            console.warn("[Inngest] refresh_station_property_stats skipped/failed:", mvErr.message);
          } else {
            stationMvRefreshed = true;
          }
        } catch (err) {
          console.warn("[Inngest] refresh_station_property_stats error:", err);
        }
      }

      const tagsToRevalidate = Array.from(
        new Set([
          ...uniqueTags,
          ...(shouldRefreshStationMv ? ["stations", "transit-lines", "station-slugs"] : []),
        ])
      );

      if (uniquePaths.length > 0 || tagsToRevalidate.length > 0) {
        const { revalidatePath, revalidateTag } = await import("next/cache");
        const { invalidateMapPinsMemoryCache } = await import("@/lib/services/map-pins-memory");
        invalidateMapPinsMemoryCache();

        const uniqueRoutePaths = Array.from(new Set(uniquePaths.map((p) => p.split("?")[0])));
        for (const p of uniqueRoutePaths) {
          try {
            revalidatePath(p);
          } catch {
            // Silent catch outside request context
          }
        }
        for (const tag of tagsToRevalidate) {
          try {
            revalidateTag(tag, "max");
          } catch {
            // Silent catch
          }
        }
      }

      if (redisKeysToDeleteOnly.length > 0) {
        try {
          const { redis } = await import("@/lib/redis");
          if (redis) {
            await redis.del(...redisKeysToDeleteOnly);
          }
        } catch (err) {
          console.warn("[Inngest] Redis key invalidation error:", err);
        }
      }

      let extensionPrewarmed = false;
      if (shouldPrewarmExtension) {
        try {
          const { NextRequest } = await import("next/server");
          const { GET: getActiveProperties } = await import(
            "@/app/api/extension/active-properties/route"
          );
          const token = process.env.VCC_EXTENSION_API_TOKEN?.trim();
          const req = new NextRequest(
            "https://vccasset.com/api/extension/active-properties?limit=1000&refresh=1",
            {
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            }
          );
          const res = await getActiveProperties(req);
          if (res.ok) {
            extensionPrewarmed = true;
          } else {
            throw new Error(`active-properties returned ${res.status}`);
          }
        } catch (err) {
          // Fallback: delete stale key if pre-warm fails so next request refreshes cleanly
          try {
            const { redis } = await import("@/lib/redis");
            if (redis) await redis.del(ACTIVE_PROPS_KEY);
          } catch {}
          console.warn("[Inngest] Extension prewarm fallback deleted key:", err);
        }
      }

      return {
        stationMvRefreshed,
        routes: uniquePaths.length,
        tags: tagsToRevalidate.length,
        redisDeleted: redisKeysToDeleteOnly.length,
        extensionPrewarmed,
      };
    });

    // Step 2 (Merged): Sync Static R2 Public Snapshots + Single Combined Cloudflare Edge Purge
    if (shouldSyncR2Snapshots || uniquePaths.length > 0) {
      await step.run("sync-r2-and-purge-cloudflare", async () => {
        const results: Record<string, unknown> = {};
        const cfUrlsToPurge = [...uniquePaths];

        if (shouldSyncR2Snapshots) {
          const { isR2WorkerConfigured, uploadToR2 } = await import("@/lib/r2-worker");
          if (isR2WorkerConfigured()) {
            await Promise.allSettled([
              (async () => {
                const { getPublicMapPins, invalidateMapPinsMemoryCache } = await import("@/lib/services/map-pins");
                invalidateMapPinsMemoryCache();
                const payload = await getPublicMapPins();
                if (payload.pins && payload.pins.length > 0) {
                  const res = await uploadToR2(
                    "cache/map-pins.json",
                    JSON.stringify(payload),
                    "application/json; charset=utf-8",
                    "public, max-age=60, s-maxage=31536000, stale-while-revalidate=86400"
                  );
                  results.mapPins = { ok: res.ok, count: payload.pins.length };
                }
              })(),
              (async () => {
                const { getDynamicSearchSuggestionsAction } = await import(
                  "@/features/public/popular-areas"
                );
                const suggestions = await getDynamicSearchSuggestionsAction();
                if (Array.isArray(suggestions) && suggestions.length > 0) {
                  const res = await uploadToR2(
                    "cache/search-suggestions.json",
                    JSON.stringify(suggestions),
                    "application/json; charset=utf-8",
                    "public, max-age=3600, s-maxage=31536000, stale-while-revalidate=86400"
                  );
                  results.searchSuggestions = { ok: res.ok, count: suggestions.length };
                }
              })(),
              (async () => {
                const { getPopularAreasAction } = await import("@/features/public/popular-areas");
                const popularAreas = await getPopularAreasAction();
                if (Array.isArray(popularAreas) && popularAreas.length > 0) {
                  const res = await uploadToR2(
                    "cache/popular-areas.json",
                    JSON.stringify(popularAreas),
                    "application/json; charset=utf-8",
                    "public, max-age=300, s-maxage=31536000, stale-while-revalidate=86400"
                  );
                  results.popularAreas = { ok: res.ok, count: popularAreas.length };
                }
              })(),
            ]);

            const cdnOrigin = (process.env.NEXT_PUBLIC_CDN_URL?.trim() || "https://cdn.vccasset.com").replace(/\/+$/, "");
            cfUrlsToPurge.push(
              `${cdnOrigin}/cache/map-pins.json`,
              `${cdnOrigin}/cache/search-suggestions.json`,
              `${cdnOrigin}/cache/popular-areas.json`
            );
          }
        }

        if (cfUrlsToPurge.length > 0) {
          await purgeCloudflareCache(Array.from(new Set(cfUrlsToPurge)));
          results.cloudflarePurged = cfUrlsToPurge.length;
        }

        return results;
      });
    }

    return {
      status: "completed",
      purged: uniquePaths.length,
      tags: uniqueTags.length,
      redisKeys: uniqueRedisKeys.length,
      reason: event.data.reason || null,
    };
  }
);

/**
 * 2b. Twice-Daily Portal XML Feeds Sync to R2 (06:00 & 18:00 ICT / 23:00 & 11:00 UTC)
 * Decouples heavy full-catalog XML generation (Meta Catalog & LivingInsider) from
 * per-edit debounced cache purges so routine property edits never trigger repeated
 * full-table PostgREST egress spikes.
 */
export const syncPortalXmlFeeds = inngest.createFunction(
  {
    id: "sync-portal-xml-feeds-cron",
    name: "Sync Portal XML Feeds to R2 (06:00 & 18:00 ICT)",
    retries: 2,
    triggers: [
      { cron: "0 23,11 * * *" },
      { event: "feeds.xml.sync_requested" },
    ],
  },
  async ({ step }) => {
    const syncResults = await step.run("generate-and-upload-xml-feeds", async () => {
      const { isR2WorkerConfigured, uploadToR2 } = await import("@/lib/r2-worker");
      if (!isR2WorkerConfigured()) return { skipped: true };

      const results: Record<string, unknown> = {};

      await Promise.allSettled([
        (async () => {
          const { generateMetaCatalogFeed } = await import("@/lib/services/meta-catalog");
          const xml = await generateMetaCatalogFeed(true);
          if (xml && xml.length > 200 && (xml.includes("<listing") || xml.includes("<item"))) {
            const res = await uploadToR2(
              "cache/feed-meta.xml",
              xml,
              "application/xml; charset=utf-8",
              "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400"
            );
            results.feedMeta = { ok: res.ok, bytes: xml.length };
          } else {
            results.feedMeta = { ok: false, reason: "empty_or_invalid_xml" };
          }
        })(),
        (async () => {
          const { generateLivingInsiderXML } = await import("@/lib/services/syndication");
          const xml = await generateLivingInsiderXML();
          if (
            xml &&
            xml.length > 200 &&
            (xml.includes("<listing") || xml.includes("<item") || xml.includes("<property"))
          ) {
            const res = await uploadToR2(
              "cache/feed-livinginsider.xml",
              xml,
              "application/xml; charset=utf-8",
              "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400"
            );
            results.feedLivingInsider = { ok: res.ok, bytes: xml.length };
          } else {
            results.feedLivingInsider = { ok: false, reason: "empty_or_invalid_xml" };
          }
        })(),
      ]);

      return results;
    });

    await step.run("purge-xml-feeds-cloudflare", async () => {
      const cdnOrigin = (process.env.NEXT_PUBLIC_CDN_URL?.trim() || "https://cdn.vccasset.com").replace(/\/+$/, "");
      await purgeCloudflareCache([
        `${cdnOrigin}/cache/feed-meta.xml`,
        `${cdnOrigin}/cache/feed-livinginsider.xml`,
      ]);
      return { purged: 2 };
    });

    return { status: "completed", syncResults };
  }
);

/**
 * 3. Background Bulk AI Station SEO Generator
 * Processes stations one-by-one via step.run() so admins can close the browser tab
 * without Vercel 60s timeouts or Gemini rate-limit failures.
 */
export const bulkStationSeoGenerator = inngest.createFunction(
  {
    id: "bulk-station-seo-generator",
    name: "Bulk Transit Station AI SEO Generator",
    concurrency: { limit: 1 },
    retries: 2,
    triggers: [{ event: "seo.stations.bulk_generate" }],
  },
  async ({ event, step }) => {
    const stationCodes: string[] = Array.from(
      new Set(
        (Array.isArray(event.data.stationCodes) ? event.data.stationCodes : []).filter(
          (c: unknown): c is string => typeof c === "string" && c.trim().length > 0
        )
      )
    );

    if (stationCodes.length === 0) {
      return { status: "skipped", succeeded: 0, failed: 0 };
    }

    const modelName = await step.run("load-ai-model-config", async () => {
      try {
        const supabase = createAdminClient();
        const { data } = await supabase
          .from("system_settings_v3")
          .select("value")
          .eq("key", "ai_model_config")
          .maybeSingle();
        const val = data?.value as Record<string, string> | null;
        return val?.description_model || "gemini-1.5-flash";
      } catch {
        return "gemini-1.5-flash";
      }
    });

    let succeeded = 0;
    let failed = 0;

    for (const code of stationCodes) {
      const outcome = await step.run(`generate-seo-${code}`, async () => {
        try {
          const supabase = createAdminClient();
          const { data: station, error } = await supabase
            .from("ref_master_data")
            .select("code, label, metadata")
            .eq("type", "TRANSIT_STATION")
            .eq("code", code)
            .single();

          if (error || !station) {
            return { ok: false, reason: error?.message || "Station not found" };
          }

          const labelObj = (station.label as Record<string, string> | null) || {};
          const meta = (station.metadata as Record<string, any> | null) || {};
          const labelTh = labelObj.th || labelObj.en || station.code;
          const labelEn = labelObj.en || labelTh;
          const transitType = meta.transit_type || "BTS";

          const slug =
            typeof meta.slug === "string" && meta.slug.trim()
              ? meta.slug.trim().toLowerCase()
              : buildStationSlug(station.code, labelEn, transitType);

          const existingDesc = (meta.description as Record<string, string> | null) || {};
          const hasTitle = Boolean(meta.seo_title?.trim());
          const hasMetaDesc = Boolean(meta.seo_description?.trim());
          const hasContent = Boolean(existingDesc.th?.trim() || existingDesc.en?.trim());

          let nextMeta: Record<string, any> = { ...meta, slug };

          if (!hasTitle || !hasMetaDesc || !hasContent) {
            const prompt = `You are an expert real estate data analyst and copywriter specializing in Thailand transit-oriented development.
Generate SEO meta tags and descriptive local content for transit station "${labelTh}" (English: "${labelEn}", line: "${transitType}").
Return ONLY valid JSON (no markdown fences):
{
  "seoTitle": "Thai SEO title under 60 chars",
  "seoDescription": "Thai SEO meta description under 160 chars",
  "descriptionTh": "HTML description in Thai (<p>, <ul>, <li>, <strong>)",
  "descriptionEn": "HTML description in English",
  "descriptionCn": "HTML description in Chinese",
  "descriptionRu": "HTML description in Russian"
}`;
            const response = await generateText(prompt, modelName);
            const cleanJson = response.text.replace(/```json/g, "").replace(/```/g, "").trim();
            const d = JSON.parse(cleanJson);

            nextMeta = {
              ...nextMeta,
              seo_title: hasTitle ? meta.seo_title : (d.seoTitle || "").trim(),
              seo_description: hasMetaDesc ? meta.seo_description : (d.seoDescription || "").trim(),
              description: {
                th: existingDesc.th?.trim() || d.descriptionTh?.trim() || undefined,
                en: existingDesc.en?.trim() || d.descriptionEn?.trim() || undefined,
                cn: existingDesc.cn?.trim() || d.descriptionCn?.trim() || undefined,
                ru: existingDesc.ru?.trim() || d.descriptionRu?.trim() || undefined,
              },
            };
          }

          const { error: updErr } = await supabase
            .from("ref_master_data")
            .update({ metadata: nextMeta })
            .eq("type", "TRANSIT_STATION")
            .eq("code", station.code);

          if (updErr) return { ok: false, reason: updErr.message };
          return { ok: true };
        } catch (err: any) {
          logger.error(`[Inngest] bulkStationSeoGenerator failed for ${code}`, err);
          return { ok: false, reason: err?.message || "Unknown error" };
        }
      });

      if (outcome.ok) succeeded += 1;
      else failed += 1;
    }

    if (succeeded > 0) {
      await step.run("purge-near-station-cdn", async () => {
        await purgeCloudflareCache([
          "/near-station",
          "/en/near-station",
          "/zh/near-station",
          "/ru/near-station",
        ]);
      });

      await step.run("notify-admin-completion", async () => {
        await sendAdminNotification(
          `✨ <b>Bulk AI Station SEO เสร็จสิ้น</b>\nสำเร็จ: ${succeeded}/${stationCodes.length} สถานี${failed > 0 ? `\nพลาด: ${failed} สถานี` : ""}`
        );
      });
    }

    return { status: "completed", total: stationCodes.length, succeeded, failed };
  }
);

/**
 * 4a. Lead Follow-up SLA Watchdog
 * Waits 1 hour after `lead.created`; if lead is still uncontacted (`NEW`),
 * alerts the admin/agent Telegram channel so no hot lead goes cold.
 */
export const leadFollowupWatchdog = inngest.createFunction(
  {
    id: "lead-followup-sla-watchdog",
    name: "Lead Follow-up SLA Watchdog (1h)",
    retries: 2,
    triggers: [{ event: "lead.created" }],
  },
  async ({ event, step }) => {
    const { leadId } = event.data;
    if (!leadId) return { status: "skipped" };

    await step.sleep("wait-1h-sla-window", "1h");

    const result = await step.run("check-lead-response-status", async () => {
      const supabase = createAdminClient();
      const { data: lead, error } = await supabase
        .from("crm_leads_v3")
        .select("id, status, source, contact:identities_v3!crm_leads_v3_identity_id_fkey(display_name, phone)")
        .eq("id", leadId)
        .maybeSingle();

      if (error || !lead) return { alerted: false, reason: "lead_not_found" };

      const status = String(lead.status || "").toUpperCase();
      if (status !== "NEW") {
        return { alerted: false, reason: `already_${status}` };
      }

      const contact = Array.isArray(lead.contact) ? lead.contact[0] : lead.contact;
      const name = contact?.display_name || "ลูกค้าใหม่";
      const phone = contact?.phone ? `\n📞 ${contact.phone}` : "";

      await sendAdminNotification(
        `⏰ <b>แจ้งเตือน Lead ยังไม่ได้รับการติดต่อเกิน 1 ชม.</b>\n👤 ${name}${phone}\n📌 แหล่งที่มา: ${lead.source || "Website"}\n🔗 ID: <code>${lead.id}</code>`
      );

      return { alerted: true };
    });

    return { status: "completed", leadId, ...result };
  }
);

/**
 * 4b. Property Viewing Reminder (2 hours before scheduled viewing)
 */
export const viewingReminderWorkflow = inngest.createFunction(
  {
    id: "property-viewing-reminder",
    name: "Property Viewing Reminder (2h before)",
    retries: 2,
    triggers: [{ event: "viewing.scheduled" }],
  },
  async ({ event, step }) => {
    const { propertyTitle, scheduledAt, agentName, customerName, leadId } = event.data;
    const viewingTime = new Date(scheduledAt);
    if (Number.isNaN(viewingTime.getTime())) {
      return { status: "skipped", reason: "invalid_scheduledAt" };
    }

    const remindAt = new Date(viewingTime.getTime() - 2 * 60 * 60 * 1000);
    if (remindAt.getTime() > Date.now()) {
      await step.sleepUntil("wait-until-2h-before-viewing", remindAt);
    }

    await step.run("send-viewing-reminder-telegram", async () => {
      const timeStr = viewingTime.toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });
      await sendAdminNotification(
        `🏠 <b>แจ้งเตือนนัดดูทรัพย์ (อีก 2 ชม.)</b>\n🏢 ${propertyTitle}\n🕒 เวลา: ${timeStr}${customerName ? `\n👤 ลูกค้า: ${customerName}` : ""}${agentName ? `\n🧑‍💼 เอเจนต์: ${agentName}` : ""}${leadId ? `\n🔗 Lead: <code>${leadId}</code>` : ""}`
      );
    });

    return { status: "completed", remindedAt: remindAt.toISOString() };
  }
);

/**
 * 5. Daily Storage Hygiene Cron (03:00 AM ICT / 20:00 UTC)
 * Multi-step Inngest cron (no 60s Vercel timeout) that sweeps:
 * - social-covers/, tiktok-cache/, tiktok-temp/ files older than 7 days
 * - abandoned property_image_uploads (status = 'TEMP' older than 24h)
 */
export const dailyStorageHygieneCron = inngest.createFunction(
  {
    id: "daily-storage-hygiene-cron",
    name: "Daily Storage & Temp Upload Hygiene",
    retries: 2,
    triggers: [{ cron: "0 20 * * *" }],
  },
  async ({ step }) => {
    const folderCleanup = await step.run("sweep-temp-social-folders", async () => {
      const supabase = createAdminClient();
      const cutoff7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const toDelete: string[] = [];

      for (const root of TEMP_FOLDERS) {
        const { data: entries } = await supabase.storage
          .from(TEMP_MEDIA_BUCKET)
          .list(root, { limit: 1000, offset: 0 });

        for (const entry of entries || []) {
          if (entry.id) {
            const ts = new Date(entry.updated_at || entry.created_at || 0).getTime();
            if (ts > 0 && ts < cutoff7d) toDelete.push(`${root}/${entry.name}`);
            continue;
          }
          const subPath = `${root}/${entry.name}`;
          const { data: subFiles } = await supabase.storage
            .from(TEMP_MEDIA_BUCKET)
            .list(subPath, { limit: 1000, offset: 0 });
          for (const file of subFiles || []) {
            if (!file.id) continue;
            const ts = new Date(file.updated_at || file.created_at || 0).getTime();
            if (ts > 0 && ts < cutoff7d) toDelete.push(`${subPath}/${file.name}`);
          }
        }
      }

      let removed = 0;
      for (let i = 0; i < toDelete.length; i += REMOVE_BATCH_SIZE) {
        const chunk = toDelete.slice(i, i + REMOVE_BATCH_SIZE);
        const { error } = await supabase.storage.from(TEMP_MEDIA_BUCKET).remove(chunk);
        if (!error) removed += chunk.length;
      }
      return { removed };
    });

    const abandonedUploads = await step.run("sweep-abandoned-temp-uploads", async () => {
      const supabase = createAdminClient();
      const cutoff24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const { data: staleRows, error } = await supabase
        .from("property_image_uploads")
        .select("id, storage_path")
        .eq("status", "TEMP")
        .lt("created_at", cutoff24hIso)
        .limit(500);

      if (error || !staleRows || staleRows.length === 0) {
        return { rowsCleaned: 0, filesRemoved: 0 };
      }

      const paths = staleRows
        .map((r) => r.storage_path)
        .filter((p): p is string => typeof p === "string" && p.length > 0)
        .flatMap((p) =>
          p.endsWith(".webp") && !p.endsWith("-thumb.webp")
            ? [p, p.replace(/\.webp$/i, "-thumb.webp")]
            : [p]
        );

      const { deletePropertyImagesFromR2 } = await import("@/lib/r2-worker");
      let filesRemoved = 0;
      for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
        const chunk = paths.slice(i, i + REMOVE_BATCH_SIZE);
        await deletePropertyImagesFromR2(chunk, TEMP_MEDIA_BUCKET);
        const { error: rmErr } = await supabase.storage.from(TEMP_MEDIA_BUCKET).remove(chunk);
        if (!rmErr) filesRemoved += chunk.length;
      }

      const staleIds = staleRows.map((r) => r.id);
      await supabase
        .from("property_image_uploads")
        .update({ status: "DELETED" })
        .in("id", staleIds);

      return { rowsCleaned: staleIds.length, filesRemoved };
    });

    return {
      status: "completed",
      folderCleanup,
      abandonedUploads,
    };
  }
);

/**
 * 6. Price Drop Match Alert (`property.price_dropped`)
 * Finds active leads whose requirements/budget/area match a property that just dropped in price,
 * then sends a direct Telegram + in-app alert so agents can re-engage warm leads immediately.
 */
export const priceDropMatchAlert = inngest.createFunction(
  {
    id: "property-price-drop-match-alert",
    name: "Price Drop Lead Match Alert",
    retries: 2,
    triggers: [{ event: "property.price_dropped" }],
  },
  async ({ event, step }) => {
    const { propertyId, title, priceType, oldPrice, newPrice, popularArea, tenantId } = event.data;
    if (!propertyId || newPrice >= oldPrice || newPrice <= 0) {
      return { status: "skipped", reason: "not_a_price_drop" };
    }

    const matchedLeads = await step.run("find-matching-leads-for-price-drop", async () => {
      const supabase = createAdminClient();
      let query = supabase
        .from("crm_leads_v3")
        .select("id, status, budget_min, budget_max, preferred_locations, identity:identities_v3!crm_leads_v3_identity_id_fkey(display_name, phone)")
        .not("status", "in", "(CLOSED_WIN,CLOSED_LOSS,LOST,CONVERTED)")
        .order("created_at", { ascending: false })
        .limit(100);

      if (tenantId) {
        query = query.eq("tenant_id", tenantId);
      }

      const { data: leads, error } = await query;
      if (error || !leads) return [];

      const areaLower = (popularArea || "").trim().toLowerCase();
      const matches: Array<{ id: string; name: string; phone?: string | null }> = [];

      for (const lead of leads) {
        const reqBudgetMax = Number(lead.budget_max || 0);
        const locs = Array.isArray(lead.preferred_locations) ? lead.preferred_locations : [];
        const areaMatch =
          areaLower.length > 0 &&
          locs.some((loc) => {
            const l = String(loc || "").toLowerCase();
            return l.length > 0 && (l.includes(areaLower) || areaLower.includes(l));
          });
        const budgetNowFits = reqBudgetMax > 0 && newPrice <= reqBudgetMax * 1.15;

        if ((areaMatch && (reqBudgetMax === 0 || budgetNowFits)) || (areaLower.length === 0 && budgetNowFits)) {
          const identity = Array.isArray(lead.identity) ? lead.identity[0] : lead.identity;
          matches.push({
            id: lead.id,
            name: identity?.display_name || "ลูกค้า",
            phone: identity?.phone || null,
          });
        }
        if (matches.length >= 10) break;
      }

      return matches;
    });

    if (matchedLeads.length === 0) {
      return { status: "completed", matches: 0 };
    }

    await step.run("notify-price-drop-matches", async () => {
      const dropPct = Math.round(((oldPrice - newPrice) / oldPrice) * 100);
      const label = priceType === "RENT" ? "ค่าเช่า" : "ราคาขาย";
      const leadLines = matchedLeads
        .slice(0, 5)
        .map((l, i) => `${i + 1}. ${l.name}${l.phone ? ` (${l.phone})` : ""}`)
        .join("\n");

      await sendAdminNotification(
        `🔥 <b>ปรับลด${label} (-${dropPct}%) พบลูกค้าตรงสเปก ${matchedLeads.length} ราย!</b>\n🏠 ${title}\n💰 ฿${oldPrice.toLocaleString()} → <b>฿${newPrice.toLocaleString()}</b>${popularArea ? `\n📍 ${popularArea}` : ""}\n\n<b>ทักกลับลูกค้าได้เลย:</b>\n${leadLines}`
      );
    });

    return { status: "completed", propertyId, matches: matchedLeads.length };
  }
);

/**
 * 7. Weekly Executive Digest (Every Monday 09:00 AM ICT / 02:00 UTC)
 * Sends a single crisp Telegram summary of weekly KPIs:
 * new properties, new leads, deals stuck >7 days, and top 5 viewed listings.
 */
export const weeklyExecutiveDigestCron = inngest.createFunction(
  {
    id: "weekly-executive-digest-cron",
    name: "Weekly Executive Digest (Mon 09:00 ICT)",
    retries: 2,
    triggers: [{ cron: "0 2 * * 1" }],
  },
  async ({ step }) => {
    const metrics = await step.run("aggregate-weekly-kpis", async () => {
      const supabase = createAdminClient();
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const [newPropsRes, newLeadsRes, stuckDealsRes, topViewedRes] = await Promise.all([
        supabase
          .from("properties_core")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .gte("created_at", sevenDaysAgo),
        supabase
          .from("crm_leads_v3")
          .select("id", { count: "exact", head: true })
          .gte("created_at", sevenDaysAgo),
        supabase
          .from("crm_deals_v3")
          .select("id", { count: "exact", head: true })
          .lt("updated_at", sevenDaysAgo)
          .neq("status", "CLOSED_WIN")
          .neq("status", "CLOSED_LOSS"),
        supabase
          .from("properties_core")
          .select("id, view_count, details:properties_details(title)")
          .eq("status", 1)
          .is("deleted_at", null)
          .order("view_count", { ascending: false, nullsFirst: false })
          .limit(5),
      ]);

      const topViewed = (topViewedRes.data || []).map((row: any) => {
        const d = Array.isArray(row.details) ? row.details[0] : row.details;
        const t = d?.title;
        const title = typeof t === "string" ? t : (t?.th || t?.en || `Property #${String(row.id).slice(0, 8)}`);
        return { title, views: Number(row.view_count || 0) };
      });

      return {
        newProperties: newPropsRes.count || 0,
        newLeads: newLeadsRes.count || 0,
        stuckDeals: stuckDealsRes.count || 0,
        topViewed,
      };
    });

    await step.run("send-weekly-digest-telegram", async () => {
      const topLines =
        metrics.topViewed.length > 0
          ? metrics.topViewed
              .map((p, i) => `${i + 1}. ${p.title} (${p.views.toLocaleString()} views)`)
              .join("\n")
          : "-";

      await sendAdminNotification(
        `📊 <b>Weekly Executive Digest (สรุป 7 วันล่าสุด)</b>\n\n` +
          `🏠 ทรัพย์ลงใหม่: <b>${metrics.newProperties}</b> รายการ\n` +
          `👤 ลีดใหม่เข้าเว็บ: <b>${metrics.newLeads}</b> ราย\n` +
          `⚠️ ดีลค้างเกิน 7 วัน: <b>${metrics.stuckDeals}</b> ดีล\n\n` +
          `🏆 <b>Top 5 ทรัพย์ยอดวิวสูงสุด:</b>\n${topLines}`
      );
    });

    return { status: "completed", metrics };
  }
);
