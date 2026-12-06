export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { metaConfig } from "@/lib/meta-config";
import { createAdminClient } from "@/lib/supabase/admin";
import { encrypt, decrypt, generateBlindIndex } from "@/lib/crypto";
import {
  getMetaUserProfile,
  fetchFacebookLeadDetails,
  sendPrivateReply,
  replyToMetaComment,
  sendMetaCarousel,
  sendMetaMessage,
  sendMetaQuickReplies,
  fetchInstagramPostCover,
  MetaGenericCard,
} from "@/lib/meta";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { saveOmniMessage } from "@/lib/line"; // reuse same util since it's generic enough
import { redis } from "@/lib/redis";
import { getSiteSettings } from "@/features/site-settings/actions";
import { SocialKeyword, SocialButton } from "@/features/site-settings/schema";
import { z } from "zod";
import { MetaPlatform, MetaWebhookBody } from "@/types/meta";
import { getLocaleValue } from "@/lib/utils/locale-utils";
import { getProvinceName, normalizeProvinceInput, translateLocation } from "@/lib/utils/provinces";
import { sendAdminNotification, sendAdminPhoto } from "@/lib/telegram";

// ==========================================
// RESILIENCE & CACHE HELPERS
// ==========================================

export function getPublicSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || "";
  if (raw && !raw.includes("localhost")) {
    return raw.replace(/\/+$/, "");
  }
  return "https://vccasset.com";
}

// In-Memory Feature Flag Cache (TTL 60 seconds)
let cachedAdReferralBotEnabled: boolean | null = null;
let cachedAdReferralBotExpiry = 0;

async function isAdReferralBotEnabled(): Promise<boolean> {
  const now = Date.now();
  if (cachedAdReferralBotEnabled !== null && now < cachedAdReferralBotExpiry) {
    return cachedAdReferralBotEnabled;
  }
  try {
    const settings = await getSiteSettings();
    // Default to true unless explicitly disabled in settings or env
    const envVal = process.env.ENABLE_AD_REFERRAL_BOT;
    const enabled = envVal !== undefined ? envVal !== "false" : (settings as any).ad_referral_bot_enabled !== false;
    cachedAdReferralBotEnabled = enabled;
    cachedAdReferralBotExpiry = now + 60000; // 60s cache
    return enabled;
  } catch (err) {
    console.warn("[Meta Webhook] Failed to fetch feature flag, falling back to true:", err);
    return true;
  }
}

// In-Memory Rate Limiter Fallback (Used when Redis is down or unavailable)
const inMemoryRateLimits = new Map<string, { count: number; resetAt: number }>();

function checkInMemoryRateLimit(key: string, limit = 10, windowMs = 60000): boolean {
  const now = Date.now();
  const entry = inMemoryRateLimits.get(key);
  if (!entry || now > entry.resetAt) {
    inMemoryRateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

// Clean up stale in-memory entries every 5 minutes
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, val] of inMemoryRateLimits.entries()) {
      if (now > val.resetAt) inMemoryRateLimits.delete(key);
    }
  }, 300000);
}

// Safe Redis Wrappers (Fail-Open Strategy)
async function safeRedisGet(key: string): Promise<string | null> {
  if (!redis) return null;
  try {
    return (await redis.get(key)) as string | null;
  } catch (err) {
    console.warn(`[Redis Fail-Open] GET error for key ${key}:`, err);
    return null;
  }
}

async function safeRedisSet(key: string, value: string, exSeconds?: number): Promise<boolean> {
  if (!redis) return false;
  try {
    if (exSeconds) {
      await redis.set(key, value, { ex: exSeconds });
    } else {
      await redis.set(key, value);
    }
    return true;
  } catch (err) {
    console.warn(`[Redis Fail-Open] SET error for key ${key}:`, err);
    return false;
  }
}

async function safeRedisIncr(key: string, exSeconds = 60): Promise<number | null> {
  if (!redis) return null;
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, exSeconds);
    }
    return count;
  } catch (err) {
    console.warn(`[Redis Fail-Open] INCR error for key ${key}:`, err);
    return null;
  }
}

// Debounced Telegram Alerts for Admin Notice (Throttled to max 1 alert per 5 minutes per sender)
async function sendDebouncedTelegramAlert(text: string, dedupeKey: string, cooldownSec = 300) {
  const alertKey = `tg_alert_cooldown:${dedupeKey}`;
  const isCooldown = await safeRedisGet(alertKey);
  if (isCooldown) return;
  await safeRedisSet(alertKey, "1", cooldownSec);
  try {
    await sendAdminNotification(text);
  } catch (e) {
    console.error("[Meta Webhook] Error sending debounced Telegram notification:", e);
  }
}

// HMAC SHA-256 Signature Verification
function verifyMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = (metaConfig.appSecret || process.env.META_APP_SECRET || "").trim();
  // If no secret configured in development, allow request but warn
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      console.error("[Meta Webhook Security] META_APP_SECRET is not configured in production! Rejecting request.");
      return false;
    }
    console.warn("[Meta Webhook Security] META_APP_SECRET is not configured. Skipping HMAC verification in non-production.");
    return true;
  }

  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    console.error("[Meta Webhook Security] Missing or malformed x-hub-signature-256 header.");
    return false;
  }

  const expectedSignature = signatureHeader.substring(7); // remove 'sha256='
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(rawBody);
  const calculatedSignature = hmac.digest("hex");

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedSignature, "utf8"),
      Buffer.from(calculatedSignature, "utf8"),
    );
  } catch (err) {
    return false;
  }
}

/**
 * Interactive Quick Action Buttons for Story Ads / Welcome Flows (Multi-language)
 */
function getStoryAdButtons(lang: "th" | "en" | "cn" | "ru" = "th"): SocialButton[] {
  if (lang === "en") {
    return [
      { title: "📅 Book Viewing", type: "postback", payload: "ACTION_BOOK_VIEWING_LANG_en" },
      { title: "🏠 Available Units", type: "postback", payload: "ACTION_BROWSE_ROOMS_LANG_en" },
      { title: "💬 Chat with Staff", type: "postback", payload: "ACTION_TALK_ADMIN_LANG_en" },
    ];
  }
  if (lang === "cn") {
    return [
      { title: "📅 预约看房", type: "postback", payload: "ACTION_BOOK_VIEWING_LANG_cn" },
      { title: "🏠 查看房源", type: "postback", payload: "ACTION_BROWSE_ROOMS_LANG_cn" },
      { title: "💬 联系客服", type: "postback", payload: "ACTION_TALK_ADMIN_LANG_cn" },
    ];
  }
  if (lang === "ru") {
    return [
      { title: "📅 На просмотр", type: "postback", payload: "ACTION_BOOK_VIEWING_LANG_ru" },
      { title: "🏠 Все квартиры", type: "postback", payload: "ACTION_BROWSE_ROOMS_LANG_ru" },
      { title: "💬 Менеджер", type: "postback", payload: "ACTION_TALK_ADMIN_LANG_ru" },
    ];
  }
  return [
    { title: "📅 นัดดูห้องจริง", type: "postback", payload: "ACTION_BOOK_VIEWING_LANG_th" },
    { title: "🏠 ห้องว่าง/ราคา", type: "postback", payload: "ACTION_BROWSE_ROOMS_LANG_th" },
    { title: "💬 คุยกับแอดมิน", type: "postback", payload: "ACTION_TALK_ADMIN_LANG_th" },
  ];
}

const DEFAULT_STORY_AD_BUTTONS = getStoryAdButtons("th");

/**
 * Interactive Quick Action Buttons for Property Posts (Multi-language)
 * Meta limit: Max 3 buttons, Title max 20 chars
 */
function getPropertyActionButtons(
  propertyData: any,
  lang: "th" | "en" | "cn" | "ru" = "th"
): SocialButton[] {
  const siteUrl = getPublicSiteUrl();
  const propertyUrl = `${siteUrl}/properties/${propertyData.slug || propertyData.id}`;
  const bookingPayload = propertyData.id
    ? `ACTION_BOOK_PROPERTY_${propertyData.id}_LANG_${lang}`
    : `ACTION_BOOK_VIEWING_LANG_${lang}`;
  const browsePayload = `ACTION_BROWSE_ROOMS_LANG_${lang}`;

  if (lang === "en") {
    return [
      { title: "🌐 View Details", type: "web_url", url: propertyUrl },
      { title: "🏠 Available Units", type: "postback", payload: browsePayload },
      { title: "💬 Chat / Book Tour", type: "postback", payload: bookingPayload },
    ];
  }
  if (lang === "cn") {
    return [
      { title: "🌐 查看详情", type: "web_url", url: propertyUrl },
      { title: "🏠 查看其他房源", type: "postback", payload: browsePayload },
      { title: "💬 预约看房/客服", type: "postback", payload: bookingPayload },
    ];
  }
  if (lang === "ru") {
    return [
      { title: "🌐 Подробнее", type: "web_url", url: propertyUrl },
      { title: "🏠 Другие варианты", type: "postback", payload: browsePayload },
      { title: "💬 Чат / Просмотр", type: "postback", payload: bookingPayload },
    ];
  }

  return [
    { title: "🌐 ดูรายละเอียด", type: "web_url", url: propertyUrl },
    { title: "🏠 ดูห้องว่างอื่นๆ", type: "postback", payload: browsePayload },
    { title: "💬 คุยแอดมิน / นัดชม", type: "postback", payload: bookingPayload },
  ];
}

/**
 * Helper to get the Instagram post cover image (with 7-day Redis caching)
 */
async function getCachedInstagramPostCover(
  mediaId: string,
  targetOptions?: any,
): Promise<string | null> {
  if (!mediaId) return null;
  if (redis) {
    try {
      const cached = await redis.get<string>(`ig_post_cover:${mediaId}`);
      if (cached) return cached;
    } catch (e) {
      console.warn("[Meta Webhook] Redis get ig_post_cover error:", e);
    }
  }

  const coverUrl = await fetchInstagramPostCover(mediaId, targetOptions);
  if (coverUrl && redis) {
    try {
      await redis.set(`ig_post_cover:${mediaId}`, coverUrl, { ex: 86400 * 7 });
    } catch (e) {
      console.warn("[Meta Webhook] Redis set ig_post_cover error:", e);
    }
  }
  return coverUrl;
}

/**
 * Zod Schemas for Meta Webhook Validation
 */
const MetaWebhookSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      id: z.string(),
      time: z.number().optional(),
      messaging: z.array(z.any()).optional(),
      changes: z.array(z.any()).optional(),
    }),
  ),
});


const PLACEHOLDER_NAMES = [
  "Facebook User",
  "FB User",
  "FB Lead Ad User",
  "Facebook Contact",
  "IG User",
  "IG Contact",
  "Instagram Contact",
  "Instagram User",
];

function isPlaceholderName(name?: string | null): boolean {
  if (!name) return true;
  const normalized = name.toLowerCase().trim();
  return !normalized || PLACEHOLDER_NAMES.some((p) => p.toLowerCase() === normalized);
}

function extractFirstLead(identity: any): { id: string } | undefined {
  if (!identity) return undefined;
  const leads = identity.crm_leads_v3;
  if (Array.isArray(leads)) return leads[0] as { id: string } | undefined;
  return leads as { id: string } | undefined;
}

/**
 * Format phone number to international WhatsApp URL with prefilled greeting
 */
function buildWhatsAppUrl(rawPhone?: string, prefilledText?: string): string | null {
  const phone = rawPhone || process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || process.env.META_WHATSAPP_NUMBER || "";
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned || cleaned.length < 9) return null;
  const formatted = cleaned.startsWith("0") ? "66" + cleaned.slice(1) : cleaned;
  const textParam = prefilledText ? `?text=${encodeURIComponent(prefilledText)}` : "";
  return `https://wa.me/${formatted}${textParam}`;
}

/**
 * GET handler for Meta Webhook Verification
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode && token) {
    if (mode === "subscribe" && token === metaConfig.verifyToken) {
      console.log("✅ Meta Webhook Verified");
      return new Response(challenge, { status: 200 });
    } else {
      return new Response("Forbidden", { status: 403 });
    }
  }
  return new Response("Bad Request", { status: 400 });
}

/**
 * POST handler for Meta Webhook Events
 */
export async function POST(req: NextRequest) {
  const traceId = crypto.randomUUID().slice(0, 8);
  let rawBodyText = "";

  try {
    rawBodyText = await req.text();
  } catch (err) {
    console.error(`[Meta Webhook] [${traceId}] Failed to read request body:`, err);
    return NextResponse.json({ error: "Cannot read body" }, { status: 400 });
  }

  // 1. Verify HMAC SHA-256 Signature
  const signatureHeader = req.headers.get("x-hub-signature-256");
  const isValidSig = verifyMetaSignature(rawBodyText, signatureHeader);
  if (!isValidSig) {
    console.warn(`[Meta Webhook Security] [${traceId}] Signature check failed. Rejecting.`);
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  // 2. Parse and Validate Payload Structure
  let rawBody: any;
  try {
    rawBody = JSON.parse(rawBodyText);
  } catch (err) {
    console.error(`[Meta Webhook] [${traceId}] JSON Parse failed:`, err);
    return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });
  }

  const validation = MetaWebhookSchema.safeParse(rawBody);
  if (!validation.success) {
    console.error(
      `[Meta Webhook] [${traceId}] Validation Failed:`,
      validation.error.format(),
    );
    return NextResponse.json({ error: "Invalid Payload" }, { status: 400 });
  }

  const body = validation.data as MetaWebhookBody;

  // 3. Process events asynchronously without blocking Fast 200 OK
  // In Next.js, processing before returning is safe if operations are lean,
  // but we ensure all internal sub-tasks handle their own errors.
  try {
    if (body.object === "page") {
      for (const entry of body.entry) {
        // Facebook Messenger events
        if (entry.messaging) {
          for (const messagingEvent of entry.messaging) {
            const senderId = messagingEvent.sender?.id;
            const eventTime = messagingEvent.timestamp || entry.time || Date.now();
            const messageMid = messagingEvent.message?.mid;
            const postbackPayload = messagingEvent.postback?.payload || messagingEvent.message?.quick_reply?.payload;
            const referralRef = messagingEvent.referral?.ref || messagingEvent.postback?.referral?.ref;

            // Generate Composite Idempotency Key
            let dedupKey = "";
            if (messageMid) {
              dedupKey = `meta_dedup:msg:${messageMid}`;
            } else if (referralRef && senderId) {
              dedupKey = `meta_dedup:ref:${senderId}:${referralRef}:${eventTime}`;
            } else if (postbackPayload && senderId) {
              dedupKey = `meta_dedup:pb:${senderId}:${postbackPayload}:${eventTime}`;
            }

            // Deduplication Check (TTL 24 hours = 86400s)
            if (dedupKey) {
              const alreadyProcessed = await safeRedisGet(dedupKey);
              if (alreadyProcessed) {
                console.log(`[Meta Webhook] [${traceId}] Skipping duplicate event: ${dedupKey}`);
                continue;
              }
              await safeRedisSet(dedupKey, "1", 86400);
            }

            // Rate Limiting Check (10 req/min per senderId)
            if (senderId) {
              const rateKey = `meta_rate:${senderId}`;
              const count = await safeRedisIncr(rateKey, 60);
              const allowed = count !== null ? count <= 10 : checkInMemoryRateLimit(rateKey, 10, 60000);
              if (!allowed) {
                console.warn(`[Meta Webhook] [${traceId}] Rate limit exceeded for sender: ${senderId}`);
                continue;
              }
            }

            if ((messagingEvent.message && !messagingEvent.message.is_echo) || messagingEvent.postback || messagingEvent.referral) {
              try {
                await handleMetaMessage(messagingEvent, "FACEBOOK", traceId);
              } catch (err) {
                console.error(`[Meta Webhook] [${traceId}] Error handling Facebook message:`, err);
              }
            }
          }
        }
        // Handle Feed, Leadgen, Ratings, etc.
        if (entry.changes) {
          for (const change of entry.changes) {
            try {
              await handleFacebookChange(change, entry.id);
            } catch (err) {
              console.error(`[Meta Webhook] [${traceId}] Error handling Facebook change:`, err);
            }
          }
        }
      }
    }
    // Instagram subscription
    else if (body.object === "instagram") {
      for (const entry of body.entry) {
        const entryId = entry.id;
        if (entry.messaging) {
          for (const messagingEvent of entry.messaging) {
            const senderId = messagingEvent.sender?.id;
            const eventTime = messagingEvent.timestamp || entry.time || Date.now();
            const messageMid = messagingEvent.message?.mid;
            const postbackPayload = messagingEvent.postback?.payload || messagingEvent.message?.quick_reply?.payload;
            const referralRef = messagingEvent.referral?.ref || messagingEvent.postback?.referral?.ref;

            // Generate Composite Idempotency Key
            let dedupKey = "";
            if (messageMid) {
              dedupKey = `meta_dedup:ig_msg:${messageMid}`;
            } else if (referralRef && senderId) {
              dedupKey = `meta_dedup:ig_ref:${senderId}:${referralRef}:${eventTime}`;
            } else if (postbackPayload && senderId) {
              dedupKey = `meta_dedup:ig_pb:${senderId}:${postbackPayload}:${eventTime}`;
            }

            // Deduplication Check (TTL 24 hours = 86400s)
            if (dedupKey) {
              const alreadyProcessed = await safeRedisGet(dedupKey);
              if (alreadyProcessed) {
                console.log(`[Meta Webhook] [${traceId}] Skipping duplicate Instagram event: ${dedupKey}`);
                continue;
              }
              await safeRedisSet(dedupKey, "1", 86400);
            }

            // Rate Limiting Check (10 req/min per senderId)
            if (senderId) {
              const rateKey = `meta_rate:ig:${senderId}`;
              const count = await safeRedisIncr(rateKey, 60);
              const allowed = count !== null ? count <= 10 : checkInMemoryRateLimit(rateKey, 10, 60000);
              if (!allowed) {
                console.warn(`[Meta Webhook] [${traceId}] Rate limit exceeded for Instagram sender: ${senderId}`);
                continue;
              }
            }

            if ((messagingEvent.message && !messagingEvent.message.is_echo) || messagingEvent.postback || messagingEvent.referral) {
              try {
                await handleMetaMessage(messagingEvent, "INSTAGRAM", traceId, entryId);
              } catch (err) {
                console.error(`[Meta Webhook] [${traceId}] Error handling Instagram message:`, err);
              }
            }
          }
        }
        if (entry.changes) {
          for (const change of entry.changes) {
            try {
              await handleInstagramChange(change, entryId);
            } catch (err) {
              console.error(`[Meta Webhook] [${traceId}] Error handling Instagram change:`, err);
            }
          }
        }
      }
    }
    // WhatsApp subscription
    else if (body.object === "whatsapp_business_account") {
      for (const entry of body.entry) {
        if (entry.changes) {
          for (const change of entry.changes) {
            if (change.field === "messages" && change.value.messages) {
              for (const message of change.value.messages) {
                try {
                  await handleWhatsAppWebhook(
                    message,
                    change.value.contacts?.[0],
                  );
                } catch (err) {
                  console.error(`[Meta Webhook] [${traceId}] Error handling WhatsApp change:`, err);
                }
              }
            }
          }
        }
      }
    }

    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error(`[Meta Webhook] [${traceId}] Unhandled internal error:`, err);
    return NextResponse.json({ status: "ok" }); // Return 200 to prevent infinite Meta retry loops
  }
}

async function handleFacebookChange(change: any, pageId?: string) {
  const { field, value } = change;
  if (!value) return;

  // Skip if the event sender is the Page itself (avoid self-lead generation when replying)
  if (value.from?.id && pageId && value.from.id === pageId) {
    console.log(`[Meta Webhook] Ignoring page's own action/reply. Page ID: ${pageId}`);
    return;
  }

  const supabase = createAdminClient() as any;
  let text = "";
  let senderId = "";
  let senderName = "Facebook User";
  let externalId = "";
  let customerPhone: string | undefined;
  let customerEmail: string | undefined;

  if (field === "feed") {
    // feed covers posts and comments
    const item = value.item; // 'comment' or 'post' or 'status'
    const verb = value.verb; // 'add', 'edited', etc.
    if (verb !== "add") return;

    if (item === "comment") {
      text = `[FB Comment]: ${value.message}`;
      senderId = value.from?.id;
      senderName = value.from?.name || "FB User";
      externalId = value.comment_id;
      const postId = value.post_id || value.parent_id;

      // Handle Keyword Automation
      await handleKeywordAutomation(
        value.message,
        externalId,
        "FACEBOOK",
        postId,
        senderId,
      );
    } else if (item === "post" || item === "status" || item === "photo") {
      text = `[FB Post]: ${value.message || "New Page post"}`;
      senderId = value.from?.id;
      senderName = value.from?.name || "FB User";
      externalId = value.post_id;
    } else {
      return;
    }
  } else if (field === "leadgen") {
    // Facebook Lead Ads
    externalId = value.leadgen_id;
    const leadDetails = await fetchFacebookLeadDetails(externalId);

    if (leadDetails) {
      // Find name and phone from field_data if possible
      const fullNameField = leadDetails.field_data?.find(
        (f: any) => f.name === "full_name",
      )?.values?.[0];
      const phoneField = leadDetails.field_data?.find(
        (f: any) => f.name === "phone_number",
      )?.values?.[0];
      const emailField = leadDetails.field_data?.find(
        (f: any) => f.name === "email",
      )?.values?.[0];

      customerPhone = phoneField;
      customerEmail = emailField;

      senderName = fullNameField || "FB Lead Ad User";
      text = `[FB Lead Ad]: New submission via Form ID: ${value.form_id}. Customer: ${senderName}`;
      if (phoneField) text += ` | Phone: ${phoneField}`;
      if (emailField) text += ` | Email: ${emailField}`;
    } else {
      text = `[FB Lead Ad]: New lead submitted. Form ID: ${value.form_id} (Details pending)`;
    }

    senderId = `LEADGEN_${externalId}`;
  } else if (field === "ratings") {
    // Page Reviews
    text = `[FB Review]: ${value.review_text || "New Rating"} (${value.rating} stars)`;
    senderId = value.reviewer_id;
    senderName = value.reviewer_name || "FB Reviewer";
    externalId = value.open_graph_story_id;
  } else {
    return; // Unsupported field for now
  }

  if (!senderId) return;

  const facebookPsidHash = generateBlindIndex(senderId);

  // 1. Find or Create Lead
  const { data: identityRows, error: fbIdentityErr } = await supabase
    .from("identities_v3")
    .select("id, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
    .eq("social_links->>facebook_psid_hash", facebookPsidHash)
    .order("created_at", { ascending: true })
    .limit(1);
  if (fbIdentityErr) {
    console.error("[Meta Webhook] Error looking up FB identity by PSID hash:", fbIdentityErr);
  }
  const identity = identityRows?.[0];

  let lead = extractFirstLead(identity);

  // Deduplicate request using Upstash Redis to prevent double leads from Meta Webhook retries
  if (!lead && redis && senderId) {
    const lockKey = `lead_create_lock:${senderId}`;
    const isLocked = await redis.set(lockKey, "1", { nx: true, ex: 5 });
    if (!isLocked) {
      console.warn(`[Meta Webhook] Duplicate lead creation lock hit for sender ${senderId}. Retrying lookup.`);
      // Wait 1 second and re-query
      await new Promise((r) => setTimeout(r, 1000));
      const { data: retryRows } = await supabase
        .from("identities_v3")
        .select("id, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
        .eq("social_links->>facebook_psid_hash", facebookPsidHash)
        .order("created_at", { ascending: true })
        .limit(1);
      const retryLead = extractFirstLead(retryRows?.[0]);
      if (retryLead) {
        lead = retryLead;
      }
    }
  }

  if (!lead) {
    // Check for duplicate Facebook lead by name
    if (senderName && !isPlaceholderName(senderName)) {
      const normalizedName = senderName.toLowerCase().trim();
      const fullNameHash = generateBlindIndex(normalizedName);
      const { data: existingIdentityRows } = await supabase
        .from("identities_v3")
        .select("id, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
        .eq("social_links->>full_name_hash", fullNameHash)
        .eq("role", "LEAD")
        .order("created_at", { ascending: true })
        .limit(1);
      let existingIdentity = existingIdentityRows?.[0];

      // Fallback: If hash search missed, scan recent identities by display_name only (avoid fetching social_links for all rows)
      if (!existingIdentity) {
        const { data: allLeadIdentities } = await supabase
          .from("identities_v3")
          .select("id, display_name, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
          .eq("role", "LEAD")
          .order("created_at", { ascending: false })
          .limit(100);

        if (allLeadIdentities) {
          const matched = allLeadIdentities.find((i: any) => {
            const decName = (decrypt(i.display_name) || i.display_name || "").toLowerCase().trim();
            return decName === normalizedName;
          });
          if (matched) {
            const { data: matchedFull } = await supabase
              .from("identities_v3")
              .select("id, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
              .eq("id", matched.id)
              .single();
            if (matchedFull) existingIdentity = matchedFull;
          }
        }
      }

      // Fallback 2: Check by phone number if available (e.g. Facebook Lead Ads)
      if (!existingIdentity && customerPhone) {
        const cleanPhone = customerPhone.replace(/[\s-]/g, "");
        const phoneHash = generateBlindIndex(cleanPhone);
        const { data: phoneIdentityRows } = await supabase
          .from("identities_v3")
          .select("id, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
          .eq("social_links->>phone_hash", phoneHash)
          .eq("role", "LEAD")
          .order("created_at", { ascending: true })
          .limit(1);
        if (phoneIdentityRows?.[0]) {
          existingIdentity = phoneIdentityRows[0];
        }
      }

      // Fallback 3: Check by email if available (e.g. Facebook Lead Ads)
      if (!existingIdentity && customerEmail) {
        const cleanEmail = customerEmail.trim().toLowerCase();
        const emailHash = generateBlindIndex(cleanEmail);
        const { data: emailIdentityRows } = await supabase
          .from("identities_v3")
          .select("id, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
          .eq("social_links->>email_hash", emailHash)
          .eq("role", "LEAD")
          .order("created_at", { ascending: true })
          .limit(1);
        if (emailIdentityRows?.[0]) {
          existingIdentity = emailIdentityRows[0];
        }
      }

      const existingLead = extractFirstLead(existingIdentity);
      if (existingIdentity && existingLead) {
        lead = existingLead;

        // Bind the new Facebook PSID/LEADGEN ID to the existing identity
        const currentSocialLinks = (existingIdentity.social_links as Record<string, any>) || {};
        const updatedSocialLinks = {
          ...currentSocialLinks,
          full_name_hash: fullNameHash,
          facebook_psid_hash: facebookPsidHash,
          facebook_psid: encrypt(senderId),
          ...(customerPhone ? { phone_hash: generateBlindIndex(customerPhone.replace(/[\s-]/g, "")) } : {}),
          ...(customerEmail ? { email_hash: generateBlindIndex(customerEmail.trim().toLowerCase()) } : {}),
        };

        const identityUpdates: Record<string, any> = { social_links: updatedSocialLinks };
        if (customerPhone) identityUpdates.phone = customerPhone;
        if (customerEmail) identityUpdates.email = customerEmail;

        await supabase
          .from("identities_v3")
          .update(identityUpdates)
          .eq("id", existingIdentity.id);
      }
    }
  }

  if (!lead) {
    const { data: tenant } = await supabase
      .from("tenants_v3")
      .select("id")
      .limit(1)
      .single();
    const tenantId = tenant?.id || null;

    // Create Identity
    const encryptedDisplayName = encrypt(senderName);
    const encryptedFacebookPsid = encrypt(senderId);
    
    const { data: newIdentity, error: identityErr } = await supabase
      .from("identities_v3")
      .insert({
        tenant_id: tenantId,
        category: 2, // External
        role: "LEAD",
        display_name: encryptedDisplayName,
        phone: customerPhone || null,
        email: customerEmail || null,
        social_links: {
          facebook_psid_hash: facebookPsidHash,
          facebook_psid: encryptedFacebookPsid,
          full_name_hash: generateBlindIndex(senderName.toLowerCase().trim()),
          ...(customerPhone ? { phone_hash: generateBlindIndex(customerPhone.replace(/[\s-]/g, "")) } : {}),
          ...(customerEmail ? { email_hash: generateBlindIndex(customerEmail.trim().toLowerCase()) } : {}),
        },
        is_active: true,
      })
      .select("id")
      .single();

    if (identityErr || !newIdentity) {
      console.error("[Meta Webhook] Error creating FB identity:", identityErr);
      return;
    }

    await supabase.from("identity_secrets_v3").insert({
      identity_id: newIdentity.id,
      full_name_encrypted: encryptedDisplayName,
      updated_at: new Date().toISOString()
    });

    const { data: newLead, error: createError } = await supabase
      .from("crm_leads_v3")
      .insert({
        tenant_id: tenantId,
        identity_id: newIdentity.id,
        status: "ACTIVE",
        stage: "NEW",
        source: "FACEBOOK",
        utm_data: {
          preferences: {
            note: `Auto-captured from FB ${field}. Verb: ${value.verb || "N/A"}`
          }
        }
      })
      .select("id")
      .single();

    if (createError) {
      console.error(`[route.ts] Error creating FB ${field} lead:`, createError);
      return;
    }
    lead = newLead as { id: string };
  }

  // 2. Save Message
  if (lead && lead.id) {
    await saveOmniMessage({
      lead_id: lead.id,
      source: "FACEBOOK",
      external_message_id: externalId,
      content: text,
      payload: change,
      direction: "INCOMING",
    });
  }
}

async function handleMetaMessage(event: any, source: MetaPlatform, traceId?: string, entryId?: string) {
  const senderId = event.sender?.id; // PSID or IG SID
  const text = event.message?.text || event.postback?.title || "";
  const postbackPayload = event.postback?.payload || event.message?.quick_reply?.payload;
  const isStoryReply = !!event.message?.reply_to?.story || (event.referral?.source === "STORY" || event.referral?.type === "STORY");
  const referralData = event.referral || event.postback?.referral;

  if (!senderId || (!text && !postbackPayload && !referralData)) return;

  const supabase = createAdminClient() as any;

  // 1. Find or Create Lead with Mutex Lock & Multi-layer Deduplication
  const idField = source === "FACEBOOK" ? "facebook_psid" : "instagram_sid";
  const hashKey = `${idField}_hash`;
  const senderIdHash = generateBlindIndex(senderId);

  // Redis Mutex lock to prevent duplicate leads from concurrent Webhooks
  if (redis) {
    const lockKey = `lead_dedup_lock:${senderIdHash}`;
    const acquired = await redis.set(lockKey, "1", { nx: true, ex: 15 });
    if (!acquired) {
      console.log(`[Meta Webhook] Concurrent webhook in flight for ${senderId}. Waiting 300ms...`);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  const profileTargetOptions = entryId
    ? source === "INSTAGRAM"
      ? { instagramBusinessId: entryId }
      : { pageId: entryId }
    : undefined;

  const { data: identityRows, error: msgIdentityErr } = await supabase
    .from("identities_v3")
    .select("id, display_name, social_links, avatar_url, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
    .eq(`social_links->>${hashKey}`, senderIdHash)
    .order("created_at", { ascending: true })
    .limit(1);
  if (msgIdentityErr) {
    console.error(`[Meta Webhook] Error looking up ${source} identity by ${hashKey}:`, msgIdentityErr);
  }
  const identity = identityRows?.[0];

  let lead = extractFirstLead(identity);

  // Auto-refresh placeholder display names (e.g. "INSTAGRAM Contact") with 24h cooldown to avoid repeated DB/API calls
  if (identity && lead) {
    const currentDecryptedName = (decrypt(identity.display_name) || identity.display_name || "").trim();
    if (isPlaceholderName(currentDecryptedName)) {
      const refreshCooldownKey = `meta_profile_refresh_cooldown:${identity.id}`;
      const onCooldown = await safeRedisGet(refreshCooldownKey);
      if (!onCooldown) {
        await safeRedisSet(refreshCooldownKey, "1", 86400);
        const refreshedProfile = await getMetaUserProfile(senderId, source, profileTargetOptions);
        const refreshedName = (refreshedProfile?.name || refreshedProfile?.username || "")
          .replace(/^@/, "")
          .trim();
        if (refreshedName && !isPlaceholderName(refreshedName)) {
          const encryptedRefreshedName = encrypt(refreshedName);
          const currentSocialLinks = (identity.social_links as Record<string, any>) || {};
          await supabase
            .from("identities_v3")
            .update({
              display_name: encryptedRefreshedName,
              avatar_url: identity.avatar_url || refreshedProfile?.profile_pic || null,
              social_links: {
                ...currentSocialLinks,
                full_name_hash: generateBlindIndex(refreshedName.toLowerCase()),
                ...(refreshedProfile?.username ? { instagram_username: refreshedProfile.username } : {}),
              },
            })
            .eq("id", identity.id);

          await supabase
            .from("identity_secrets_v3")
            .update({
              full_name_encrypted: encryptedRefreshedName,
              updated_at: new Date().toISOString(),
            })
            .eq("identity_id", identity.id);
        }
      }
    }
  }

  // Edge case: identity already exists by senderIdHash, but has no crm_leads_v3 row yet — attach lead to existing identity
  if (identity && !lead) {
    const { data: tenant } = await supabase
      .from("tenants_v3")
      .select("id")
      .limit(1)
      .single();
    const { data: attachedLead, error: attachErr } = await supabase
      .from("crm_leads_v3")
      .insert({
        tenant_id: tenant?.id || null,
        identity_id: identity.id,
        status: "ACTIVE",
        stage: "NEW",
        source: source,
        utm_data: {
          utm_source: source.toLowerCase(),
          ad_id: referralData?.ad_id || null,
          campaign_id: referralData?.campaign_id || null,
          referral_source: referralData?.source || (isStoryReply ? "STORY" : null),
          referral_type: referralData?.type || null,
          ref: referralData?.ref || null,
        },
      })
      .select("id")
      .single();
    if (!attachErr && attachedLead) {
      lead = attachedLead as { id: string };
    }
  }

  if (!lead) {
    const profile = await getMetaUserProfile(senderId, source, profileTargetOptions);
    const rawDisplayName = (profile?.name || profile?.username || `${source} Contact`).trim();
    const cleanAccountName = rawDisplayName.replace(/^@/, "").trim();

    // Check for duplicate lead by clean display name / username
    let existingLead = null;
    if (cleanAccountName && !isPlaceholderName(cleanAccountName)) {
      const fullNameHash = generateBlindIndex(cleanAccountName.toLowerCase());
      const { data: existingIdentityRows } = await supabase
        .from("identities_v3")
        .select("id, display_name, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
        .eq("social_links->>full_name_hash", fullNameHash)
        .eq("role", "LEAD")
        .order("created_at", { ascending: true })
        .limit(1);
      let existingIdentity = existingIdentityRows?.[0];

      // Fallback: scan recent identities by display_name only (avoid fetching social_links for all rows)
      if (!existingIdentity) {
        const { data: allLeadIdentities } = await supabase
          .from("identities_v3")
          .select("id, display_name, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
          .eq("role", "LEAD")
          .order("created_at", { ascending: false })
          .limit(100);

        if (allLeadIdentities) {
          const matched = allLeadIdentities.find((i: any) => {
            const decName = (decrypt(i.display_name) || i.display_name || "").replace(/^@/, "").trim();
            return decName.toLowerCase() === cleanAccountName.toLowerCase();
          });
          if (matched) {
            const { data: matchedFull } = await supabase
              .from("identities_v3")
              .select("id, display_name, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
              .eq("id", matched.id)
              .single();
            if (matchedFull) existingIdentity = matchedFull;
          }
        }
      }

      const matchedLead = extractFirstLead(existingIdentity);
      if (existingIdentity && matchedLead) {
        existingLead = matchedLead;

        // Bind the new PSID/SID to the existing identity
        const currentSocialLinks = (existingIdentity.social_links as Record<string, any>) || {};
        const updatedSocialLinks = {
          ...currentSocialLinks,
          full_name_hash: fullNameHash,
          [hashKey]: senderIdHash,
          [idField]: encrypt(senderId),
        };

        await supabase
          .from("identities_v3")
          .update({ social_links: updatedSocialLinks })
          .eq("id", existingIdentity.id);
      }
    }

    if (existingLead) {
      lead = existingLead;
    } else {
      const encryptedDisplayName = encrypt(cleanAccountName);
      const encryptedSenderId = encrypt(senderId);

      const { data: tenant } = await supabase
        .from("tenants_v3")
        .select("id")
        .limit(1)
        .single();
      const tenantId = tenant?.id || null;

      // Create Identity
      const socialLinks: any = {
        full_name_hash: generateBlindIndex(cleanAccountName.toLowerCase()),
      };
      socialLinks[hashKey] = senderIdHash;
      socialLinks[idField] = encryptedSenderId;

      const { data: newIdentity, error: identityErr } = await supabase
        .from("identities_v3")
        .insert({
          tenant_id: tenantId,
          category: 2, // External
          role: "LEAD",
          display_name: encryptedDisplayName,
          social_links: socialLinks,
          avatar_url: profile?.profile_pic || null,
          is_active: true,
        })
        .select("id")
        .single();

      if (identityErr || !newIdentity) {
        console.error(`[Meta Webhook] Error creating ${source} identity:`, identityErr);
        return;
      }

      await supabase.from("identity_secrets_v3").insert({
        identity_id: newIdentity.id,
        full_name_encrypted: encryptedDisplayName,
        updated_at: new Date().toISOString()
      });

      // Prepare Initial UTM Data with Ad Referral details
      const initialUtmData: Record<string, any> = {
        preferences: {
          note: `Auto-captured from ${source}. Profile: ${JSON.stringify(profile)}`
        },
        utm_source: source.toLowerCase(),
        ad_id: referralData?.ad_id || null,
        campaign_id: referralData?.campaign_id || null,
        referral_source: referralData?.source || (isStoryReply ? "STORY" : null),
        referral_type: referralData?.type || null,
        ref: referralData?.ref || null,
      };

      const { data: newLead, error: createError } = await supabase
        .from("crm_leads_v3")
        .insert({
          tenant_id: tenantId,
          identity_id: newIdentity.id,
          status: "ACTIVE",
          stage: "NEW",
          source: source,
          utm_data: initialUtmData,
        })
        .select("id")
        .single();

      if (createError) {
        console.error(
          `[route.ts] Error creating ${source} auto-lead:`,
          createError,
        );
        return;
      }
      lead = newLead as { id: string };
    }
  }

  // 2. Process Message & Lead Intelligence
  if (lead && lead.id) {
    // 2.0 Check Bot Pause (Human Handover Mode - 24 Hours)
    const { data: leadRow } = await supabase
      .from("crm_leads_v3")
      .select("id, utm_data")
      .eq("id", lead.id)
      .single();

    const currentUtmData = (leadRow?.utm_data as Record<string, any>) || {};
    const currentPrefs = (currentUtmData.preferences as Record<string, any>) || {};

    if (currentPrefs.bot_paused === true) {
      const isUnpauseCmd = text === "/bot on" || text === "/startbot" || text === "เปิดบอท" || text === "resume bot";
      const pausedAtTime = currentPrefs.bot_paused_at ? new Date(currentPrefs.bot_paused_at).getTime() : 0;
      const isExpired = Date.now() - pausedAtTime > 24 * 60 * 60 * 1000; // 24 hours expiry

      if (isUnpauseCmd || isExpired) {
        const updatedPrefs: Record<string, any> = { ...currentPrefs, bot_paused: false };
        delete updatedPrefs.bot_paused_at;
        await supabase.from("crm_leads_v3").update({
          utm_data: { ...currentUtmData, preferences: updatedPrefs }
        }).eq("id", lead.id);

        if (isUnpauseCmd) {
          await sendMetaMessage(senderId, "เปิดการทำงานของระบบตอบกลับอัตโนมัติเรียบร้อยค่ะ 🤖✨", source);
          return;
        }
      } else {
        console.log(`[Meta Webhook] Bot is PAUSED for lead ${lead.id} (Human Handover mode).`);
        // Debounced notification to Telegram if customer is waiting
        const leadInfo = await resolveLeadInfo(lead.id, senderId);
        await sendDebouncedTelegramAlert(
          `💬 <b>[CRM Reminder] ลูกค้าทักข้อความเข้ามาขณะโหมดพักบอท</b>\n\n` +
          `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
          `📱 แพลตฟอร์ม: ${source}\n` +
          `💬 ข้อความ: <i>${(text || "คลิกปุ่ม/แอด").substring(0, 100)}</i>\n` +
          `👉 เจ้าหน้าที่กรุณาเข้าดูแลลูกค้า`,
          `bot_paused_notice_${lead.id}`,
          300
        );
        return;
      }
    }

    // 2.0.1 Race Condition Guard: If admin sent an outgoing message within the last 3 minutes, pause bot temporarily
    const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    const { data: recentAdminMessage } = await supabase
      .from("omni_messages")
      .select("id")
      .eq("lead_id", lead.id)
      .eq("direction", "OUTGOING")
      .gte("created_at", threeMinutesAgo)
      .limit(1)
      .maybeSingle();

    if (recentAdminMessage) {
      console.log(`[Meta Webhook] [${traceId}] Admin was active within last 3 minutes for lead ${lead.id}. Pausing bot to prevent race condition.`);
      const leadInfo = await resolveLeadInfo(lead.id, senderId);
      await sendDebouncedTelegramAlert(
        `💬 <b>[CRM Active Admin] ลูกค้าตอบกลับในแชทที่แอดมินเพิ่งสนทนา</b>\n\n` +
        `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
        `📱 แพลตฟอร์ม: ${source}\n` +
        `💬 ข้อความลูกค้า: <i>${(text || "").substring(0, 100)}</i>`,
        `admin_active_guard_${lead.id}`,
        180
      );
      return;
    }

    // 2.1 Update Ad Referral data if new details received
    if (referralData && (referralData.ad_id || referralData.campaign_id || referralData.ref)) {
      const updatedUtmData = {
        ...currentUtmData,
        ad_id: referralData.ad_id || currentUtmData.ad_id,
        campaign_id: referralData.campaign_id || currentUtmData.campaign_id,
        referral_source: referralData.source || currentUtmData.referral_source,
        referral_type: referralData.type || currentUtmData.referral_type,
        ref: referralData.ref || currentUtmData.ref,
      };
      await supabase.from("crm_leads_v3").update({
        utm_data: updatedUtmData,
      }).eq("id", lead.id);

      if (referralData.ref && senderId) {
        await safeRedisSet(`lead_ad_ref:${senderId}`, JSON.stringify({ ref: referralData.ref, adId: referralData.ad_id, timestamp: Date.now() }), 7200);
      }
    }

    // 2.2 Log Message to Omni-channel
    await saveOmniMessage({
      lead_id: lead.id,
      source: source as any,
      external_message_id: event.message?.mid || `postback_${Date.now()}`,
      content: text || (postbackPayload ? `[Clicked Button: ${postbackPayload}]` : (referralData?.ref ? `[Ad Referral: ${referralData.ref}]` : "[Ad Referral]")),
      payload: event,
      direction: "INCOMING",
    });

    // 2.2.1 Handle Ad Carousel Property Referral Flow (m.me/?ref=...)
    const isBotEnabled = await isAdReferralBotEnabled();
    if (isBotEnabled && referralData?.ref) {
      console.log(`[Meta Webhook] [${traceId}] Detected Ad Referral ref "${referralData.ref}" for sender ${senderId}. Triggering Property Flow.`);

      // Check if message text or payload is ALREADY a language selection from Meta Ad Template Quick Reply
      const trimmedText = (text || "").trim();
      const directLang =
        /^(🇹🇭\s*)?ภาษาไทย$/i.test(trimmedText) ? "th" :
        /^(🇬🇧\s*)?english$/i.test(trimmedText) ? "en" :
        /^(🇨🇳\s*)?中文$/i.test(trimmedText) ? "cn" :
        /^(🇷🇺\s*)?(русский|russian)$/i.test(trimmedText) ? "ru" :
        postbackPayload === "PROP_LANG_th" ? "th" :
        postbackPayload === "PROP_LANG_en" ? "en" :
        postbackPayload === "PROP_LANG_cn" ? "cn" :
        postbackPayload === "PROP_LANG_ru" ? "ru" :
        null;

      if (directLang) {
        console.log(`[Meta Webhook] [${traceId}] Direct language "${directLang}" from Ad Template with ref "${referralData.ref}". Delivering property card immediately.`);
        await handlePropertyLanguageSelection(
          senderId,
          source,
          lead.id,
          directLang,
          referralData.ref,
        );
        return;
      }

      await handlePropertyReferralFlow(
        senderId,
        source,
        lead.id,
        referralData.ref,
        referralData.ad_id,
        traceId,
      );
      return;
    }

    // 2.2.2 Follow Gate Verification (Postback button click or DM reply)
    if (redis && senderId && source === "INSTAGRAM") {
      const followGateKey = `follow_gate_pending:${senderId}`;
      const isPostbackCheck = postbackPayload === "CHECK_FOLLOW_GATE";
      const normalizedText = (text || "").trim().toLowerCase();
      const isTextCheck = !!normalizedText && /ฟอล|ติดตาม|follow|done|เรียบร้อย|แล้ว/i.test(normalizedText);

      if (isPostbackCheck || isTextCheck) {
        // Debounce lock: prevent double-clicks / rapid taps from triggering duplicate messages
        const lockKey = `follow_gate_lock:${senderId}`;
        const acquired = await redis.set(lockKey, "1", { nx: true, ex: 4 });
        if (!acquired) {
          console.warn(`[Meta Webhook] Debounce: duplicate follow gate check blocked for ${senderId}`);
          return;
        }

        const pendingDataStr = (await redis.get(followGateKey)) as string | null;
        if (pendingDataStr) {
          try {
            const pendingData = JSON.parse(pendingDataStr);
            const targetOpts = {
              accountId: pendingData.targetAccountId,
              instagramBusinessId: pendingData.entryId,
            };
            const { getActiveToken } = await import("@/lib/meta");
            const tokenToUse = await getActiveToken(targetOpts);

            if (tokenToUse) {
              const isFollowing = await checkInstagramFollows(senderId, tokenToUse);
              const pLang = pendingData.language || "th";

              const settings = await getSiteSettings();

              const isEnglish = pLang === "en";

              if (isFollowing) {
                // User is following! Clear pending state
                await redis.del(followGateKey);
                if (pendingData.postId) {
                  await redis.set(`user_post_dm_sent:${senderId}:${pendingData.postId}`, "1", { ex: 86400 });
                }

                const defaultSuccess = isEnglish
                  ? "Thank you for following! 🙏✨ Here are the property details you requested 👇"
                  : "ขอบคุณที่กดติดตามน้า 🙏✨ นี่คือรายละเอียดโครงการที่ขอไว้ครับ 👇";
                const customSuccess = (isEnglish ? settings.follow_gate_success_message_en : settings.follow_gate_success_message)?.trim();
                const successNotice = (customSuccess || defaultSuccess).replace(/{{handle}}/g, pendingData.igHandle || "");
                await sendMetaMessage(senderId, successNotice, source, undefined, targetOpts);

                // Deliver property details with skipFollowGate = true
                await handleKeywordAutomation(
                  pendingData.keyword,
                  pendingData.commentId,
                  source,
                  pendingData.postId,
                  senderId,
                  pendingData.entryId,
                  pendingData.targetAccountId,
                  true // skipFollowGate
                );
                return;
              } else {
                // User has NOT followed yet!
                const defaultNotFollowing = isEnglish
                  ? `It looks like you haven't followed yet 🥺 Please follow {{handle}} first, then tap the button below to get the details! ✨`
                  : `ระบบตรวจพบว่ายังไม่ได้กดติดตามเลยน้า 🥺 ฝากกดติดตาม {{handle}} ก่อนน้าเด่วส่งข้อมูลให้ทันทีเลยครับ ✨`;
                const customNotFollowing = (isEnglish ? settings.follow_gate_retry_message_en : settings.follow_gate_retry_message)?.trim();
                const notFollowingMsg = (customNotFollowing || defaultNotFollowing).replace(/{{handle}}/g, pendingData.igHandle || (isEnglish ? "our profile" : "โปรไฟล์"));

                const rawBtnProfile = isEnglish
                  ? (settings.follow_gate_btn_profile_en || "👉 View Profile")
                  : (settings.follow_gate_btn_profile || "👉 ไปที่หน้าโปรไฟล์");
                const rawBtnCheck = isEnglish
                  ? (settings.follow_gate_btn_check_en || "✅ Followed (Get Info)")
                  : (settings.follow_gate_btn_check || "✅ ฟอลแล้ว (รับข้อมูล)");

                // Defensive clamp to max 20 chars (Meta Graph API limit)
                const btnProfile = (rawBtnProfile || "").trim().slice(0, 20) || (isEnglish ? "👉 View Profile" : "👉 ไปที่หน้าโปรไฟล์");
                const btnCheck = (rawBtnCheck || "").trim().slice(0, 20) || (isEnglish ? "✅ Followed" : "✅ ฟอลแล้ว");

                const retryButtons: SocialButton[] = [
                  {
                    title: btnProfile,
                    type: "web_url",
                    url: pendingData.profileUrl || "https://instagram.com",
                  },
                  {
                    title: btnCheck,
                    type: "postback",
                    payload: "CHECK_FOLLOW_GATE",
                  },
                ];

                await sendMetaMessage(senderId, notFollowingMsg, source, retryButtons, targetOpts);
                return;
              }
            }
          } catch (err) {
            console.error("[Meta Webhook] Error in Follow Gate verification:", err);
          }
        } else if (isPostbackCheck) {
          // If the button was clicked but Redis key expired or was already completed,
          // don't leave the user hanging in silence! Provide friendly fallback navigation.
          const settings = await getSiteSettings();
          const isEnglish = (text && /[a-zA-Z]{3,}/.test(text) && !/[ก-ฮ]/.test(text)) ? true : false;
          const expiredNotice = isEnglish
            ? "This verification has expired or was already completed 😊 If you'd like more property details, feel free to chat with us below 👇"
            : "คำขอนี้หมดอายุหรือได้ปลดล็อกไปแล้วครับ 😊 หากสนใจห้องไหน สามารถพิมพ์บอกแอดมินหรือเลือกเมนูด้านล่างได้เลยน้า 👇";

          const fallbackButtons: SocialButton[] = [
            {
              title: isEnglish ? "📅 Book Viewing" : "📅 นัดดูห้องจริง",
              type: "postback",
              payload: "BOOK_VIEWING",
            },
            {
              title: isEnglish ? "🏠 Available Units" : "🏠 ดูห้องว่าง/ราคา",
              type: "postback",
              payload: "PROJECT_PRICE",
            },
            {
              title: isEnglish ? "💬 Chat with Agent" : "💬 คุยกับแอดมิน",
              type: "postback",
              payload: "AGENT_CHAT",
            },
          ];

          await sendMetaMessage(senderId, expiredNotice, source, fallbackButtons);
          return;
        }
      }
    }

    // 2.3 Handle Postback / Quick Reply Button Clicks
    if (postbackPayload) {
      await handleMetaPostback(postbackPayload, senderId, source, lead.id);
      return;
    }

    // 2.4 Lead Capture Gate Check
    if (redis && senderId) {
      const pendingKey = `lead_capture_pending:${senderId}`;
      const pendingDataStr = await redis.get(pendingKey) as string | null;

      if (pendingDataStr) {
        const pendingData = JSON.parse(pendingDataStr);
        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
        const phoneRegex = /(\+66|0)[689]\d{8}/;

        const emailMatch = text.match(emailRegex);
        const phoneMatch = text.match(phoneRegex);

        if (emailMatch || phoneMatch) {
          const updateData: any = {};
          if (emailMatch) updateData.email = emailMatch[0];
          if (phoneMatch) updateData.phone = phoneMatch[0];

          await supabase
            .from("identities_v3")
            .update(updateData)
            .eq("id", identity?.id || lead.id);

          await redis.del(pendingKey);

          const confirmText = "ขอบคุณสำหรับข้อมูลค่ะ! บันทึกข้อมูลเรียบร้อยแล้วค่ะ";
          await sendMetaMessage(senderId, confirmText, source);

          await handleKeywordAutomation(
            pendingData.keyword,
            pendingData.commentId,
            source,
            pendingData.postId,
            senderId,
          );
          return;
        } else {
          const promptText = "รูปแบบอีเมลหรือเบอร์โทรศัพท์ไม่ถูกต้อง กรุณาลองใหม่อีกครั้งค่ะ";
          await sendMetaMessage(senderId, promptText, source);
          return;
        }
      }
    }

    // 2.4.8 Inbound Language Selection via Ice Breakers / Text with Pending Property Referral
    const trimmedText = (text || "").trim();
    const isLangSelectionText =
      /^(🇹🇭\s*)?ภาษาไทย$/i.test(trimmedText) ? "th" :
      /^(🇬🇧\s*)?english$/i.test(trimmedText) ? "en" :
      /^(🇨🇳\s*)?中文$/i.test(trimmedText) ? "cn" :
      /^(🇷🇺\s*)?(русский|russian)$/i.test(trimmedText) ? "ru" :
      null;

    if (isLangSelectionText && senderId) {
      let propertyRef = referralData?.ref || "";
      if (!propertyRef) {
        const cachedRefStr = await safeRedisGet(`lead_ad_ref:${senderId}`);
        if (cachedRefStr) {
          try {
            const parsed = JSON.parse(cachedRefStr);
            propertyRef = parsed.ref;
          } catch {
            propertyRef = cachedRefStr;
          }
        }
      }
      console.log(`[Meta Webhook] [${traceId}] Detected language selection "${isLangSelectionText}" via text/ice-breaker with ref "${propertyRef || 'none'}".`);
      await handlePropertyLanguageSelection(senderId, source, lead.id, isLangSelectionText as any, propertyRef || undefined);
      return;
    }

    // 2.5 Direct DM / Story Reply Automation Trigger
    const settings = await getSiteSettings();
    let handled = false;

    // 2.4.9 DM Auto-Reply Burst & Rapid Typing Protection (กันลูกค้ารัวแชต / พิมซ้ำๆ ใน DM)
    if (redis && senderId && (settings.direct_dm_reply_enabled || isStoryReply)) {
      // 1. Debounce: If bot already processed/replied to an automated trigger for this user within 3 seconds,
      // hold off to avoid firing multiple concurrent replies while the user is typing sentence by sentence.
      const dmBurstLock = `dm_auto_reply_lock:${senderId}`;
      const isBurstLocked = !(await redis.set(dmBurstLock, "1", { nx: true, ex: 3 }));
      if (isBurstLocked) {
        console.log(`[Meta Webhook] Rapid DM burst detected for sender ${senderId}. Stored in CRM, skipping concurrent bot reply.`);
        return;
      }

      // 2. Exact text deduplication (prevent user spamming the exact same message within 30 seconds)
      if (text && text.trim()) {
        const textHash = generateBlindIndex(text.trim().toLowerCase());
        const exactTextLock = `user_exact_text_lock:${senderId}:${textHash}`;
        const isDuplicateText = !(await redis.set(exactTextLock, "1", { nx: true, ex: 30 }));
        if (isDuplicateText) {
          console.log(`[Meta Webhook] Duplicate exact text "${text.slice(0, 30)}" from sender ${senderId} within 30s. Skipping duplicate bot reply.`);
          return;
        }
      }
    }

    if (settings.direct_dm_reply_enabled || isStoryReply) {
      handled = await handleKeywordAutomation(
        text,
        event.message?.mid || `dm_${Date.now()}`,
        source,
        undefined,
        senderId,
      );
    }

    // 2.6 Fallback: Story Ads Welcome Flow or Smart AI Property Assistant
    let detectedLang = detectLanguage(text || "");
    if (senderId) {
      const cachedLang = await safeRedisGet(`user_preferred_lang:${senderId}`);
      if (cachedLang && ["th", "en", "cn", "ru"].includes(cachedLang)) {
        const hasExplicitNewLang =
          (/[ก-ฮ]/.test(text) && cachedLang !== "th") ||
          (/[\u4e00-\u9fa5]/.test(text) && cachedLang !== "cn") ||
          (/[а-яА-Я]/.test(text) && cachedLang !== "ru");
        if (!hasExplicitNewLang) {
          detectedLang = cachedLang as "th" | "en" | "cn" | "ru";
        }
      }
    }
    if (!handled && (isStoryReply || settings.direct_dm_reply_enabled)) {
      const isGreetingOrAdInquiry =
        isStoryReply ||
        text.length < 6 ||
        text.includes("สนใจ") ||
        text.includes("ว่างไหม") ||
        text.includes("ขอดูห้อง") ||
        text.toLowerCase().includes("available") ||
        text.toLowerCase().includes("hello") ||
        text.toLowerCase().includes("hi") ||
        text.toLowerCase().includes("price") ||
        text.toLowerCase().includes("rent") ||
        text.toLowerCase().includes("pm");

      if (isGreetingOrAdInquiry) {
        await sendStoryAdWelcomeFlow(senderId, source, lead.id, detectedLang);
      } else {
        // Handle conversational inquiries with AI Assistant
        const aiHandled = await handleAiPropertyAssistant(text, senderId, source, undefined, lead.id, detectedLang);
        if (!aiHandled) {
          await sendStoryAdWelcomeFlow(senderId, source, lead.id, detectedLang);
        }
      }
    }
  }
}

async function handleInstagramChange(change: any, entryId?: string) {
  const { field, value } = change;
  if (!value) return;

  const settings = await getSiteSettings();

  // Multi-account infinite loop prevention: Check against all known account IDs
  const knownAccountIds = new Set<string>();
  if (process.env.META_INSTAGRAM_BUSINESS_ID) knownAccountIds.add(process.env.META_INSTAGRAM_BUSINESS_ID);
  if (settings.meta_connected_accounts) {
    for (const acc of settings.meta_connected_accounts) {
      if (acc.instagram_business_id) knownAccountIds.add(acc.instagram_business_id);
      if (acc.page_id) knownAccountIds.add(acc.page_id);
    }
  }

  if (value.from?.id && knownAccountIds.has(value.from.id)) {
    console.log(`[Meta Webhook] Ignoring own comment/reply from known account ID: ${value.from.id}`);
    return;
  }

  // Resolve which connected account owns this event
  const matchedAccount = settings.meta_connected_accounts?.find(
    (a) =>
      (entryId && (a.instagram_business_id === entryId || a.page_id === entryId)) ||
      (value.from?.id && a.instagram_business_id === value.from.id)
  );

  const supabase = createAdminClient() as any;
  let text = "";
  let senderId = "";
  let senderName = "IG User";
  let externalId = value.id;
  let mediaId = value.media?.id || value.media_id || "";

  if (field === "comments") {
    text = `[IG Comment]: ${value.text}`;
    senderId = value.from?.id;
    senderName = value.from?.username || "IG User";
    mediaId = value.media?.id || value.media_id || mediaId;

    const isStory = value.media?.media_product_type === "STORY" || value.media_product_type === "STORY";

    if (!isStory || settings.instagram_story_reply_enabled) {
      // Handle Keyword Automation
      await handleKeywordAutomation(
        value.text,
        externalId,
        "INSTAGRAM",
        mediaId,
        senderId,
        entryId,
        matchedAccount?.id,
      );
    }
  } else if (field === "mentions") {
    text = `[IG Mention]: ${value.text || "Tagged in a post"}`;
    senderId = value.from?.id;
    senderName = value.from?.username || "IG User";
  } else {
    return; // Unsupported field
  }

  if (!senderId) return;

  // 1. Find or Create Lead
  const instagramSidHash = generateBlindIndex(senderId);

  const { data: igIdentityRows, error: igIdentityErr } = await supabase
    .from("identities_v3")
    .select("id, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
    .eq("social_links->>instagram_sid_hash", instagramSidHash)
    .order("created_at", { ascending: true })
    .limit(1);
  if (igIdentityErr) {
    console.error("[Meta Webhook] Error looking up IG identity by SID hash:", igIdentityErr);
  }
  const identity = igIdentityRows?.[0];

  let lead = extractFirstLead(identity);

  // Deduplicate request using Upstash Redis to prevent double leads from Meta Webhook retries
  if (!lead && redis && senderId) {
    const lockKey = `lead_create_lock:${senderId}`;
    const isLocked = await redis.set(lockKey, "1", { nx: true, ex: 5 });
    if (!isLocked) {
      console.warn(`[Meta Webhook] Duplicate Instagram lead creation lock hit for sender ${senderId}. Retrying lookup.`);
      // Wait 1 second and re-query
      await new Promise((r) => setTimeout(r, 1000));
      const { data: retryRows } = await supabase
        .from("identities_v3")
        .select("id, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
        .eq("social_links->>instagram_sid_hash", instagramSidHash)
        .order("created_at", { ascending: true })
        .limit(1);
      const retryLead = extractFirstLead(retryRows?.[0]);
      if (retryLead) {
        lead = retryLead;
      }
    }
  }

  if (!lead) {
    // Check for duplicate Instagram lead by username/name
    if (senderName && !isPlaceholderName(senderName)) {
      const fullNameHash = generateBlindIndex(senderName.toLowerCase().trim());
      const { data: existingIdentityRows } = await supabase
        .from("identities_v3")
        .select("id, social_links, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
        .eq("social_links->>full_name_hash", fullNameHash)
        .eq("role", "LEAD")
        .order("created_at", { ascending: true })
        .limit(1);
      const existingIdentity = existingIdentityRows?.[0];

      const existingLead = extractFirstLead(existingIdentity);
      if (existingIdentity && existingLead) {
        lead = existingLead;

        // Bind the new Instagram SID to the existing identity
        const currentSocialLinks = (existingIdentity.social_links as Record<string, any>) || {};
        const updatedSocialLinks = {
          ...currentSocialLinks,
          instagram_sid_hash: instagramSidHash,
          instagram_sid: encrypt(senderId),
        };

        await supabase
          .from("identities_v3")
          .update({ social_links: updatedSocialLinks })
          .eq("id", existingIdentity.id);
      }
    }
  }

  if (!lead) {
    const { data: tenant } = await supabase
      .from("tenants_v3")
      .select("id")
      .limit(1)
      .single();
    const tenantId = tenant?.id || null;

    // Create Identity
    const encryptedDisplayName = encrypt(senderName);
    const encryptedInstagramSid = encrypt(senderId);

    const { data: newIdentity, error: identityErr } = await supabase
      .from("identities_v3")
      .insert({
        tenant_id: tenantId,
        category: 2, // External
        role: "LEAD",
        display_name: encryptedDisplayName,
        social_links: {
          instagram_sid_hash: instagramSidHash,
          instagram_sid: encryptedInstagramSid,
          full_name_hash: generateBlindIndex(senderName.toLowerCase().trim()),
        },
        is_active: true,
      })
      .select("id")
      .single();

    if (identityErr || !newIdentity) {
      console.error("[Meta Webhook] Error creating IG identity:", identityErr);
      return;
    }

    await supabase.from("identity_secrets_v3").insert({
      identity_id: newIdentity.id,
      full_name_encrypted: encryptedDisplayName,
      updated_at: new Date().toISOString()
    });

    const { data: newLead, error: createError } = await supabase
      .from("crm_leads_v3")
      .insert({
        tenant_id: tenantId,
        identity_id: newIdentity.id,
        status: "ACTIVE",
        stage: "NEW",
        source: "INSTAGRAM",
        assigned_to: matchedAccount?.assigned_agent_id || null,
        utm_data: {
          channel: matchedAccount?.handle || (field === "comments" ? "@vccasset" : "Instagram"),
          account_id: matchedAccount?.id,
          account_name: matchedAccount?.name,
          post_id: mediaId,
          preferences: {
            note: `Auto-captured from IG ${field} (${matchedAccount?.handle || "@vccasset"}).`
          }
        }
      })
      .select("id")
      .single();

    if (createError) {
      console.error(`Error creating IG ${field} lead:`, createError);
      return;
    }
    lead = newLead as { id: string };
  }

  // 2. Save Message
  if (lead && lead.id) {
    await saveOmniMessage({
      lead_id: lead.id,
      source: "INSTAGRAM",
      external_message_id: externalId,
      content: text,
      payload: change,
      direction: "INCOMING",
    });
  }
}

async function handleWhatsAppWebhook(message: any, contact: any) {
  if (message.type !== "text") return; // Support text only for now

  const from = message.from; // Phone number
  const text = message.text.body;
  const name = contact?.profile?.name || `WA: ${from}`;

  const supabase = createAdminClient() as any;

  // 1. Find or Create Lead by Phone
  const phoneHash = generateBlindIndex(from);

  const { data: waIdentityRows, error: waIdentityErr } = await supabase
    .from("identities_v3")
    .select("id, crm_leads_v3!crm_leads_v3_identity_id_fkey(id)")
    .eq("social_links->>phone_hash", phoneHash)
    .order("created_at", { ascending: true })
    .limit(1);
  if (waIdentityErr) {
    console.error("[Meta Webhook] Error looking up WA identity by phone hash:", waIdentityErr);
  }
  const identity = waIdentityRows?.[0];

  let lead = extractFirstLead(identity);

  if (!lead) {
    const { data: tenant } = await supabase
      .from("tenants_v3")
      .select("id")
      .limit(1)
      .single();
    const tenantId = tenant?.id || null;

    // Create Identity
    const encryptedDisplayName = encrypt(name);
    const encryptedPhone = encrypt(from);

    const { data: newIdentity, error: identityErr } = await supabase
      .from("identities_v3")
      .insert({
        tenant_id: tenantId,
        category: 2, // External
        role: "LEAD",
        display_name: encryptedDisplayName,
        phone: encryptedPhone,
        social_links: {
          phone_hash: phoneHash,
          full_name_hash: generateBlindIndex(name),
        },
        is_active: true,
      })
      .select("id")
      .single();

    if (identityErr || !newIdentity) {
      console.error("[Meta Webhook] Error creating WA identity:", identityErr);
      return;
    }

    await supabase.from("identity_secrets_v3").insert({
      identity_id: newIdentity.id,
      full_name_encrypted: encryptedDisplayName,
      updated_at: new Date().toISOString()
    });

    const { data: newLead, error: createError } = await supabase
      .from("crm_leads_v3")
      .insert({
        tenant_id: tenantId,
        identity_id: newIdentity.id,
        status: "ACTIVE",
        stage: "NEW",
        source: "WHATSAPP",
        utm_data: {
          preferences: {
            note: "Auto-captured from WhatsApp Webhook"
          }
        }
      })
      .select("id")
      .single();

    if (createError) {
      console.error("Error creating WA auto-lead:", createError);
      return;
    }
    lead = newLead as { id: string };
  }

  // 2. Log Message
  if (lead && lead.id) {
    await saveOmniMessage({
      lead_id: lead.id,
      source: "WHATSAPP",
      external_message_id: message.id,
      content: text,
      payload: message,
      direction: "INCOMING",
    });
  }
}

/**
 * Helper function to replace all smart tags in a template
 */
function htmlToPlainText(html: string): string {
  if (!html) return "";
  let text = html;
  text = text.replace(/<h[1-6][^>]*>/gi, "\n");
  text = text.replace(/<\/h[1-6]>/gi, "\n");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<li[^>]*>/gi, "\n- ");
  text = text.replace(/<\/li>/gi, "");
  text = text.replace(/<p[^>]*>/gi, "");
  text = text.replace(/<\/p>/gi, "\n");
  text = text.replace(/<div[^>]*>/gi, "");
  text = text.replace(/<\/div>/gi, "\n");
  text = text.replace(/<[^>]*>/g, "");
  text = text.replace(/&amp;/g, "&")
             .replace(/&lt;/g, "<")
             .replace(/&gt;/g, ">")
             .replace(/&quot;/g, '"')
             .replace(/&#039;/g, "'")
             .replace(/&nbsp;/g, " ");
  return text.split("\n")
             .map(line => line.trim())
             .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
             .join("\n").trim();
}

function replaceTemplateTags(text: string, propertyData: any, dynamicValues: any, lang: "th" | "en" | "cn" | "ru" = "th") {
  if (!text) return "";
  let rendered = text;

  // ล้างอีโมจินำหน้าพร้อมตัวอักษรซ่อน/BOM/Spaces ที่อยู่ติดกับอีโมจิออกทั้งหมด เพื่อป้องกันปัญหาถอดรหัสกลายเป็นเครื่องหมายคำถาม
  rendered = rendered.replace(/[💰🔑💵💸🔥][\s\u200B-\u200D\uFEFF]*{{price_tag}}/g, "{{price_tag}}");  const {
    priceTag,
    priceText,
    originalPriceText,
    salePrice,
    rentPrice,
    originalSalePrice,
    originalRentPrice,
    detailsSummary,
    amenities,
    nearbyPlaces,
    nearbyTransits,
    link,
    primaryAgent,
    projectName,
  } = dynamicValues;

  const PROPERTY_TYPE_LABELS: Record<string, Record<string, string>> = {
    th: {
      CONDO: "คอนโด",
      HOUSE: "บ้านเดี่ยว",
      TOWNHOME: "ทาวน์โฮม",
      TOWNHOUSE: "ทาวน์เฮ้าส์",
      LAND: "ที่ดิน",
      COMMERCIAL_BUILDING: "อาคารพาณิชย์",
      COMMERCIAL: "อาคารพาณิชย์",
      OFFICE_BUILDING: "ออฟฟิศ",
      OFFICE: "ออฟฟิศ",
      WAREHOUSE: "โกดัง",
      VILLA: "วิลล่า",
      POOL_VILLA: "พูลวิลล่า",
      OTHER: "อื่นๆ"
    },
    en: {
      CONDO: "Condo",
      HOUSE: "House",
      TOWNHOME: "Townhome",
      TOWNHOUSE: "Townhouse",
      LAND: "Land",
      COMMERCIAL_BUILDING: "Commercial Building",
      COMMERCIAL: "Commercial",
      OFFICE_BUILDING: "Office Building",
      OFFICE: "Office",
      WAREHOUSE: "Warehouse",
      VILLA: "Villa",
      POOL_VILLA: "Pool Villa",
      OTHER: "Other"
    },
    cn: {
      CONDO: "公寓",
      HOUSE: "独栋别墅",
      TOWNHOME: "联排别墅",
      TOWNHOUSE: "联排别墅",
      LAND: "土地",
      COMMERCIAL_BUILDING: "商铺",
      COMMERCIAL: "商用楼",
      OFFICE_BUILDING: "写字楼",
      OFFICE: "办公室",
      WAREHOUSE: "仓库",
      VILLA: "别墅",
      POOL_VILLA: "带泳池别墅",
      OTHER: "其他"
    },
    ru: {
      CONDO: "Кондо",
      HOUSE: "Дом",
      TOWNHOME: "Таунхаус",
      TOWNHOUSE: "Таунхаус",
      LAND: "Земля",
      COMMERCIAL_BUILDING: "Коммерческая недвижимость",
      COMMERCIAL: "Коммерция",
      OFFICE_BUILDING: "Офисное здание",
      OFFICE: "Офис",
      WAREHOUSE: "Склад",
      VILLA: "Вилла",
      POOL_VILLA: "Вилла с бассейном",
      OTHER: "Другое"
    },
  };

  const LISTING_TYPE_LABELS: Record<string, Record<string, string>> = {
    th: { SALE: "ขาย", RENT: "ให้เช่า", SALE_AND_RENT: "ขาย/เช่า" },
    en: { SALE: "Sale", RENT: "Rent", SALE_AND_RENT: "Sale/Rent" },
    cn: { SALE: "出售", RENT: "出租", SALE_AND_RENT: "出售/出租" },
    ru: { SALE: "Продажа", RENT: "Аренда", SALE_AND_RENT: "Продажа/Аренда" },
  };

  const tDescriptionRaw = (lang === "th" ? propertyData.description : propertyData[`description_${lang}`]) || propertyData.description || "";
  const tDescription = htmlToPlainText(tDescriptionRaw);

  const tPropertyType = propertyData.property_type
    ? PROPERTY_TYPE_LABELS[lang]?.[propertyData.property_type] || propertyData.property_type
    : "";

  const tListingType = propertyData.listing_type
    ? LISTING_TYPE_LABELS[lang]?.[propertyData.listing_type] || propertyData.listing_type
    : "";

  const tVerified = propertyData.verified
    ? (lang === "th"
      ? "✅ ตรวจสอบแล้ว"
      : lang === "cn"
        ? "✅ 已验证"
        : lang === "ru"
          ? "✅ Проверено"
          : "✅ Verified")
    : "";

  const tExclusive = propertyData.is_exclusive
    ? (lang === "th"
      ? "🌟 Exclusive"
      : lang === "cn"
        ? "🌟 独家"
        : lang === "ru"
          ? "🌟 Эксклюзив"
          : "🌟 Exclusive")
    : "";

  const tDistrict = (lang === "th" ? propertyData.district : propertyData[`district_${lang}`]) || propertyData.district || "";
  const tProvinceName = getProvinceName(propertyData.province || "", lang);

  const cleanForHashtag = (str: string | null | undefined): string => {
    if (!str || str === "-") return "";
    return str.toString().replace(/[\s,()\-./]/g, "");
  };

  const tPropertyTypeClean = cleanForHashtag(tPropertyType);
  const tListingTypeClean = cleanForHashtag(tListingType);
  const tPopularAreaVal = (lang === "th" ? propertyData.popular_area : propertyData[`popular_area_${lang}`]) || propertyData.popular_area || "";
  const tPopularAreaClean = cleanForHashtag(tPopularAreaVal);
  const tDistrictClean = cleanForHashtag(tDistrict);
  const tProvinceClean = cleanForHashtag(tProvinceName);
  const tLocationClean = cleanForHashtag(tPopularAreaVal || tDistrict || tProvinceName);
  const tTransitClean = cleanForHashtag(propertyData.transit_station_name);

  const resultText = rendered
    .replace(/{{title}}/g, (lang === "th" ? propertyData.title : propertyData[`title_${lang}`]) || propertyData.title || "")
    .replace(/{{description}}/g, tDescription)
    .replace(/{{price}}/g, priceText)
    .replace(/{{original}}/g, originalPriceText)
    .replace(/{{original_price}}/g, originalPriceText)
    .replace(/{{sale_price}}/g, salePrice)
    .replace(/{{rent_price}}/g, rentPrice)
    .replace(/{{rental_price}}/g, rentPrice)
    .replace(/{{original_sale_price}}/g, originalSalePrice)
    .replace(/{{original_rent_price}}/g, originalRentPrice)
    .replace(/{{original_rental_price}}/g, originalRentPrice)
    .replace(/{{bedrooms}}/g, propertyData.bedrooms?.toString() || "-")
    .replace(/{{bathrooms}}/g, propertyData.bathrooms?.toString() || "-")
    .replace(/{{size_sqm}}/g, propertyData.size_sqm?.toString() || "-")
    .replace(/{{land_size}}/g, propertyData.land_size_sqwah?.toString() || "-")
    .replace(/{{land_size_sqwah}}/g, propertyData.land_size_sqwah?.toString() || "-")
    .replace(/{{parking}}/g, propertyData.parking_slots?.toString() || "-")
    .replace(/{{parking_slots}}/g, propertyData.parking_slots?.toString() || "-")
    .replace(/{{office_capacity}}/g, propertyData.office_capacity || "-")
    .replace(/{{halls}}/g, propertyData.halls?.toString() || "-")
    .replace(/{{maid_rooms}}/g, propertyData.maid_rooms?.toString() || "-")
    .replace(/{{floor}}/g, propertyData.floor?.toString() || "-")
    .replace(/{{property_type}}/g, tPropertyType)
    .replace(/{{listing_type}}/g, tListingType)
    .replace(/{{property_type_clean}}/g, tPropertyTypeClean)
    .replace(/{{listing_type_clean}}/g, tListingTypeClean)
    .replace(/{{popular_area_clean}}/g, tPopularAreaClean)
    .replace(/{{district_clean}}/g, tDistrictClean)
    .replace(/{{province_clean}}/g, tProvinceClean)
    .replace(/{{location_clean}}/g, tLocationClean)
    .replace(/{{transit_clean}}/g, tTransitClean)
    .replace(
      /{{location}}/g,
      (() => {
        const tPopularArea = getLocaleValue(propertyData, "popular_area", lang);
        const tProvince = getProvinceName(propertyData.province || "", lang);
        return [tPopularArea, tProvince].filter(Boolean).join(lang === "th" ? " " : ", ");
      })()
    )
    .replace(/{{popular_area}}/g, tPopularAreaVal || "-")
    .replace(/{{district}}/g, tDistrict)
    .replace(/{{province}}/g, tProvinceName)
    .replace(/{{amenities}}/g, amenities)
    .replace(/{{nearby_places}}/g, nearbyPlaces)
    .replace(/{{near_transit}}/g, nearbyTransits)
    .replace(
      /{{transit}}/g,
      propertyData.transit_station_name
        ? `${propertyData.transit_station_name} (${propertyData.transit_distance_meters || 0} ม.)`
        : "-",
    )
    .replace(/{{verified}}/g, tVerified)
    .replace(/{{exclusive}}/g, tExclusive)
    .replace(/{{google_maps}}/g, propertyData.google_maps_link || (propertyData.address_info as any)?.maps_link || "")
    .replace(/{{link}}/g, link)
    .replace(/{{price_tag}}/g, priceTag)
    .replace(/{{details}}/g, detailsSummary)
    .replace(/{{agent_name}}/g, primaryAgent?.nickname || primaryAgent?.full_name || "")
    .replace(/{{agent_phone}}/g, primaryAgent?.phone || "")
    .replace(/{{agent_line}}/g, primaryAgent?.line_id || "")
    .replace(/{{agent_whatsapp}}/g, primaryAgent?.whatsapp || "")
    .replace(/{{agent_wechat}}/g, primaryAgent?.wechat || "")
    .replace(/{{project_name}}/g, projectName || "");

  let cleanResult = resultText.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  // ลบเครื่องหมายคำถามที่อาจแฝงมาเนื่องจากอักขระพิเศษถอดรหัสไม่สมบูรณ์
  cleanResult = cleanResult.replace(/\?\s*([💰🔑💵💸🔥🔴🟢🔵🟡🏷️🔄📢🏠🏡✨⚡⭐🌟📌📍👇])/g, "$1");
  cleanResult = cleanResult.replace(/\?\s*(\[.*?\])/g, "$1");
  cleanResult = cleanResult.replace(/\?\s*([a-zA-Z0-9\u0e00-\u0e7f]+)\s*:/g, "$1:");
  cleanResult = cleanResult.replace(/\?\s*(เช่า|ขาย|Rent|Sale|เช่า\/ขาย|Rent\/Sale|Price|ราคา)/gi, "$1");
  return cleanResult;
}

/**
 * Detect language of a given text (Thai, Chinese, or English)
 */
function detectLanguage(text: string): "th" | "en" | "cn" | "ru" {
  if (/[ก-ฮ]/.test(text)) return "th";
  if (/[\u4e00-\u9fa5]/.test(text)) return "cn";
  if (/[а-яА-Я]/.test(text)) return "ru";
  return "en";
}

/**
 * Handle Keyword-based Automation (Comment-to-DM)
 */
async function handleKeywordAutomation(
  text: string,
  commentId: string,
  platform: MetaPlatform,
  postId?: string,
  senderId?: string,
  entryId?: string,
  targetAccountId?: string,
  skipFollowGate = false,
): Promise<boolean> {
  if (!text || !commentId) return false;

  // Deduplicate request using Upstash Redis to prevent double sends from Meta Webhook retries
  if (redis) {
    const redisKey = `meta_webhook_dedup:${commentId}`;
    const isLocked = await redis.set(redisKey, "1", { nx: true, ex: 10 }); // Lock for 10 seconds
    if (!isLocked) {
      console.warn(`[Meta Webhook] Duplicate request detected for comment ${commentId}. Ignoring.`);
      return false;
    }
  }

  // 1. Fetch dynamic keywords from DB
  const settings = await getSiteSettings();
  const automationKeywords = settings.social_automation_keywords || [];

  if (automationKeywords.length === 0) return false;

  const lowerText = text.toLowerCase();

  // 2. Find matching keyword (respects linked_post_id and account_id with priority)
  const candidateKeywords = automationKeywords.filter(
    (k: SocialKeyword) =>
      k.enabled !== false &&
      lowerText.includes(k.keyword.toLowerCase()) &&
      (!k.linked_post_id || k.linked_post_id === postId) &&
      (!k.account_id || k.account_id === "ALL" || (targetAccountId && k.account_id === targetAccountId))
  );

  if (candidateKeywords.length === 0) return false;

  // Prioritize account-specific keywords over generic "ALL" accounts
  candidateKeywords.sort((a, b) => {
    const aSpecific = a.account_id && a.account_id !== "ALL" ? 1 : 0;
    const bSpecific = b.account_id && b.account_id !== "ALL" ? 1 : 0;
    return bSpecific - aSpecific;
  });

  const match = candidateKeywords[0];

  const targetOptions = {
    accountId: targetAccountId,
    instagramBusinessId: entryId,
  };

  console.log(
    `🤖 Dynamic keyword matched in ${platform} comment: "${text}" matches "${match.keyword}" (account: ${targetAccountId || "ALL"})`,
  );

  const isDirectDM = !postId || skipFollowGate;
  
  // Smart Language Detection:
  // 1. Check customer's comment / text patterns (Thai, Chinese, Russian, English)
  // 2. Fall back to Keyword Rule's explicit language
  // 3. Fall back to DM content language
  let lang = match.language;
  if (text) {
    if (/[ก-ฮ]/.test(text)) {
      lang = "th";
    } else if (/[\u4e00-\u9fa5]/.test(text)) {
      lang = "cn";
    } else if (/[а-яА-Я]/.test(text)) {
      lang = "ru";
    } else if (/[a-zA-Z]{3,}/.test(text) && (!lang || lang === "th")) {
      lang = "en";
    }
  }
  if (!lang) {
    lang = detectLanguage(match.dm_content || "") || "th";
  }

  // Persist detected language for sender in Redis (30 days) so subsequent actions remember it
  if (senderId && lang) {
    await safeRedisSet(`user_preferred_lang:${senderId}`, lang, 86400 * 30);
  }

  // 1.1 Same-Post Anti-Spam & Dedup Protection (กันลูกค้าพิมซ้ำโพสต์เดิม)
  if (redis && senderId && postId && !isDirectDM) {
    // A. Rapid comment spam protection (< 3 minutes)
    const rapidPostCommentKey = `user_post_rapid:${senderId}:${postId}`;
    const isRapid = !(await redis.set(rapidPostCommentKey, "1", { nx: true, ex: 180 }));
    if (isRapid) {
      console.log(`[Meta Webhook] Rapid duplicate comment from sender ${senderId} on post ${postId} within 3m. Skipping to avoid spam.`);
      return true;
    }

    // B. If user already received the full details for this post in the last 24h:
    const postDmSentKey = `user_post_dm_sent:${senderId}:${postId}`;
    const alreadySent = await redis.get(postDmSentKey);
    if (alreadySent) {
      console.log(`[Meta Webhook] Sender ${senderId} already received DM for post ${postId}. Throttling re-send.`);

      // Send a gentle, helpful reminder instead of re-blasting the entire property brochure/Follow Gate
      const followUpCooldownKey = `user_post_followup_cooldown:${senderId}:${postId}`;
      const canFollowUp = await redis.set(followUpCooldownKey, "1", { nx: true, ex: 1800 }); // Cooldown 30 mins
      if (canFollowUp) {
        const isEnglish = (lang || "th") === "en";
        const followUpMsg = isEnglish
          ? "We've already sent the property details earlier in this chat! ✨ Please scroll up to view, or let us know if you have any questions or would like to schedule a viewing 😊"
          : "แอดมินได้ส่งรายละเอียดโครงการนี้ให้ในแชตนี้แล้วน้า เลื่อนดูข้อความด้านบนได้เลยครับ 😊 หรือหากสนใจนัดชมห้องจริง/ต้องการข้อมูลเพิ่มเติม พิมพ์บอกแอดมินในนี้ได้เลยนะครับ ✨";

        const followUpButtons: SocialButton[] = [
          {
            title: (isEnglish ? "📅 Book Viewing" : "📅 นัดดูห้องจริง").slice(0, 20),
            type: "postback",
            payload: "BOOK_VIEWING",
          },
          {
            title: (isEnglish ? "💬 Chat with Agent" : "💬 คุยกับแอดมิน").slice(0, 20),
            type: "postback",
            payload: "AGENT_CHAT",
          },
        ];

        await sendMetaMessage(senderId, followUpMsg, platform, followUpButtons, targetOptions);
      }
      return true;
    }
  }

  // 1.2 Direct DM Anti-Spam & Keyword Cooldown (กันลูกค้าพิม keyword ซ้ำใน DM โดยไม่ได้มาจากโพสต์ไหน)
  if (redis && senderId && isDirectDM) {
    // A. Rapid Direct DM keyword spam protection (< 30 seconds)
    const rapidDmKey = `user_dm_keyword_rapid:${senderId}`;
    const isRapidDm = !(await redis.set(rapidDmKey, "1", { nx: true, ex: 30 }));
    if (isRapidDm) {
      console.log(`[Meta Webhook] Rapid duplicate keyword from sender ${senderId} in Direct DM within 30s. Skipping to avoid spam.`);
      return true;
    }

    // B. If user already triggered this exact keyword in Direct DM recently (cooldown 10 minutes)
    const keywordDedupKey = `user_dm_keyword_sent:${senderId}:${match.keyword}`;
    const alreadySentKeyword = await redis.get(keywordDedupKey);
    if (alreadySentKeyword) {
      console.log(`[Meta Webhook] Sender ${senderId} already received response for keyword "${match.keyword}" in Direct DM within 10m. Skipping duplicate.`);
      return true;
    }

    // Mark keyword as sent for this user in Direct DM (10 minutes cooldown)
    await redis.set(keywordDedupKey, "1", { ex: 600 });
  }

  // 2.1 Follow Gate Check
  if (settings.follow_gate_enabled && !skipFollowGate && platform === "INSTAGRAM" && senderId) {
    const { getActiveToken } = await import("@/lib/meta");
    const tokenToUse = await getActiveToken(targetOptions);
    if (tokenToUse) {
      const isFollowing = await checkInstagramFollows(senderId, tokenToUse);
      if (!isFollowing) {
        // Resolve account details for handle and profile link
        const connectedAccounts = settings.meta_connected_accounts || [];
        const currentAccount = connectedAccounts.find(
          (a) => a.id === targetAccountId || (entryId && (a.instagram_business_id === entryId || a.page_id === entryId))
        );
        const igHandle = currentAccount?.handle || (currentAccount?.instagram_username ? `@${currentAccount.instagram_username}` : "@hunter.vcc");
        const cleanUsername = igHandle.replace(/[@\s]/g, "");
        const profileUrl = cleanUsername ? `https://instagram.com/${cleanUsername}` : "https://instagram.com";

        const isEnglish = lang === "en";

        const defaultPrompt = isEnglish
          ? (postId
              ? `Thanks for your interest! ✨ To receive full property details, please follow our profile ${igHandle} first, then tap "Followed" below! 💕`
              : `Thanks for messaging us! ✨ To receive our exclusive property listings and deals, please follow our profile ${igHandle} first, then tap "Followed" below! 💕`)
          : (postId
              ? `ขอบคุณที่สนใจน้า ✨ เพื่อรับรายละเอียดห้องและราคาพิเศษ รบกวนกดติดตามโปรไฟล์ ${igHandle} ก่อนน้า แล้วกดปุ่ม "ฟอลแล้ว" ด้านล่างได้เลยครับ 💕`
              : `ขอบคุณที่ทักแชตมาน้า ✨ เพื่อรับข้อมูลโครงการแนะนำและสิทธิพิเศษ รบกวนกดติดตามโปรไฟล์ ${igHandle} ก่อนน้า แล้วกดปุ่ม "ฟอลแล้ว" ด้านล่างได้เลยครับ 💕`);
        const customPrompt = (isEnglish ? settings.follow_gate_message_en : settings.follow_gate_message)?.trim();
        const followPrompt = (customPrompt || defaultPrompt).replace(/{{handle}}/g, igHandle);

        const rawBtnProfileTitle = isEnglish
          ? (settings.follow_gate_btn_profile_en || "👉 View Profile")
          : (settings.follow_gate_btn_profile || "👉 ไปที่หน้าโปรไฟล์");
        const rawBtnCheckTitle = isEnglish
          ? (settings.follow_gate_btn_check_en || "✅ Followed (Get Info)")
          : (settings.follow_gate_btn_check || "✅ ฟอลแล้ว (รับข้อมูล)");

        // Defensive clamp to max 20 chars (Meta Graph API limit)
        const btnProfileTitle = (rawBtnProfileTitle || "").trim().slice(0, 20) || (isEnglish ? "👉 View Profile" : "👉 ไปที่หน้าโปรไฟล์");
        const btnCheckTitle = (rawBtnCheckTitle || "").trim().slice(0, 20) || (isEnglish ? "✅ Followed" : "✅ ฟอลแล้ว");

        const followButtons: SocialButton[] = [
          {
            title: btnProfileTitle,
            type: "web_url",
            url: profileUrl,
          },
          {
            title: btnCheckTitle,
            type: "postback",
            payload: "CHECK_FOLLOW_GATE",
          },
        ];

        // Store pending request in Redis (24 hours TTL) for instant auto-resume
        if (redis) {
          const followGateKey = `follow_gate_pending:${senderId}`;
          await redis.set(
            followGateKey,
            JSON.stringify({
              keyword: match.keyword,
              commentId,
              postId,
              targetAccountId,
              entryId,
              language: lang,
              igHandle,
              profileUrl,
            }),
            { ex: 86400 } // 24 hours matching Meta messaging window
          );
        }

        if (isDirectDM) {
          await sendMetaMessage(senderId, followPrompt, platform, followButtons, targetOptions);
        } else {
          await sendPrivateReply(commentId, followPrompt, platform, undefined, undefined, followButtons, targetOptions);
          // Public Comment Notice to prompt the user to check their DMs (throttled to 1 per user per post per 24h)
          let canPublicReply = true;
          if (redis && senderId && postId) {
            const publicReplyKey = `user_post_public_reply:${senderId}:${postId}`;
            const lockAcquired = await redis.set(publicReplyKey, "1", { nx: true, ex: 86400 });
            if (!lockAcquired) {
              canPublicReply = false;
              console.log(`[Meta Webhook] Follow Gate public notice already posted for sender ${senderId} on post ${postId}. Skipping duplicate comment reply.`);
            }
          }

          if (canPublicReply) {
            const defaultPublicNotice = isEnglish
              ? `Sent you a DM! Please follow ${igHandle} and check your Inbox 📩✨`
              : `ส่งข้อมูลให้ทาง DM แล้วน้า ฝากกดติดตาม ${igHandle} แล้วเช็ก Inbox ได้เลยครับ 😊📩`;
            const customPublicNotice = (isEnglish ? settings.follow_gate_public_reply_en : settings.follow_gate_public_reply)?.trim();
            const publicNotice = (customPublicNotice || defaultPublicNotice).replace(/{{handle}}/g, igHandle);
            await replyToMetaComment(commentId, publicNotice, platform, targetOptions).catch((err) =>
              console.warn("[Meta Webhook] Follow Gate public comment reply error:", err)
            );
          }
        }
        return true;
      }
    }
  }

  // 2.2 Lead Capture Gate Check
  if (settings.lead_capture_gate_enabled && senderId) {
    const supabase = createAdminClient() as any;
    const senderIdHash = generateBlindIndex(senderId);
    const idField = platform === "FACEBOOK" ? "facebook_psid_hash" : "instagram_sid_hash";

    const { data: identity } = await supabase
      .from("identities_v3")
      .select("id, email, phone")
      .eq(`social_links->>${idField}`, senderIdHash)
      .maybeSingle();

    const hasContactInfo = !!(identity?.email || identity?.phone);

    if (!hasContactInfo && redis) {
      const pendingKey = `lead_capture_pending:${senderId}`;
      const isPending = await redis.get(pendingKey);

      if (!isPending) {
        await redis.set(pendingKey, JSON.stringify({ keyword: match.keyword, commentId, postId }), { ex: 300 });
        const promptText = lang === "th"
          ? "กรุณาพิมพ์อีเมลหรือเบอร์โทรศัพท์ของคุณเพื่อรับสิทธิ์ดูรายละเอียดโครงการค่ะ 😊"
          : "Please reply with your email or phone number to receive the property details! 😊";
        if (isDirectDM) {
          await sendMetaMessage(senderId, promptText, platform, undefined, targetOptions);
        } else {
          await sendPrivateReply(commentId, promptText, platform, undefined, undefined, undefined, targetOptions);
        }
        return true;
      }
    }
  }

  // 3. Property Lookup (Optional - only if we have a postId)
  let propertyData: any = null;
  let priceText = "";
  let detailsSummary = "";
  let projectName = "";

  if (postId) {
    propertyData = await lookupPropertyByPostId(postId);
    if (propertyData?.id && senderId) {
      await safeRedisSet(`lead_recent_property:${senderId}`, propertyData.id, 86400 * 7);
    }
  }

  // 4. Prepare Message Content
  let dmContent = (match.dm_content || "").replace(/[\u200B-\u200D\uFEFF]/g, "");
  let publicReply = (match.public_reply || "").replace(/[\u200B-\u200D\uFEFF]/g, "");
  
  if (match.public_replies && match.public_replies.length > 0) {
    const validReplies = match.public_replies.filter(Boolean);
    if (validReplies.length > 0) {
      const picked = validReplies[Math.floor(Math.random() * validReplies.length)];
      publicReply = (picked || "").replace(/[\u200B-\u200D\uFEFF]/g, "");
    }
  }

  if (propertyData) {
    // 3.1 Check if property is sold / rented (Sold/Rented Fallback)
    const isSoldOrRented =
      propertyData.status === "SOLD" ||
      propertyData.status === "RENTED" ||
      propertyData.is_available === false;

    if (isSoldOrRented) {
      const soldNotice = lang === "th"
        ? "ห้องนี้มีผู้ทำสัญญาเช่า/ซื้อเรียบร้อยแล้วค่ะ ✨ แต่เรายังมีห้องว่างตำแหน่งสวยในโครงการเดียวกันหรือทำเลใกล้เคียง แอดมินขอแนะนำห้องด้านล่างนี้นะคะ 👇"
        : "This property has been rented/sold! ✨ However, we have other available units in the same project/location below for you 👇";

      const dynamicStoryButtons = getStoryAdButtons(lang);
      if (isDirectDM && senderId) {
        await sendMetaMessage(senderId, soldNotice, platform, dynamicStoryButtons);
        await sendAlternativePropertiesCarousel(senderId, platform, propertyData.project_id, propertyData.id, lang);
      } else {
        await sendPrivateReply(commentId, soldNotice, platform, undefined, undefined, dynamicStoryButtons);
        if (senderId) {
          await sendAlternativePropertiesCarousel(senderId, platform, propertyData.project_id, propertyData.id, lang);
        }
      }
      return true;
    }

    // Price logic
    const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : lang === "ru" ? "Продажа" : "售价";
    const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : lang === "ru" ? "Аренда" : "租金";
    const tBaht = lang === "th" ? "บาท" : lang === "en" ? "THB" : lang === "ru" ? "ТНВ" : "泰铢";
    const tPerMonth = lang === "th" ? "/เดือน" : lang === "en" ? "/mo" : lang === "ru" ? "/мес" : "/月";

    priceText = "";
    if (propertyData.listing_type === "SALE_AND_RENT") {
      const parts = [];
      if (propertyData.price) parts.push(`${tSale} ${propertyData.price.toLocaleString()} ${tBaht}`);
      if (propertyData.rental_price) parts.push(`${tRent} ${propertyData.rental_price.toLocaleString()} ${tBaht}${tPerMonth}`);
      priceText = parts.join(" | ");
    } else if (propertyData.listing_type === "RENT") {
      priceText = propertyData.rental_price ? `${propertyData.rental_price.toLocaleString()} ${tBaht}${tPerMonth}` : "";
    } else {
      priceText = propertyData.price ? `${propertyData.price.toLocaleString()} ${tBaht}` : "";
    }

    let originalPriceText = "";
    if (propertyData.listing_type === "SALE_AND_RENT") {
      const parts = [];
      if (propertyData.original_price) parts.push(`${tSale} ${propertyData.original_price.toLocaleString()} ${tBaht}`);
      if (propertyData.original_rental_price) parts.push(`${tRent} ${propertyData.original_rental_price.toLocaleString()} ${tBaht}${tPerMonth}`);
      originalPriceText = parts.join(" | ");
    } else if (propertyData.listing_type === "RENT") {
      originalPriceText = propertyData.original_rental_price ? `${propertyData.original_rental_price.toLocaleString()} ${tBaht}${tPerMonth}` : "";
    } else {
      originalPriceText = propertyData.original_price ? `${propertyData.original_price.toLocaleString()} ${tBaht}` : "";
    }

    const salePrice = propertyData.price ? `${propertyData.price.toLocaleString()} ${tBaht}` : "";
    const rentPrice = propertyData.rental_price ? `${propertyData.rental_price.toLocaleString()} ${tBaht}${tPerMonth}` : "";
    const originalSalePrice = propertyData.original_price ? `${propertyData.original_price.toLocaleString()} ${tBaht}` : "";
    const originalRentPrice = propertyData.original_rental_price ? `${propertyData.original_rental_price.toLocaleString()} ${tBaht}${tPerMonth}` : "";

    // Magic price tag
    let priceTag = "";
    const formatSale = (price: number, original?: number) => {
      if (original && original > price) {
        return "💰 " + (lang === "th"
          ? "ลดพิเศษ! " + price.toLocaleString() + " บาท (จาก " + original.toLocaleString() + " ฿)"
          : lang === "en"
            ? "Hot Deal! " + price.toLocaleString() + " THB (Was " + original.toLocaleString() + " ฿)"
            : lang === "ru"
              ? "Горячее предложение! " + price.toLocaleString() + " THB (Было " + original.toLocaleString() + " ฿)"
              : "特价! " + price.toLocaleString() + " 泰铢 (原价 " + original.toLocaleString() + " ฿)");
      }
      return `💰 ${tSale}: ${price.toLocaleString()} ${tBaht}`;
    };
    const formatRent = (price: number, original?: number) => {
      if (original && original > price) {
        return "💸 " + (lang === "th"
          ? "ดีลดลดดี! เช่า " + price.toLocaleString() + " บาท/เดือน (จาก " + original.toLocaleString() + " ฿)"
          : lang === "en"
            ? "Great Deal! Rent " + price.toLocaleString() + " THB/mo (Was " + original.toLocaleString() + " ฿)"
            : lang === "ru"
              ? "Отличное предложение! Аренда " + price.toLocaleString() + " THB/mo (Было " + original.toLocaleString() + " ฿)"
              : "优选! 租金 " + price.toLocaleString() + " 泰铢/月 (原价 " + original.toLocaleString() + " ฿)");
      }
      return `💸 ${tRent}: ${price.toLocaleString()} ${tBaht}${tPerMonth}`;
    };

    // Smart Price Detection (Matches social.ts)
    const actualPrice = propertyData.price || (propertyData.price_per_sqm || 0) * (propertyData.size_sqm || 0);
    const actualRentPrice = propertyData.rental_price || (propertyData.rent_price_per_sqm || 0) * (propertyData.size_sqm || 0);

    if (propertyData.listing_type === "SALE_AND_RENT") {
      const parts = [];
      if (actualPrice) parts.push(formatSale(actualPrice, propertyData.original_price || undefined));
      if (actualRentPrice) parts.push(formatRent(actualRentPrice, propertyData.original_rental_price || undefined));
      priceTag = parts.length > 0 ? parts.join("\n") : (lang === "th" ? "ติดต่อสอบถามราคา" : lang === "ru" ? "Цена по запросу" : "Contact for Price");
    } else if (propertyData.listing_type === "RENT") {
      const finalPrice = actualRentPrice || actualPrice;
      priceTag = finalPrice 
        ? formatRent(finalPrice, propertyData.original_rental_price || undefined) 
        : (lang === "th" ? "ติดต่อสอบถามราคาเช่า" : lang === "ru" ? "Цена аренды по запросу" : "Contact for Rent");
    } else {
      const finalPrice = actualPrice || actualRentPrice;
      priceTag = finalPrice 
        ? formatSale(finalPrice, propertyData.original_price || undefined) 
        : (lang === "th" ? "ติดต่อสอบถามราคาขาย" : lang === "ru" ? "Цена продажи по запросу" : "Contact for Sale");
    }

    const link = `${getPublicSiteUrl()}/properties/${propertyData.slug || propertyData.id}`;
    const primaryAgent = propertyData.property_agents?.[0]?.profiles;

    const amenities = (propertyData as any).property_features?.map((f: any) => `- ${f.features?.name}`).filter(Boolean).join("\n") || "-";
    const nearbyPlaces = (propertyData.nearby_places as any[])?.map((p: any) => `- ${p.name} (${p.distance || ""})`).slice(0, 5).join("\n") || "-";
    const nearbyTransits = (propertyData.nearby_transits as any[])?.map((p: any) => `- ${p.name} (${p.distance || ""})`).join("\n") || "-";

    detailsSummary = [
      propertyData.bedrooms ? (lang === "th" ? `${propertyData.bedrooms} ห้องนอน` : lang === "en" ? `${propertyData.bedrooms} Bed` : lang === "ru" ? `${propertyData.bedrooms} Спальни` : `${propertyData.bedrooms} 卧室`) : null,
      propertyData.bathrooms ? (lang === "th" ? `${propertyData.bathrooms} ห้องน้ำ` : lang === "en" ? `${propertyData.bathrooms} Bath` : lang === "ru" ? `${propertyData.bathrooms} Ванные` : `${propertyData.bathrooms} 浴室`) : null,
      propertyData.size_sqm ? `${propertyData.size_sqm} ${lang === "th" ? "ตร.ม." : lang === "en" ? "sq.m." : lang === "cn" ? "平米" : lang === "ru" ? "кв.м." : "Sq.m."}` : null,
      propertyData.land_size_sqwah
        ? lang === "th"
          ? `${propertyData.land_size_sqwah} ตร.ว.`
          : lang === "en"
            ? `${propertyData.land_size_sqwah} sq.wah`
            : lang === "cn"
              ? `${propertyData.land_size_sqwah} 哇`
              : lang === "ru"
                ? `${propertyData.land_size_sqwah} кв.ва`
                : `${propertyData.land_size_sqwah} Sq.wah`
        : null,
      propertyData.floor ? (lang === "th" ? `ชั้น ${propertyData.floor}` : lang === "en" ? `Floor ${propertyData.floor}` : lang === "ru" ? `${propertyData.floor} этаж` : `${propertyData.floor} 层`) : null,
      propertyData.parking_slots
        ? lang === "th"
          ? `${propertyData.parking_slots} ที่จอดรถ`
          : lang === "en"
            ? `${propertyData.parking_slots} Parking`
            : lang === "ru"
              ? `${propertyData.parking_slots} Парковка`
              : `${propertyData.parking_slots} 车位`
        : null,
      propertyData.office_capacity
        ? lang === "th"
          ? `ความจุ ${propertyData.office_capacity} คน`
          : lang === "en"
            ? `Capacity ${propertyData.office_capacity} Pax`
            : lang === "ru"
              ? `Вместимость ${propertyData.office_capacity} чел.`
              : `容量 ${propertyData.office_capacity} คน`
        : null,
      propertyData.halls
        ? lang === "th"
          ? `${propertyData.halls} ห้องโถง`
          : lang === "en"
            ? `${propertyData.halls} Hall`
            : lang === "ru"
              ? `${propertyData.halls} Холл`
              : `${propertyData.halls} 大厅`
        : null,
      propertyData.maid_rooms
        ? lang === "th"
          ? `${propertyData.maid_rooms} ห้องแม่บ้าน`
          : lang === "en"
            ? `${propertyData.maid_rooms} Maid Room`
            : lang === "ru"
              ? `${propertyData.maid_rooms} Комната для прислуги`
              : `${propertyData.maid_rooms} 保姆房`
        : null,
    ].filter(Boolean).join(" | ") || "-";

    projectName = "";
    if (propertyData.project) {
      projectName = getLocaleValue(propertyData.project, "name", lang);
    } else if (propertyData.address_info) {
      const addr = propertyData.address_info as any;
      projectName = addr[lang] || addr["en"] || addr["th"] || "";
    }

    const dynamicValuesDM = {
      priceTag, priceText, originalPriceText, salePrice, rentPrice,
      originalSalePrice, originalRentPrice, detailsSummary, amenities,
      nearbyPlaces, nearbyTransits, link, primaryAgent,
      projectName
    };
    const dynamicValuesPublic = {
      ...dynamicValuesDM,
      link: platform === "INSTAGRAM" ? "" : link,
    };

    dmContent = replaceTemplateTags(dmContent, propertyData, dynamicValuesDM, lang);
    if (publicReply) {
      publicReply = replaceTemplateTags(publicReply, propertyData, dynamicValuesPublic, lang);
    }
  } else {
    // Fallback: When no specific post/property is linked (e.g. user typed keyword directly in DM)
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
    const catalogUrl = `${siteUrl}/properties`;

    // Smart replacement so sentences stay natural and don't leave empty holes:
    dmContent = dmContent
      .replace(/{{project_name}}/g, lang === "th" ? "โครงการของเรา" : lang === "cn" ? "精选房源" : lang === "ru" ? "наши проекты" : "our properties")
      .replace(/{{price}}|{{price_tag}}|{{rental_price}}|{{sale_price}}/g, lang === "th" ? "ราคาพิเศษ" : lang === "cn" ? "特惠价格" : lang === "ru" ? "специальная цена" : "special price")
      .replace(/{{link}}|{{property_url}}/g, catalogUrl)
      .replace(/{{location}}|{{zone}}/g, lang === "th" ? "ภูเก็ต" : "Phuket")
      .replace(/{{[a-z_]+}}/g, "") // remove any remaining unsupported tags
      .trim();

    dmContent = sanitizeTemplateOutput(dmContent);
    if (publicReply) {
      publicReply = publicReply.replace(/{{[a-z_]+}}/g, "");
      publicReply = sanitizeTemplateOutput(publicReply);
    }
  }

  // Parse Spintax like {option1|option2} to prevent spam filter detection
  const parseSpintax = (str: string): string => {
    return str.replace(/{([^{}]+)}/g, (match, choicesStr) => {
      const choices = choicesStr.split("|");
      return choices[Math.floor(Math.random() * choices.length)];
    });
  };

  // Final sanitation for hidden characters / broken question marks
  const finalizeSanitation = (str: string): string => {
    if (!str) return "";
    let cleaned = str.replace(/[\u200B-\u200D\uFEFF\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, "");
    cleaned = cleaned.replace(/\?\s*([💰🔑💵💸🔥🔴🟢🔵🟡🏷️🔄📢🏠🏡✨⚡⭐🌟📌📍👇])/g, "$1");
    cleaned = cleaned.replace(/\?\s*([a-zA-Z0-9\u0e00-\u0e7f]+)\s*:/g, "$1:");
    cleaned = cleaned.replace(/\?\s*(\[.*?\])/g, "$1");
    cleaned = cleaned.replace(/\?\s*(เช่า|ขาย|Rent|Sale|เช่า\/ขาย|Rent\/Sale|Price|ราคา)/gi, "$1");
    return sanitizeTemplateOutput(cleaned);
  };

  dmContent = finalizeSanitation(parseSpintax(dmContent));
  if (publicReply) {
    publicReply = finalizeSanitation(parseSpintax(publicReply));
  }

  // Fallback to default greeting if message became empty after cleaning
  if (!dmContent.trim()) {
    dmContent = settings.story_ads_welcome_message || "เซฮายยย ขอบคุณที่แวะมาสอบถามน้า ✨\nยินดีให้บริการค่ะ ต้องการสอบถามข้อมูลห้อง นัดชมสถานที่จริง หรือพูดคุยกับทีมงาน เลือกรายการด้านล่างได้เลยน้าาา 💕";
  }

  // Resolve Buttons to attach
  let buttonsToAttach: SocialButton[] = [];
  if (match.buttons && match.buttons.length > 0) {
    buttonsToAttach = match.buttons;
  } else if (propertyData && (platform === "INSTAGRAM" || platform === "FACEBOOK")) {
    buttonsToAttach = getPropertyActionButtons(propertyData, lang);
  } else if (settings.story_ads_buttons_enabled !== false) {
    buttonsToAttach = (settings.story_ads_custom_buttons && settings.story_ads_custom_buttons.length > 0)
      ? settings.story_ads_custom_buttons.slice(0, 3)
      : getStoryAdButtons(lang);
  }

  // Resolve Cover Image for Card (prioritize the actual IG post image, then CRM property image)
  let coverImageUrl: string | null = null;
  if (platform === "INSTAGRAM" && postId) {
    coverImageUrl = await getCachedInstagramPostCover(postId, targetOptions);
  }
  if (!coverImageUrl && propertyData) {
    if (propertyData.main_image) {
      coverImageUrl = getPublicImageUrl(propertyData.main_image) || propertyData.main_image;
    } else if (propertyData.images) {
      const imgList = Array.isArray(propertyData.images)
        ? propertyData.images
        : typeof propertyData.images === "string"
          ? (() => { try { return JSON.parse(propertyData.images); } catch { return []; } })()
          : [];
      if (imgList.length > 0 && typeof imgList[0] === "string") {
        coverImageUrl = getPublicImageUrl(imgList[0]) || imgList[0];
      }
    }
  }

  if (coverImageUrl && senderId) {
    await safeRedisSet(`lead_recent_cover:${senderId}`, coverImageUrl, 86400 * 7);
  }

  // Build Generic Card if cover image is available
  let cardElement: MetaGenericCard | undefined = undefined;
  if (coverImageUrl && propertyData && (platform === "INSTAGRAM" || platform === "FACEBOOK")) {
    const tListingType = lang === "th"
      ? (propertyData.listing_type === "RENT" ? "ให้เช่า" : propertyData.listing_type === "SALE" ? "ขาย" : "ขาย/เช่า")
      : lang === "cn"
        ? (propertyData.listing_type === "RENT" ? "出租" : propertyData.listing_type === "SALE" ? "出售" : "租售")
        : lang === "ru"
          ? (propertyData.listing_type === "RENT" ? "Аренда" : propertyData.listing_type === "SALE" ? "Продажа" : "Аренда/Продажа")
          : (propertyData.listing_type === "RENT" ? "Rent" : propertyData.listing_type === "SALE" ? "Sale" : "Sale/Rent");

    const cardTitle = `[${tListingType}] ${projectName || propertyData.title || "รายละเอียดทรัพย์"}`.trim().substring(0, 80);
    const cardSubtitle = priceText ? `${priceText} | ${detailsSummary}`.substring(0, 80) : detailsSummary.substring(0, 80);

    cardElement = {
      title: cardTitle,
      subtitle: cardSubtitle,
      image_url: coverImageUrl,
      buttons: buttonsToAttach,
    };
  }

  // 5. Send Private Reply (DM)
  let dmRes;
  if (isDirectDM && senderId) {
    if (cardElement) {
      dmRes = await sendMetaMessage(senderId, dmContent, platform, buttonsToAttach, targetOptions, cardElement);
      if (!dmRes.success) {
        console.warn(`[Meta Webhook] Direct DM generic card failed, falling back to button template:`, dmRes.error);
        dmRes = await sendMetaMessage(senderId, dmContent, platform, buttonsToAttach, targetOptions);
      }
    } else if (buttonsToAttach.length > 0) {
      dmRes = await sendMetaMessage(senderId, dmContent, platform, buttonsToAttach, targetOptions);
    } else {
      dmRes = await sendMetaMessage(senderId, dmContent, platform, undefined, targetOptions);
    }
  } else {
    if (cardElement) {
      dmRes = await sendPrivateReply(commentId, dmContent, platform, undefined, undefined, buttonsToAttach, targetOptions, cardElement);
      if (!dmRes.success) {
        console.warn(`[Meta Webhook] Private reply generic card failed, falling back to button template:`, dmRes.error);
        dmRes = await sendPrivateReply(commentId, dmContent, platform, undefined, undefined, buttonsToAttach, targetOptions);
      }
    } else if (buttonsToAttach.length > 0) {
      dmRes = await sendPrivateReply(commentId, dmContent, platform, undefined, undefined, buttonsToAttach, targetOptions);
    } else {
      dmRes = await sendPrivateReply(commentId, dmContent, platform, undefined, undefined, undefined, targetOptions);
    }
  }

  // Fallback: If both card and button template fail, send as plain text
  if (!dmRes.success) {
    console.warn(`[Meta Webhook] DM template failed, falling back to plain text DM:`, dmRes.error);
    const fallbackUrl = propertyData ? `${getPublicSiteUrl()}/properties/${propertyData.slug || propertyData.id}` : "";
    const fallbackTitle = lang === "th" ? "ดูรายละเอียด" : lang === "cn" ? "查看详情" : lang === "ru" ? "Подробнее" : "View Details";
    const fallbackContent = fallbackUrl ? `${dmContent}\n\n${fallbackTitle}: ${fallbackUrl}` : dmContent;
    if (isDirectDM && senderId) {
      dmRes = await sendMetaMessage(senderId, fallbackContent, platform, undefined, targetOptions);
    } else {
      dmRes = await sendPrivateReply(commentId, fallbackContent, platform, undefined, undefined, undefined, targetOptions);
    }
  }

  if (dmRes.success && senderId) {
    // Record that DM for this post was delivered to this user (valid for 24h)
    if (redis && postId) {
      await redis.set(`user_post_dm_sent:${senderId}:${postId}`, "1", { ex: 86400 });
    }

    // 6. Media Support (Albums or Featured Properties Carousel)
    if (propertyData && propertyData.images) {
      const images = Array.isArray(propertyData.images) ? propertyData.images : [];
      if (images.length > 0) {
        const carouselElements = images.slice(0, 10).map((imgUrl: any) => ({
          title: propertyData.title || "Property Photo",
          subtitle: propertyData.description?.substring(0, 80) + "...",
          image_url: imgUrl,
          default_action: {
            type: "web_url",
            url: `${process.env.NEXT_PUBLIC_SITE_URL || ""}/properties/${propertyData.slug || propertyData.id}`,
          },
        }));
        await sendMetaCarousel(senderId, carouselElements, platform);
      }
    } else if (!propertyData && settings.auto_featured_carousel_enabled !== false) {
      // If no specific property was linked, send Featured Properties Carousel
      await sendFeaturedPropertiesCarousel(senderId, platform);
    }
  } else {
    console.error(`Failed to send private reply for ${platform}:`, dmRes.error);
  }

  // 7. Public Reply (only for original post comments, not for DMs or resumed follow gates, throttled to 1 per user per post per 24h)
  if (publicReply && !isDirectDM && !skipFollowGate && commentId) {
    let canPublicReply = true;
    if (redis && senderId && postId) {
      const publicReplyKey = `user_post_public_reply:${senderId}:${postId}`;
      const lockAcquired = await redis.set(publicReplyKey, "1", { nx: true, ex: 86400 });
      if (!lockAcquired) {
        canPublicReply = false;
        console.log(`[Meta Webhook] Public reply already posted for sender ${senderId} on post ${postId} in last 24h. Skipping duplicate comment reply.`);
      }
    }

    if (canPublicReply) {
      const commentRes = await replyToMetaComment(commentId, publicReply, platform, targetOptions);
      if (!commentRes.success) {
        console.error(`[Meta Webhook] Failed to reply to comment ${commentId}:`, commentRes.error);
      } else {
        console.log(`[Meta Webhook] Successfully replied to comment ${commentId}`);
      }
    }
  }

  return true;
}

/**
 * Safely parse property images whether stored as JSON string, array, or single string
 */
function parsePropertyImages(imagesField: any): string[] {
  if (!imagesField) return [];
  if (Array.isArray(imagesField)) return imagesField.filter(Boolean);
  if (typeof imagesField === "string") {
    try {
      const parsed = JSON.parse(imagesField);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
      return [imagesField];
    } catch {
      return [imagesField];
    }
  }
  return [];
}

/**
 * Safely resolve project name whether stored as string or multilingual object { th, en }
 */
function resolveProjectName(prop: any, lang: string = "th"): string {
  if (prop?.project?.name) {
    if (typeof prop.project.name === "string") return prop.project.name;
    if (typeof prop.project.name === "object") {
      return prop.project.name[lang] || prop.project.name.th || prop.project.name.en || "";
    }
  }
  if (prop?.address_info) {
    if (typeof prop.address_info.th === "string") return prop.address_info.th;
    if (typeof prop.address_info === "string") return prop.address_info;
  }
  return "";
}

/**
 * Clean up lonely emojis, empty brackets, and multiple blank lines
 */
function sanitizeTemplateOutput(text: string): string {
  if (!text) return "";
  return text
    // 1. Remove empty brackets
    .replace(/\[\s*\]/g, "")
    .replace(/\(\s*\)/g, "")
    // 2. Remove lines that only contain emojis or punctuation without text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true; // keep paragraph spacing
      return /[a-zA-Z0-9\u0E00-\u0E7F]/.test(trimmed);
    })
    .join("\n")
    // 3. Collapse multiple blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Handle Story Ads & Direct Message Welcome Flow (Multi-language)
 */
async function sendStoryAdWelcomeFlow(
  senderId: string,
  platform: MetaPlatform,
  leadId?: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
) {
  const settings = await getSiteSettings();
  let welcomeText = "";
  if (lang === "en") {
    welcomeText = settings.story_ads_welcome_message_en ||
      "Hello! Thank you for reaching out ✨\nWe're delighted to assist you. Would you like to schedule a viewing, check available units, or chat with our team? Please choose an option below 💕";
  } else if (lang === "cn") {
    welcomeText = settings.story_ads_welcome_message_cn ||
      "您好！感谢您的咨询 ✨\n很高兴为您服务。如果您想预约看房、查看最新房源或与客服交谈，请选择下方选项 💕";
  } else if (lang === "ru") {
    welcomeText = settings.story_ads_welcome_message_ru ||
      "Здравствуйте! Спасибо за обращение ✨\nБудем рады помочь! Выберите нужный пункт ниже: запись на просмотр, свободные варианты или связь с менеджером 💕";
  } else {
    welcomeText = settings.story_ads_welcome_message ||
      "เซฮายยย ขอบคุณที่แวะมาสอบถามน้า ✨\nยินดีให้บริการค่ะ ต้องการสอบถามข้อมูลห้อง นัดชมสถานที่จริง หรือพูดคุยกับทีมงาน เลือกรายการด้านล่างได้เลยน้าาา 💕";
  }

  let buttons: SocialButton[] = [];
  if (settings.story_ads_buttons_enabled !== false) {
    if (settings.story_ads_custom_buttons && settings.story_ads_custom_buttons.length > 0) {
      buttons = settings.story_ads_custom_buttons.slice(0, 3);
    } else {
      buttons = getStoryAdButtons(lang);
    }
  }

  const res = await sendMetaMessage(senderId, welcomeText, platform, buttons.length > 0 ? buttons : undefined);

  if (res.success && settings.auto_featured_carousel_enabled !== false) {
    await sendFeaturedPropertiesCarousel(senderId, platform, lang);
  }
}

/**
 * Send Featured Properties Carousel Card to FB / Instagram DM (Multi-language)
 */
async function sendFeaturedPropertiesCarousel(
  senderId: string,
  platform: MetaPlatform,
  lang: "th" | "en" | "cn" | "ru" = "th",
) {
  try {
    const supabase = createAdminClient() as any;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";

    const { data: properties, error } = await supabase
      .from("properties")
      .select(`
        id,
        slug,
        title,
        price,
        rental_price,
        listing_type,
        images,
        bedrooms,
        bathrooms,
        size_sqm,
        address_info,
        project:projects(name)
      `)
      .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
      .order("is_featured", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(5);

    if (error || !properties || properties.length === 0) {
      console.warn("[Meta Webhook] No active properties found for featured carousel:", error);
      return;
    }

    const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : lang === "ru" ? "Продажа" : "售";
    const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : lang === "ru" ? "Аренда" : "租";
    const tBed = lang === "th" ? "นอน" : lang === "en" ? "bed" : lang === "ru" ? "спальни" : "卧";
    const tSqm = lang === "th" ? "ตร.ม." : "sqm";
    const tViewBtn = lang === "th" ? "ดูรายละเอียดห้อง" : lang === "en" ? "View Details" : lang === "cn" ? "查看详情" : "Подробнее";
    const tBookBtn = lang === "th" ? "นัดดูห้องนี้" : lang === "en" ? "Book Viewing" : lang === "cn" ? "预约看房" : "На просмотр";

    const carouselElements = properties.map((prop: any) => {
      const images = parsePropertyImages(prop.images);
      const imageUrl = images[0] || `${siteUrl}/images/luxury-villa.webp`;

      let priceSubtitle = "";
      if (prop.listing_type === "SALE_AND_RENT") {
        const parts = [];
        if (prop.price) parts.push(`${tSale} ฿${prop.price.toLocaleString()}`);
        if (prop.rental_price) parts.push(`${tRent} ฿${prop.rental_price.toLocaleString()}/mo`);
        priceSubtitle = parts.join(" | ");
      } else if (prop.listing_type === "RENT") {
        priceSubtitle = prop.rental_price ? `${tRent} ฿${prop.rental_price.toLocaleString()}/mo` : `${tRent} (Inquire)`;
      } else {
        priceSubtitle = prop.price ? `${tSale} ฿${prop.price.toLocaleString()}` : `${tSale} (Inquire)`;
      }

      const projectName = resolveProjectName(prop, lang);
      const sizeInfo = prop.size_sqm ? ` • ${prop.size_sqm} ${tSqm}` : "";
      const bedInfo = prop.bedrooms ? ` • ${prop.bedrooms} ${tBed}` : "";
      const subtitle = `${priceSubtitle}\n${projectName}${bedInfo}${sizeInfo}`.trim();
      const propUrl = `${siteUrl}/properties/${prop.slug || prop.id}`;

      return {
        title: (prop.title || "Featured Unit").substring(0, 80),
        subtitle: subtitle.substring(0, 80),
        image_url: imageUrl,
        default_action: {
          type: "web_url",
          url: propUrl,
        },
        buttons: [
          {
            type: "web_url",
            url: propUrl,
            title: tViewBtn,
          },
          {
            type: "postback",
            title: tBookBtn,
            payload: `ACTION_BOOK_PROPERTY_${prop.id}_LANG_${lang}`,
          }
        ],
      };
    });

    await sendMetaCarousel(senderId, carouselElements, platform);
  } catch (err) {
    console.error("[Meta Webhook] Error sending featured properties carousel:", err);
  }
}

/**
 * Helper: Resolve Lead name (decrypted) and ID for readable Telegram Alerts
 */
async function resolveLeadInfo(leadId?: string, senderId?: string): Promise<{ name: string; leadId: string }> {
  try {
    const supabase = createAdminClient() as any;
    if (leadId) {
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("id, identity_id, utm_data")
        .eq("id", leadId)
        .maybeSingle();

      if (leadRow?.identity_id) {
        const { data: idRow } = await supabase
          .from("identities_v3")
          .select("display_name, social_links")
          .eq("id", leadRow.identity_id)
          .maybeSingle();

        const raw = idRow?.display_name;
        const dec = raw ? (decrypt(raw) || raw) : "";
        if (dec && dec.trim()) {
          return { name: dec.trim(), leadId };
        }
      }
    }

    if (senderId) {
      const senderIdHash = generateBlindIndex(senderId);
      const { data: idRow } = await supabase
        .from("identities_v3")
        .select("id, display_name")
        .or(`social_links->>facebook_psid_hash.eq.${senderIdHash},social_links->>instagram_sid_hash.eq.${senderIdHash}`)
        .maybeSingle();

      if (idRow) {
        const raw = idRow.display_name;
        const dec = raw ? (decrypt(raw) || raw) : "";
        if (dec && dec.trim()) {
          return { name: dec.trim(), leadId: leadId || idRow.id };
        }
      }
    }
  } catch (e) {
    // fail-safe
  }
  return { name: "ลูกค้าจากแชต (Chat User)", leadId: leadId || "New" };
}

/**
 * Helper: Resolve Project name if exists, otherwise fallback to property title
 */
function getProjectOrPropertyTitle(prop: any, lang: string = "th"): string {
  const p = Array.isArray(prop?.project) ? prop.project[0] : prop?.project;
  if (p?.name) {
    if (typeof p.name === "string" && p.name.trim()) return p.name.trim();
    if (typeof p.name === "object") {
      const name = p.name[lang] || p.name.en || p.name.th || "";
      if (name.trim()) return name.trim();
    }
  }
  if (lang === "en" && prop.title_en) return prop.title_en;
  if (lang === "cn" && (prop.title_cn || prop.title_en)) return prop.title_cn || prop.title_en;
  if (lang === "ru" && (prop.title_ru || prop.title_en)) return prop.title_ru || prop.title_en;
  return prop.title || prop.title_en || "";
}

/**
 * Helper: Resolve Property Title, Link, and Image for readable Telegram Alerts
 */
async function resolvePropertyDetails(propertyId?: string): Promise<{ title: string; url?: string; imageUrl?: string }> {
  if (!propertyId) return { title: "" };
  try {
    const supabase = createAdminClient() as any;
    const { data: prop } = await supabase
      .from("properties")
      .select("id, slug, title, title_en, main_image, images, project:projects(name)")
      .eq("id", propertyId)
      .maybeSingle();
    if (prop) {
      const title = getProjectOrPropertyTitle(prop, "th") || propertyId;
      const baseUrl = process.env.NEXT_PUBLIC_SITE_URL && !process.env.NEXT_PUBLIC_SITE_URL.includes("localhost")
        ? process.env.NEXT_PUBLIC_SITE_URL
        : "https://vccasset.com";
      const url = `${baseUrl}/properties/${prop.slug || prop.id}`;

      let imageUrl: string | undefined = undefined;
      if (prop.main_image) {
        imageUrl = getPublicImageUrl(prop.main_image) || prop.main_image;
      } else if (prop.images) {
        const imgList = parsePropertyImages(prop.images);
        if (imgList.length > 0) {
          imageUrl = getPublicImageUrl(imgList[0]) || imgList[0];
        }
      }

      return { title, url, imageUrl };
    }
  } catch (e) {}
  return { title: propertyId };
}

async function resolvePropertyTitle(propertyId?: string): Promise<string> {
  const details = await resolvePropertyDetails(propertyId);
  return details.title;
}

/**
 * Helper: Send Telegram Alert with Property Photo if available (with fallback to text)
 */
async function sendTelegramLeadAlert(
  message: string,
  photoUrl?: string | null,
  personalChatId?: string | null,
) {
  if (photoUrl) {
    await sendAdminPhoto(photoUrl, message);
    if (personalChatId && personalChatId !== process.env.TELEGRAM_ADMIN_GROUP_ID) {
      await sendAdminPhoto(photoUrl, message, { chatId: personalChatId }).catch(() => {});
    }
  } else {
    await sendAdminNotification(message);
    if (personalChatId && personalChatId !== process.env.TELEGRAM_ADMIN_GROUP_ID) {
      await sendAdminNotification(message, { chatId: personalChatId }).catch(() => {});
    }
  }
}

/**
 * Helper: Resolve effective contact info using Smart Dynamic Fallback:
 * 1. Assigned agent of property (from property_agents -> profiles)
 * 2. Primary admin staff profile (from profiles where role = 'ADMIN')
 * 3. Central Brand Settings (site_settings)
 */
async function resolveEffectiveContact(
  propertyId?: string | null,
  senderId?: string | null,
  leadId?: string | null,
): Promise<{
  phone: string;
  whatsapp: string | null;
  wechat: string | null;
  lineId: string;
  lineUrl?: string;
  agentName?: string | null;
  telegramId?: string | null;
}> {
  const supabase = createAdminClient() as any;
  const settings = await getSiteSettings();

  let resolvedPropId = propertyId;
  if (!resolvedPropId && senderId) {
    const cachedProp = await safeRedisGet(`lead_recent_property:${senderId}`);
    if (cachedProp) {
      resolvedPropId = cachedProp;
    }
  }

  if (!resolvedPropId && leadId) {
    try {
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("utm_data")
        .eq("id", leadId)
        .maybeSingle();
      const utmPropertyId = (leadRow?.utm_data as any)?.property_id;
      if (utmPropertyId) {
        resolvedPropId = utmPropertyId;
      }
    } catch {}
  }

  let agentProfile: any = null;

  // 1. Try to find assigned agent of the property
  if (resolvedPropId) {
    try {
      const { data: propAgents } = await supabase
        .from("property_agents")
        .select("agent_id")
        .eq("property_id", resolvedPropId)
        .limit(1);

      const agentId = propAgents?.[0]?.agent_id;
      if (agentId) {
        const { data: p } = await supabase
          .from("profiles")
          .select("id, full_name, nickname, phone, line_id, whatsapp_id, whatsapp_user_id, wechat_id, wechat_user_id, telegram_id")
          .eq("id", agentId)
          .maybeSingle();
        if (p) agentProfile = p;
      }
    } catch (e) {
      console.warn("[Meta Webhook] Error fetching property agent profile:", e);
    }
  }

  // 2. If no agent assigned or no property context, check primary ADMIN profile
  if (!agentProfile) {
    try {
      const { data: adminProfile } = await supabase
        .from("profiles")
        .select("id, full_name, nickname, phone, line_id, whatsapp_id, whatsapp_user_id, wechat_id, wechat_user_id, telegram_id")
        .eq("role", "ADMIN")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (adminProfile) {
        agentProfile = adminProfile;
      }
    } catch (e) {
      console.warn("[Meta Webhook] Error fetching fallback admin profile:", e);
    }
  }

  // Phone: Agent -> Site Settings -> Fallback
  const rawPhone = agentProfile?.phone || settings.contact_phone || "092-860-0829";
  const phone = (decrypt(rawPhone) || rawPhone).trim();

  // WhatsApp: Agent -> Site Settings -> null (Strictly filter dummy +66812345678)
  let rawWa = agentProfile?.whatsapp_user_id || agentProfile?.whatsapp_id || settings.whatsapp_number || "";
  rawWa = decrypt(rawWa) || rawWa;
  const whatsapp = (rawWa && rawWa !== "+66812345678" && rawWa.trim()) ? rawWa.trim() : null;

  // WeChat: Agent -> Site Settings -> null
  let rawWechat = agentProfile?.wechat_user_id || agentProfile?.wechat_id || settings.wechat_id || "";
  rawWechat = decrypt(rawWechat) || rawWechat;
  const wechat = (rawWechat && rawWechat.trim()) ? rawWechat.trim() : null;

  // LINE: Agent -> Site Settings -> default
  let rawLine = agentProfile?.line_id || settings.line_id || "@811slazm";
  rawLine = (decrypt(rawLine) || rawLine).trim();
  const lineId = rawLine.replace(/^@/, "");
  const lineUrl = settings.line_url || (lineId ? `https://line.me/R/ti/p/@${lineId}` : undefined);

  const rawName = agentProfile?.nickname || agentProfile?.full_name || null;
  const agentName = rawName ? (decrypt(rawName) || rawName).trim() : null;

  const rawTg = agentProfile?.telegram_id || null;
  const telegramId = rawTg ? (decrypt(rawTg) || rawTg).trim() : null;

  return {
    phone,
    whatsapp,
    wechat,
    lineId,
    lineUrl,
    agentName,
    telegramId,
  };
}

/**
 * Handle Postback Actions (Button clicks in Messenger / Instagram DM)
 */
async function handleMetaPostback(
  payload: string,
  senderId: string,
  source: MetaPlatform,
  leadId?: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
) {
  // Extract explicit language from payload if tagged (e.g. ACTION_BROWSE_ROOMS_LANG_en)
  let explicitLang: "th" | "en" | "cn" | "ru" | null = null;
  const langMatch = payload.match(/_LANG_([a-z]{2})/i);
  if (langMatch && ["th", "en", "cn", "ru"].includes(langMatch[1].toLowerCase())) {
    explicitLang = langMatch[1].toLowerCase() as "th" | "en" | "cn" | "ru";
  }

  // Strip _LANG_xx from payload for clean condition matching
  const cleanPayload = payload.replace(/_LANG_[a-z]{2}/gi, "");

  // Resolve effective language from Payload -> Redis -> Lead -> Identity -> default
  let effectiveLang: "th" | "en" | "cn" | "ru" = explicitLang || lang;
  if (!explicitLang && senderId) {
    const cachedLang = await safeRedisGet(`user_preferred_lang:${senderId}`);
    if (cachedLang && ["th", "en", "cn", "ru"].includes(cachedLang)) {
      effectiveLang = cachedLang as "th" | "en" | "cn" | "ru";
    }
  }

  if (!explicitLang && leadId) {
    try {
      const supabase = createAdminClient() as any;
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("identity_id, utm_data")
        .eq("id", leadId)
        .single();

      const prefFromUtm = (leadRow?.utm_data as any)?.preferences?.preferred_lang;
      if (prefFromUtm && ["th", "en", "cn", "ru"].includes(prefFromUtm)) {
        effectiveLang = prefFromUtm;
      }

      if (leadRow?.identity_id) {
        const { data: idRow } = await supabase
          .from("identities_v3")
          .select("social_links")
          .eq("id", leadRow.identity_id)
          .single();
        const pref = idRow?.social_links?.preferred_lang;
        if (pref && ["th", "en", "cn", "ru"].includes(pref)) {
          effectiveLang = pref;
        }
      }
    } catch (e) {
      // non-blocking
    }
  }

  lang = effectiveLang;

  // Persist resolved effective language into Redis (30 days) and Lead preferences
  if (senderId) {
    await safeRedisSet(`user_preferred_lang:${senderId}`, lang, 86400 * 30);
  }
  if (leadId) {
    try {
      const supabase = createAdminClient() as any;
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("utm_data")
        .eq("id", leadId)
        .maybeSingle();
      const currentUtmData = (leadRow?.utm_data as Record<string, any>) || {};
      const currentPrefs = (currentUtmData.preferences as Record<string, any>) || {};
      if (currentPrefs.preferred_lang !== lang) {
        await supabase
          .from("crm_leads_v3")
          .update({
            utm_data: {
              ...currentUtmData,
              preferences: {
                ...currentPrefs,
                preferred_lang: lang,
              },
            },
          })
          .eq("id", leadId);
      }
    } catch {}
  }

  const settings = await getSiteSettings();
  const siteUrl = getPublicSiteUrl();

  let propertyId: string | null = null;
  if (cleanPayload.startsWith("ACTION_BOOK_PROPERTY_")) {
    propertyId = cleanPayload.replace("ACTION_BOOK_PROPERTY_", "");
  } else if (cleanPayload.startsWith("ACTION_TALK_ADMIN_PROPERTY_")) {
    propertyId = cleanPayload.replace("ACTION_TALK_ADMIN_PROPERTY_", "");
  }

  if (cleanPayload === "ACTION_BOOK_VIEWING" || cleanPayload.startsWith("ACTION_BOOK_PROPERTY_")) {
    const effectiveContact = await resolveEffectiveContact(propertyId, senderId, leadId);
    const bookingUrl = propertyId ? `${siteUrl}/properties/${propertyId}?book=true` : `${siteUrl}/contact?purpose=viewing`;

    let replyText = "ยินดีเลยค่ะ! 📅 สามารถเลือกวันและเวลาที่สะดวกนัดชมห้องจริงได้ผ่านลิงก์ด้านล่างนี้ หรือแจ้งวัน/เวลาที่สะดวกไว้ในแชทนี้ได้เลยนะคะ เดี๋ยวแอดมินประสานงานเตรียมเปิดห้องให้ทันทีค่ะ ✨";
    let btnBookTitle = "📅 นัดวัน-เวลาดูห้อง";
    let btnAdminTitle = "💬 คุยกับแอดมิน";

    if (lang === "en") {
      replyText = "We'd love to show you the property! 📅 Please pick your preferred date and time via the link below, or let us know your availability here in the chat ✨";
      btnBookTitle = "📅 Pick Date & Time";
      btnAdminTitle = "💬 Chat with Staff";
    } else if (lang === "cn") {
      replyText = "很高兴为您安排看房！📅 您可以通过下方链接选择方便的时间，或直接在聊天中告诉我们您的空闲时间 ✨";
      btnBookTitle = "📅 选择看房时间";
      btnAdminTitle = "💬 联系客服";
    } else if (lang === "ru") {
      replyText = "С удовольствием организуем просмотр! 📅 Выберите удобную дату и время по ссылке ниже или напишите нам прямо в этом чате ✨";
      btnBookTitle = "📅 Выбрать дату/время";
      btnAdminTitle = "💬 Чат с менеджером";
    }

    const buttons: SocialButton[] = [
      {
        title: btnBookTitle,
        type: "web_url",
        url: bookingUrl,
      },
    ];

    const waPhone = effectiveContact.whatsapp || effectiveContact.phone;
    const waUrl = buildWhatsAppUrl(waPhone, `Hello VC Connect Asset, I would like to schedule a viewing for property ref: ${propertyId || 'viewing'}`);
    if (waUrl) {
      buttons.push({
        title: "💬 WhatsApp",
        type: "web_url",
        url: waUrl,
      });
    }

    buttons.push({
      title: btnAdminTitle,
      type: "postback",
      payload: propertyId
        ? `ACTION_TALK_ADMIN_PROPERTY_${propertyId}_LANG_${lang}`
        : `ACTION_TALK_ADMIN_LANG_${lang}`,
    });

    await sendMetaMessage(senderId, replyText, source, buttons);

    // Send Telegram Notification to agents
    try {
      const leadInfo = await resolveLeadInfo(leadId, senderId);
      const propDetails = await resolvePropertyDetails(propertyId || undefined);
      const photoUrl = propDetails.imageUrl || (senderId ? await safeRedisGet(`lead_recent_cover:${senderId}`) : null);

      const bookingAlertMsg =
        `📅 <b>[Lead Alert] ลูกค้าขอนัดดูห้องจริง (${source})</b>\n\n` +
        `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
        `📱 แพลตฟอร์ม: ${source}\n` +
        (propDetails.title ? `🏠 ทรัพย์ที่สนใจ: <b>${propDetails.title}</b>\n` : "") +
        (propDetails.url ? `🔗 <b>ลิงก์ทรัพย์:</b> <a href="${propDetails.url}">${propDetails.url}</a>\n` : "") +
        (effectiveContact.agentName ? `👤 เจ้าหน้าที่ผู้ดูแล: <b>${effectiveContact.agentName}</b>\n\n` : "\n") +
        `👉 <a href="${siteUrl}/protected/admin/leads">เปิดดู Lead ใน CRM</a>`;

      await sendTelegramLeadAlert(bookingAlertMsg, photoUrl, effectiveContact.telegramId);
    } catch (e) {
      console.error("[Meta Webhook] Error sending telegram notification:", e);
    }
  } else if (cleanPayload === "ACTION_BROWSE_ROOMS") {
    const browseUrl = `${siteUrl}/properties`;
    let browseText = `แอดมินรวบรวมรายการห้องว่างและดีลสุดพิเศษมาให้ชมด้านล่างนี้ค่ะ 👇\n🔗 หรือดูห้องว่างทั้งหมดได้ที่: ${browseUrl}\n\nสนใจห้องไหนคลิกดูรูปและรายละเอียดเพิ่มเติมได้เลยนะคะ ✨`;
    if (lang === "en") {
      browseText = `Here are our featured available properties and special deals 👇\n🔗 Or browse all available units at: ${browseUrl}\n\nClick to view photos and full details ✨`;
    } else if (lang === "cn") {
      browseText = `这里是我们的精选房源与最新优惠 👇\n🔗 或在网站浏览所有房源: ${browseUrl}\n\n点击查看照片与详细信息 ✨`;
    } else if (lang === "ru") {
      browseText = `Вот наши лучшие предложения и специальные цены 👇\n🔗 Или посмотрите все варианты на сайте: ${browseUrl}\n\nНажмите, чтобы посмотреть фото и подробности ✨`;
    }
    await sendMetaMessage(senderId, browseText, source);
    await sendFeaturedPropertiesCarousel(senderId, source, lang);
  } else if (cleanPayload === "ACTION_TALK_ADMIN" || cleanPayload.startsWith("ACTION_TALK_ADMIN_PROPERTY_")) {
    const effectiveContact = await resolveEffectiveContact(propertyId, senderId, leadId);

    const waDisplay = effectiveContact.whatsapp ? `\n💬 WhatsApp: ${effectiveContact.whatsapp}` : "";
    const wechatDisplay = effectiveContact.wechat ? `\n💬 WeChat: ${effectiveContact.wechat}` : "";

    const hasSpecificAgent = effectiveContact.agentName &&
      !effectiveContact.agentName.toLowerCase().includes("asset") &&
      !effectiveContact.agentName.toLowerCase().includes("vcc");

    const greetingTh = hasSpecificAgent
      ? `รับทราบเลยค่ะ! 😊 คุณ${effectiveContact.agentName} และแอดมินกำลังเตรียมข้อมูลเพื่อดูแลคุณโดยตรงนะคะ`
      : `รับทราบเลยค่ะ! 😊 แอดมินและเจ้าหน้าที่กำลังเตรียมข้อมูลเพื่อดูแลคุณโดยตรงนะคะ`;

    let contactText = `${greetingTh}\n\n💬 ช่องทางติดต่อด่วน:\n📱 โทร: ${effectiveContact.phone}${waDisplay}${wechatDisplay}\n🟢 LINE: @${effectiveContact.lineId}\n\nหรือพิมพ์ข้อความทิ้งไว้ในแชทนี้ได้เลยนะคะ ✨`;
    let btnLineTitle = "🟢 แอด LINE สอบถาม";

    if (lang === "en") {
      const greetingEn = hasSpecificAgent
        ? `Got it! 😊 ${effectiveContact.agentName} and our team are getting ready to assist you.`
        : `Got it! 😊 Our property consultant is getting ready to assist you.`;
      contactText = `${greetingEn}\n\n💬 Direct Contacts:\n📱 Phone: ${effectiveContact.phone}${waDisplay}${wechatDisplay}\n🟢 LINE: @${effectiveContact.lineId}\n\nOr simply leave your message right here! ✨`;
      btnLineTitle = "🟢 Chat on LINE";
    } else if (lang === "cn") {
      const cnWechatDisplay = effectiveContact.wechat ? `\n💬 微信 (WeChat): ${effectiveContact.wechat}` : "";
      const greetingCn = hasSpecificAgent
        ? `收到！😊 您的专属顾问 ${effectiveContact.agentName} 正在为您准备资料。`
        : `收到！😊 我们的专业客服正在为您准备资料。`;
      contactText = `${greetingCn}\n\n💬 快捷联系方式：\n📱 电话：${effectiveContact.phone}${waDisplay}${cnWechatDisplay}\n🟢 LINE：@${effectiveContact.lineId}\n\n您也可以直接在此留言！✨`;
      btnLineTitle = "🟢 添加 LINE 咨询";
    } else if (lang === "ru") {
      const greetingRu = hasSpecificAgent
        ? `Принято! 😊 Консультант ${effectiveContact.agentName} уже готовит информацию для вас.`
        : `Принято! 😊 Наш консультант уже готовит информацию для вас.`;
      contactText = `${greetingRu}\n\n💬 Прямые контакты:\n📱 Тел: ${effectiveContact.phone}${waDisplay}${wechatDisplay}\n🟢 LINE: @${effectiveContact.lineId}\n\nИли просто напишите ваш вопрос прямо здесь! ✨`;
      btnLineTitle = "🟢 Написать в LINE";
    }
    
    // Pause bot for 24h so human staff can talk without bot interruptions
    if (leadId) {
      const supabase = createAdminClient() as any;
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("utm_data")
        .eq("id", leadId)
        .single();
      const currentUtmData = (leadRow?.utm_data as Record<string, any>) || {};
      const currentPrefs = (currentUtmData.preferences as Record<string, any>) || {};
      await supabase
        .from("crm_leads_v3")
        .update({
          utm_data: {
            ...currentUtmData,
            preferences: {
              ...currentPrefs,
              bot_paused: true,
              bot_paused_at: new Date().toISOString(),
            },
          },
        })
        .eq("id", leadId);
    }

    const buttons: SocialButton[] = [];
    if (effectiveContact.whatsapp) {
      const waUrl = buildWhatsAppUrl(effectiveContact.whatsapp, "Hello VC Connect Asset, I would like to speak with a consultant.");
      if (waUrl) {
        buttons.push({
          title: "💬 WhatsApp",
          type: "web_url",
          url: waUrl,
        });
      }
    }

    if (effectiveContact.lineUrl || effectiveContact.lineId) {
      buttons.push({
        title: btnLineTitle,
        type: "web_url",
        url: effectiveContact.lineUrl || `https://line.me/R/ti/p/@${effectiveContact.lineId}`,
      });
    }

    await sendMetaMessage(senderId, contactText, source, buttons.length > 0 ? buttons : undefined);

    // Send Urgent Telegram Notification to agents
    try {
      const leadInfo = await resolveLeadInfo(leadId, senderId);
      const propDetails = await resolvePropertyDetails(propertyId || undefined);
      const photoUrl = propDetails.imageUrl || (senderId ? await safeRedisGet(`lead_recent_cover:${senderId}`) : null);

      const urgentAlertMsg =
        `🚨 <b>[CRM Urgent] ลูกค้าต้องการคุยกับแอดมิน/เจ้าหน้าที่</b>\n\n` +
        `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
        `📱 แพลตฟอร์ม: ${source}\n` +
        (propDetails.title ? `🏠 ทรัพย์ที่สนใจ: <b>${propDetails.title}</b>\n` : "") +
        (propDetails.url ? `🔗 <b>ลิงก์ทรัพย์:</b> <a href="${propDetails.url}">${propDetails.url}</a>\n` : "") +
        (effectiveContact.agentName ? `👤 เจ้าหน้าที่ผู้ดูแล: <b>${effectiveContact.agentName}</b>\n` : "") +
        `👉 เข้าตรวจสอบกล่องข้อความ ${source} และดูแลลูกค้าได้ทันที!\n` +
        `👉 <a href="${siteUrl}/protected/admin/leads">เปิดดู Lead ใน CRM</a>`;

      await sendTelegramLeadAlert(urgentAlertMsg, photoUrl, effectiveContact.telegramId);
    } catch (e) {
      console.error("[Meta Webhook] Error sending telegram notification:", e);
    }
  } else if (payload === "GET_STARTED") {
    const cachedRefStr = await safeRedisGet(`lead_ad_ref:${senderId}`);
    if (cachedRefStr) {
      let propertyRef = "";
      try {
        const parsed = JSON.parse(cachedRefStr);
        propertyRef = parsed.ref;
      } catch {
        propertyRef = cachedRefStr;
      }
      if (propertyRef) {
        await handlePropertyReferralFlow(senderId, source, leadId || "", propertyRef);
        return;
      }
    }
    await sendStoryAdWelcomeFlow(senderId, source, leadId);
  } else if (payload.startsWith("PROP_LANG_")) {
    // Handling language selection for Ad Referral Card: PROP_LANG_<LANG>_<PROPERTY_REF>
    // Example: PROP_LANG_en_prop-1 or PROP_LANG_th_chalong-villa
    const parts = payload.replace("PROP_LANG_", "").split("_");
    const selectedLang = (parts[0] || "th") as "th" | "en" | "cn" | "ru";
    const propertyRef = parts.slice(1).join("_"); // handle refs that may contain underscores
    await handlePropertyLanguageSelection(senderId, source, leadId, selectedLang, propertyRef);
  } else if (payload.startsWith("START_QUESTIONNAIRE_") || payload.startsWith("Q_ANS_")) {
    await handleSmartMatchQuestionnaire(senderId, source, leadId, payload);
  }
}

const PHUKET_ZONE_CATALOG = [
  {
    key: "cherngtalay_bangtao",
    label_th: "เชิงทะเล / บางเทา",
    label_en: "Cherngtalay / Bangtao",
    label_cn: "程塔莱 / 邦涛",
    label_ru: "Чернгталай / Бангтао",
    keywords: [
      "cherngtalay", "cherng talay", "bangtao", "bang tao", "เชิงทะเล", "บางเทา",
      "pasak", "ป่าสัก", "boat avenue", "laguna", "ลากูน่า", "nakara", "thalang", "ถลาง",
      "layan", "ลายัน"
    ],
  },
  {
    key: "chalong_rawai",
    label_th: "ฉลอง / ราไวย์",
    label_en: "Chalong / Rawai",
    label_cn: "查龙 / 拉威",
    label_ru: "Чалонг / Раваи",
    keywords: [
      "chalong", "rawai", "nai harn", "naiharn", "ฉลอง", "ราไวย์", "ในหาน",
      "elite villa", "sai yuan", "saiyuan", "promthep", "พรหมเทพ"
    ],
  },
  {
    key: "kamala_surin",
    label_th: "กมลา / สุรินทร์",
    label_en: "Kamala / Surin",
    label_cn: "卡马拉 / 苏林",
    label_ru: "Камала / Сурин",
    keywords: ["kamala", "surin", "กมลา", "สุรินทร์"],
  },
  {
    key: "kata_karon",
    label_th: "กะตะ / กะรน",
    label_en: "Kata / Karon",
    label_cn: "卡塔 / 卡伦",
    label_ru: "Ката / Карон",
    keywords: ["kata", "karon", "กะตะ", "กะรน"],
  },
  {
    key: "kathu_patong",
    label_th: "กะทู้ / ป่าตอง",
    label_en: "Kathu / Patong",
    label_cn: "卡图 / 芭东",
    label_ru: "Кату / Патонг",
    keywords: ["kathu", "patong", "กะทู้", "ป่าตอง", "loch palm", "red mountain"],
  },
  {
    key: "phuket_town_koh_kaew",
    label_th: "เมืองภูเก็ต / เกาะแก้ว",
    label_en: "Phuket Town / Koh Kaew",
    label_cn: "普吉镇 / 阁缴",
    label_ru: "Пхукет Таун",
    keywords: ["phuket town", "koh kaew", "เมืองภูเก็ต", "เกาะแก้ว", "wichit", "วิชิต", "rasada", "รัษฎา", "old town"],
  },
  {
    key: "thalang_paklok",
    label_th: "ถลาง / ป่าคลอก",
    label_en: "Thalang / Paklok",
    label_cn: "他朗 / 帕克洛",
    label_ru: "Таланг / Паклок",
    keywords: ["paklok", "ao po", "ป่าคลอก", "อ่าวปอ", "mission hills", "yamu", "ยามู", "airport", "สนามบิน"],
  },
];

/** Bangkok + vicinity provinces (supports both Thai and English database values) */
const BKK_VICINITY_PROVINCES = [
  "กรุงเทพมหานคร",
  "Bangkok",
  "สมุทรปราการ",
  "Samut Prakan",
  "นนทบุรี",
  "Nonthaburi",
  "ปทุมธานี",
  "Pathum Thani",
  "สมุทรสาคร",
  "Samut Sakhon",
  "นครปฐม",
  "Nakhon Pathom",
];

type DynamicAreaOption = {
  name_th: string;
  label_en: string;
  label_cn: string;
  label_ru: string;
  count: number;
};

const PHUKET_PROVINCES = ["ภูเก็ต", "Phuket"];
/** Property types used for the Phuket (villa) flow — Bangkok uses all types */
const PHUKET_PROPERTY_TYPES = ["POOL_VILLA", "HOUSE"];

/** Effective zone name of a property: popular_area → subdistrict → district */
function resolvePropertyAreaName(r: any): string {
  return (
    r.popular_area ||
    r.subdistrict ||
    r.district ||
    r.address_info?.district ||
    r.address_info?.subdistrict ||
    ""
  ).trim();
}

/**
 * Load zones dynamically from REAL active inventory for the given provinces,
 * sorted by number of available units. New areas appear automatically when new
 * properties are added; areas with no stock disappear automatically.
 * Zone name = popular_area, falling back to subdistrict / district.
 * Translations: popular_areas_v3 → property popular_area_xx → static dictionary.
 */
async function getAreasFromInventory(
  supabase: any,
  purpose: string,
  provinces: string[],
  propertyTypes?: string[],
): Promise<DynamicAreaOption[]> {
  const isBangkokArea = provinces.includes("กรุงเทพมหานคร") || provinces.includes("Bangkok");
  const provFilter = isBangkokArea
    ? `province.in.(${BKK_VICINITY_PROVINCES.join(",")}),address_info->>province.ilike.%กรุงเทพ%,address_info->>province.ilike.%bangkok%,address_info->>th.ilike.%กรุงเทพ%,address_info->>en.ilike.%bangkok%`
    : `province.in.(${PHUKET_PROVINCES.join(",")}),address_info->>province.ilike.%ภูเก็ต%,address_info->>province.ilike.%phuket%,address_info->>th.ilike.%ภูเก็ต%,address_info->>en.ilike.%phuket%,province.ilike.%ภูเก็ต%,province.ilike.%phuket%`;

  let q = supabase
    .from("properties")
    .select("popular_area, popular_area_en, popular_area_cn, popular_area_ru, subdistrict, district, address_info")
    .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
    .is("deleted_at", null)
    .or(provFilter);

  if (propertyTypes && propertyTypes.length > 0) {
    q = q.in("property_type", propertyTypes);
  }

  if (purpose === "rent") {
    q = q.in("listing_type", ["RENT", "SALE_AND_RENT"]);
  } else if (purpose === "sale") {
    q = q.in("listing_type", ["SALE", "SALE_AND_RENT"]);
  }

  const { data: rows, error } = await q;
  if (error || !rows || rows.length === 0) return [];

  const areaMap = new Map<string, DynamicAreaOption>();
  for (const r of rows as any[]) {
    const name = resolvePropertyAreaName(r);
    if (!name) continue;
    const usesPopularArea = !!(r.popular_area || "").trim();
    const existing = areaMap.get(name);
    if (existing) {
      existing.count += 1;
      if (usesPopularArea) {
        if (!existing.label_en && r.popular_area_en) existing.label_en = r.popular_area_en;
        if (!existing.label_cn && r.popular_area_cn) existing.label_cn = r.popular_area_cn;
        if (!existing.label_ru && r.popular_area_ru) existing.label_ru = r.popular_area_ru;
      }
      continue;
    }
    areaMap.set(name, {
      name_th: name,
      label_en: usesPopularArea ? r.popular_area_en || "" : "",
      label_cn: usesPopularArea ? r.popular_area_cn || "" : "",
      label_ru: usesPopularArea ? r.popular_area_ru || "" : "",
      count: 1,
    });
  }

  // Master translations from popular_areas_v3 (admin-managed)
  try {
    const { data: masters } = await supabase
      .from("popular_areas_v3")
      .select("name")
      .eq("is_active", true);
    for (const m of (masters || []) as any[]) {
      const th = typeof m.name === "string" ? m.name : m.name?.th;
      if (!th) continue;
      const opt = areaMap.get(th.trim());
      if (!opt || typeof m.name !== "object") continue;
      if (m.name.en) opt.label_en = m.name.en;
      if (m.name.cn) opt.label_cn = m.name.cn;
      if (m.name.ru) opt.label_ru = m.name.ru;
    }
  } catch {
    // non-blocking
  }

  // Final fallback: static dictionary
  for (const opt of areaMap.values()) {
    if (!opt.label_en) opt.label_en = translateLocation(opt.name_th, "en") || opt.name_th;
    if (!opt.label_cn) opt.label_cn = translateLocation(opt.name_th, "cn") || opt.label_en;
    if (!opt.label_ru) opt.label_ru = translateLocation(opt.name_th, "ru") || opt.label_en;
  }

  return Array.from(areaMap.values()).sort((a, b) => b.count - a.count);
}

function getAreaLabel(opt: DynamicAreaOption, lang: "th" | "en" | "cn" | "ru"): string {
  if (lang === "en") return opt.label_en || opt.name_th;
  if (lang === "cn") return opt.label_cn || opt.label_en || opt.name_th;
  if (lang === "ru") return opt.label_ru || opt.label_en || opt.name_th;
  return opt.name_th;
}

/** Fallback only: used when Bangkok properties have no popular_area set */
const BANGKOK_ZONE_CATALOG = [
  {
    key: "sukhumvit_asoke_thonglor",
    label_th: "สุขุมวิท / อโศก / ทองหล่อ",
    label_en: "Sukhumvit / Asoke / Thonglor",
    label_cn: "素坤逸 / 阿速 / 通罗",
    label_ru: "Сукхумвит / Асок / Тонглор",
    keywords: [
      "sukhumvit", "สุขุมวิท", "thonglor", "thong lo", "ทองหล่อ", "ekkamai", "ekamai", "เอกมัย",
      "asoke", "asok", "อโศก", "phrom phong", "พร้อมพงษ์", "nana", "นานา", "phra khanong", "พระโขนง",
      "on nut", "อ่อนนุช", "watthana", "วัฒนา", "klong toei", "คลองเตย", "punnawithi", "ปุณณวิถี"
    ],
  },
  {
    key: "sathorn_silom",
    label_th: "สาทร / สีลม / พระราม 4",
    label_en: "Sathorn / Silom / Rama 4",
    label_cn: "沙吞 / 是隆 / 拉玛四",
    label_ru: "Саторн / Силом / Рама 4",
    keywords: [
      "sathorn", "sathon", "สาทร", "silom", "สีลม", "bangrak", "bang rak", "บางรัก",
      "chong nonsi", "ช่องนนทรี", "surasak", "สุรศักดิ์", "saladaeng", "ศาลาแดง",
      "lumpini", "lumphini", "ลุมพินี", "rama 4", "พระราม 4", "sam yan", "สามย่าน"
    ],
  },
  {
    key: "rama9_ratchada",
    label_th: "พระราม 9 / รัชดา / ห้วยขวาง",
    label_en: "Rama 9 / Ratchada / Huai Khwang",
    label_cn: "拉玛九 / 辉煌",
    label_ru: "Рама 9 / Ратчада",
    keywords: [
      "rama 9", "rama ix", "พระราม 9", "พระรามเก้า", "ratchada", "รัชดา", "huai khwang", "ห้วยขวาง",
      "thailand cultural", "ศูนย์วัฒนธรรม", "sutthisan", "สุทธิสาร", "din daeng", "ดินแดง"
    ],
  },
  {
    key: "ari_phayathai_chatuchak",
    label_th: "อารีย์ / พญาไท / จตุจักร",
    label_en: "Ari / Phaya Thai / Chatuchak",
    label_cn: "阿里 / 披耶泰 / 乍都乍",
    label_ru: "Ари / Пхая Тхай / Чатучак",
    keywords: [
      "ari", "อารีย์", "phaya thai", "phayathai", "พญาไท", "sanampao", "สนามเป้า",
      "chatuchak", "จตุจักร", "mo chit", "หมอชิต", "saphan khwai", "สะพานควาย", "ratchathewi", "ราชเทวี", "lat phrao", "ลาดพร้าว"
    ],
  },
  {
    key: "riverside_charoenkrung",
    label_th: "ริมแม่น้ำ / เจริญกรุง / ธนบุรี",
    label_en: "Riverside / Charoenkrung",
    label_cn: "湄南河畔 / 石龙军",
    label_ru: "Риверсайд / Чароенкрунг",
    keywords: [
      "riverside", "charoen krung", "charoenkrung", "เจริญกรุง", "iconsiam", "ไอคอนสยาม",
      "thonburi", "ธนบุรี", "khlong san", "คลองสาน", "charoen nakhon", "เจริญนคร", "rama 3", "พระราม 3"
    ],
  },
  {
    key: "bangna_srinakarin",
    label_th: "บางนา / ศรีนครินทร์",
    label_en: "Bangna / Srinakarin",
    label_cn: "邦纳 / 诗纳卡琳",
    label_ru: "Бангна / Сринакарин",
    keywords: [
      "bangna", "bang na", "บางนา", "srinakarin", "ศรีนครินทร์", "udom suk", "อุดมสุข",
      "bearing", "แบริ่ง", "lasalle", "ลาซาล", "mega bangna", "เมกาบางนา", "prawet", "ประเวศ"
    ],
  },
];

async function sendQuestionnairePurposeStep(
  senderId: string,
  source: MetaPlatform,
  lang: "th" | "en" | "cn" | "ru",
  isBangkok: boolean
) {
  const q1Text =
    lang === "en"
      ? `We'd love to help you find your ideal property in ${isBangkok ? "Bangkok" : "Phuket"}! Are you looking to Rent or Buy? ✨`
      : lang === "cn"
      ? `很高兴为您服务！为了精准为您推荐${isBangkok ? "曼谷" : "普吉岛"}房源，请问您打算租房还是买房呢？✨`
      : lang === "ru"
      ? `Рады помочь вам найти жилье в ${isBangkok ? "Бангкоке" : "Пхукете"}! ✨ Вы планируете арендовать или купить?`
      : `ยินดีให้บริการค่ะ ✨ เพื่อแนะนำอสังหาฯ ใน${isBangkok ? "กรุงเทพฯ" : "ภูเก็ต"}ที่ตรงใจที่สุด คุณลูกค้าสนใจเช่า หรือ ซื้อดีคะ?`;

  const purposeReplies = [
    {
      content_type: "text" as const,
      title: lang === "en" ? "🏡 Rent" : lang === "cn" ? "🏡 租房 (Rent)" : lang === "ru" ? "🏡 Аренда" : "🏡 เช่า (Rent)",
      payload: "Q_ANS_PURPOSE_rent",
    },
    {
      content_type: "text" as const,
      title: lang === "en" ? "💰 Buy" : lang === "cn" ? "💰 买房 (Buy)" : lang === "ru" ? "💰 Покупка" : "💰 ซื้อ (Buy)",
      payload: "Q_ANS_PURPOSE_sale",
    },
    {
      content_type: "text" as const,
      title: lang === "en" ? "✨ Both / Either" : lang === "cn" ? "✨ 都可以 (Both)" : lang === "ru" ? "✨ И то, и другое" : "✨ ได้ทั้งสอง (Both)",
      payload: "Q_ANS_PURPOSE_both",
    },
  ];

  await sendMetaQuickReplies(senderId, q1Text, purposeReplies, source);
}

/**
 * Smart Match Questionnaire: Interactive 3-step requirement intake
 * State stored in Redis with 15-minute TTL.
 * Budget answers stored separately in client_budget_range (never overwriting ad click price).
 * HOT Lead Alert bypasses any previous sender cooldowns.
 * Relaxed search fallback ensures carousel is never empty.
 */
async function handleSmartMatchQuestionnaire(
  senderId: string,
  source: MetaPlatform,
  leadId: string | undefined,
  payload: string,
) {
  const stateKey = `questionnaire_state:${senderId}`;

  // Parse action from payload
  if (payload.startsWith("START_QUESTIONNAIRE_")) {
    const lang = (payload.replace("START_QUESTIONNAIRE_", "") || "th") as "th" | "en" | "cn" | "ru";
    // Persist language preference in Redis (30 days TTL)
    await safeRedisSet(`user_preferred_lang:${senderId}`, lang, 86400 * 30);

    // Check if user came from a specific ad/property province
    const cachedProv = await safeRedisGet(`lead_ad_province:${senderId}`);
    if (cachedProv === "bangkok" || cachedProv === "phuket") {
      // Known province from ad click -> skip Question 0 and jump directly to Question 1: Purpose
      await safeRedisSet(
        stateKey,
        JSON.stringify({ step: "purpose", lang, answers: { province: cachedProv } }),
        900
      );
      await sendQuestionnairePurposeStep(senderId, source, lang, cachedProv === "bangkok");
      return;
    }

    // No ad province cached -> Prompt Question 0: Destination / Province
    await safeRedisSet(
      stateKey,
      JSON.stringify({ step: "province", lang, answers: {} }),
      900
    );

    const q0Text =
      lang === "en"
        ? "Welcome to VC Connect Asset! ✨ Which city are you looking for property in?"
        : lang === "cn"
        ? "欢迎咨询 VC Connect Asset！✨ 请问您想在哪座城市寻找房源呢？"
        : lang === "ru"
        ? "Добро пожаловать в VC Connect Asset! ✨ В каком городе вы ищете недвижимость?"
        : "ยินดีต้อนรับสู่ VC Connect Asset ค่ะ ✨ คุณลูกค้าสนใจหาอสังหาฯ ในทำเลจังหวัดใดคะ?";

    const provReplies = [
      {
        content_type: "text" as const,
        title: lang === "en" ? "🏙️ Bangkok" : lang === "cn" ? "🏙️ 曼谷 (Bangkok)" : lang === "ru" ? "🏙️ Бангкок" : "🏙️ กรุงเทพฯ (Bangkok)",
        payload: "Q_ANS_PROV_bangkok",
      },
      {
        content_type: "text" as const,
        title: lang === "en" ? "🏖️ Phuket" : lang === "cn" ? "🏖️ 普吉岛 (Phuket)" : lang === "ru" ? "🏖️ Пхукет" : "🏖️ ภูเก็ต (Phuket)",
        payload: "Q_ANS_PROV_phuket",
      },
    ];

    await sendMetaQuickReplies(senderId, q0Text, provReplies, source);
    return;
  }

  // Retrieve existing state
  const rawState = await safeRedisGet(stateKey);
  let state: { step: string; lang: "th" | "en" | "cn" | "ru"; answers: Record<string, string> } = {
    step: "purpose",
    lang: "th",
    answers: {},
  };

  if (rawState) {
    try {
      state = typeof rawState === "string" ? JSON.parse(rawState) : rawState;
    } catch (e) {
      // fallback
    }
  }
  state.answers = state.answers || {};

  let lang = state.lang;
  if (!lang || lang === "th") {
    const cachedLang = await safeRedisGet(`user_preferred_lang:${senderId}`);
    if (cachedLang && ["th", "en", "cn", "ru"].includes(cachedLang)) {
      lang = cachedLang as "th" | "en" | "cn" | "ru";
      state.lang = lang;
    } else {
      lang = "th";
    }
  }

  const settings = await getSiteSettings();

  // Answer 0 (Province: Bangkok vs Phuket) -> Proceed to Question 1 (Purpose: Rent vs Buy)
  if (payload.startsWith("Q_ANS_PROV_")) {
    const provVal = payload.replace("Q_ANS_PROV_", "");
    const chosenProv = provVal === "bangkok" ? "bangkok" : "phuket";
    state.answers.province = chosenProv;
    state.step = "purpose";
    state.lang = lang;
    await safeRedisSet(`lead_ad_province:${senderId}`, chosenProv, 86400 * 7);
    await safeRedisSet(stateKey, JSON.stringify(state), 900);

    await sendQuestionnairePurposeStep(senderId, source, lang, chosenProv === "bangkok");
    return;
  }

  // Answer 1 (Purpose: Rent vs Buy) -> Proceed to Question 2 (Budget based on purpose & province)
  if (payload.startsWith("Q_ANS_PURPOSE_")) {
    const purposeVal = payload.replace("Q_ANS_PURPOSE_", "");
    state.answers.purpose = purposeVal;
    state.step = "budget";
    state.lang = lang;
    await safeRedisSet(stateKey, JSON.stringify(state), 900);

    const isBangkok = state.answers.province === "bangkok";
    let q2Text = "";
    let budgetReplies: Array<{ content_type: "text"; title: string; payload: string }> = [];

    if (purposeVal === "rent") {
      q2Text = isBangkok
        ? (lang === "en"
            ? "What is your preferred monthly rental budget in Bangkok? 💰"
            : lang === "cn"
            ? "请问您在曼谷的月租金预算大概是多少呢？💰"
            : lang === "ru"
            ? "Какой у вас примерный бюджет на аренду в месяц в Бангкоке? 💰"
            : "งบประมาณค่าเช่าต่อเดือนในกรุงเทพฯ ที่คุณลูกค้าตั้งไว้ประมาณเท่าไหร่ดีคะ? 💰")
        : (lang === "en"
            ? "What is your preferred monthly rental budget in Phuket? 💰"
            : lang === "cn"
            ? "请问您在普吉岛的月租金预算大概是多少呢？💰"
            : lang === "ru"
            ? "Какой у вас примерный бюджет на аренду в месяц на Пхукете? 💰"
            : "งบประมาณค่าเช่าต่อเดือนในภูเก็ตที่คุณลูกค้าตั้งไว้ประมาณเท่าไหร่ดีคะ? 💰");

      const rentSuffix = lang === "en" ? "/mo" : lang === "cn" ? "/月" : lang === "ru" ? "/мес." : " บ./ด.";

      budgetReplies = isBangkok
        ? [
            {
              content_type: "text" as const,
              title: lang === "th" ? "< 25,000 บ./ด." : `< ฿25k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_lt25k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "25k - 50k บ." : `฿25k - ฿50k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_25k_50k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "50k - 100k บ." : `฿50k - ฿100k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_50k_100k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "> 100,000 บ./ด." : `> ฿100k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_gt100k",
            },
          ]
        : [
            {
              content_type: "text" as const,
              title: lang === "th" ? "< 50,000 บ./ด." : `< ฿50k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_lt50k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "50k - 150k บ." : `฿50k - ฿150k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_50k_150k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "150k - 250k บ." : `฿150k - ฿250k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_150k_250k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "> 250,000 บ./ด." : `> ฿250k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_gt250k",
            },
          ];
    } else if (purposeVal === "sale") {
      q2Text = isBangkok
        ? (lang === "en"
            ? "What is your target purchase budget in Bangkok? 💰"
            : lang === "cn"
            ? "请问您在曼谷的购房总预算大概是多少呢？💰"
            : lang === "ru"
            ? "Какой у вас примерный бюджет на покупку в Бангкоке? 💰"
            : "งบประมาณสำหรับการซื้อในกรุงเทพฯ ที่คุณลูกค้าตั้งไว้ประมาณเท่าไหร่ดีคะ? 💰")
        : (lang === "en"
            ? "What is your target purchase budget in Phuket? 💰"
            : lang === "cn"
            ? "请问您在普吉岛的购房总预算大概是多少呢？💰"
            : lang === "ru"
            ? "Какой у вас примерный бюджет на покупку на Пхукете? 💰"
            : "งบประมาณสำหรับการซื้อในภูเก็ตที่คุณลูกค้าตั้งไว้ประมาณเท่าไหร่ดีคะ? 💰");

      budgetReplies = isBangkok
        ? [
            {
              content_type: "text" as const,
              title: lang === "th" ? "< 5 ล้านบาท" : "< ฿5M",
              payload: "Q_ANS_BUDGET_sale_lt5m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "5 - 10 ล้านบาท" : "฿5M - ฿10M",
              payload: "Q_ANS_BUDGET_sale_5m_10m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "10 - 20 ล้านบาท" : "฿10M - ฿20M",
              payload: "Q_ANS_BUDGET_sale_10m_20m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "> 20 ล้านขึ้นไป" : "> ฿20M",
              payload: "Q_ANS_BUDGET_sale_gt20m",
            },
          ]
        : [
            {
              content_type: "text" as const,
              title: lang === "th" ? "< 10 ล้านบาท" : "< ฿10M",
              payload: "Q_ANS_BUDGET_sale_lt10m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "10 - 20 ล้านบาท" : "฿10M - ฿20M",
              payload: "Q_ANS_BUDGET_sale_10m_20m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "20 - 40 ล้านบาท" : "฿20M - ฿40M",
              payload: "Q_ANS_BUDGET_sale_20m_40m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "> 40 ล้านขึ้นไป" : "> ฿40M",
              payload: "Q_ANS_BUDGET_sale_gt40m",
            },
          ];
    } else {
      q2Text =
        lang === "en"
          ? `What is your target budget range in ${isBangkok ? "Bangkok" : "Phuket"}? 💰`
          : lang === "cn"
          ? `请问您在${isBangkok ? "曼谷" : "普吉岛"}的预算范围大概是多少呢？💰`
          : lang === "ru"
          ? `Какой у вас примерный бюджет в ${isBangkok ? "Бангкоке" : "Пхукете"}? 💰`
          : `งบประมาณใน${isBangkok ? "กรุงเทพฯ" : "ภูเก็ต"}ที่คุณลูกค้าตั้งไว้ประมาณเท่าไหร่ดีคะ? 💰`;

      const tRent = lang === "en" ? "Rent" : lang === "cn" ? "租" : lang === "ru" ? "Аренда" : "เช่า";
      const tBuy = lang === "en" ? "Buy" : lang === "cn" ? "买" : lang === "ru" ? "Покупка" : "ซื้อ";
      const rentSuffix = lang === "en" ? "/mo" : lang === "cn" ? "/月" : lang === "ru" ? "" : "/ด.";

      budgetReplies = isBangkok
        ? [
            {
              content_type: "text" as const,
              title: lang === "th" ? "เช่า < 50k/ด." : `${tRent} < ฿50k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_lt50k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "เช่า > 50k/ด." : `${tRent} > ฿50k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_gt50k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "ซื้อ < 10 ล้าน" : `${tBuy} < ฿10M`.substring(0, 20),
              payload: "Q_ANS_BUDGET_sale_lt10m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "ซื้อ > 10 ล้าน" : `${tBuy} > ฿10M`.substring(0, 20),
              payload: "Q_ANS_BUDGET_sale_gt10m",
            },
          ]
        : [
            {
              content_type: "text" as const,
              title: lang === "th" ? "เช่า < 100k/ด." : `${tRent} < ฿100k${rentSuffix}`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_lt100k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "เช่า 100k-250k" : `${tRent} ฿100k-฿250k`.substring(0, 20),
              payload: "Q_ANS_BUDGET_rent_100k_250k",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "ซื้อ < 20 ล้าน" : `${tBuy} < ฿20M`.substring(0, 20),
              payload: "Q_ANS_BUDGET_sale_lt20m",
            },
            {
              content_type: "text" as const,
              title: lang === "th" ? "ซื้อ > 20 ล้าน" : `${tBuy} > ฿20M`.substring(0, 20),
              payload: "Q_ANS_BUDGET_sale_gt20m",
            },
          ];
    }

    await sendMetaQuickReplies(senderId, q2Text, budgetReplies, source);
    return;
  }

  // Answer 2 (Budget) -> Proceed to Question 3 (Location / Zone)
  if (payload.startsWith("Q_ANS_BUDGET_")) {
    const budgetVal = payload.replace("Q_ANS_BUDGET_", "");
    state.answers.budget = budgetVal;
    state.step = "zone";
    state.lang = lang;
    await safeRedisSet(stateKey, JSON.stringify(state), 900);

    const isBangkok = state.answers.province === "bangkok";
    const q3Text = isBangkok
      ? (lang === "en"
          ? "Great! Which neighborhood or zone in Bangkok do you prefer? 📍"
          : lang === "cn"
          ? "很好！请问您喜欢曼谷的哪个区域呢？📍"
          : lang === "ru"
          ? "Отлично! В каком районе Бангкока вы предпочитаете жить? 📍"
          : "รับทราบค่ะ! ชอบทำเลโซนไหนในกรุงเทพฯ เป็นพิเศษคะ? 📍")
      : (lang === "en"
          ? "Great! Which location in Phuket do you prefer? 📍"
          : lang === "cn"
          ? "很好！请问您喜欢普吉岛的哪个区域呢？📍"
          : lang === "ru"
          ? "Отлично! В каком районе Пхукета вы предпочитаете жить? 📍"
          : "รับทราบค่ะ! ชอบทำเลโซนไหนในภูเก็ตเป็นพิเศษคะ? 📍");

    const supabase = createAdminClient() as any;
    const purpose = state.answers.purpose || (budgetVal.startsWith("sale") ? "sale" : "rent");
    const activeCatalog = isBangkok ? BANGKOK_ZONE_CATALOG : PHUKET_ZONE_CATALOG;

    const anyZoneTitle = isBangkok
      ? (lang === "en" ? "Any Zone in BKK" : lang === "cn" ? "曼谷全区" : lang === "ru" ? "Весь Бангкок" : "ทุกโซนใน กทม.")
      : (lang === "en" ? "Any Zone in Phuket" : lang === "cn" ? "普吉全区" : lang === "ru" ? "Любой район" : "ทุกโซนในภูเก็ต");

    // 📍 Pull zones directly from REAL active inventory (Bangkok & Phuket)
    let dynamicAreaReplies: Array<{ content_type: "text"; title: string; payload: string }> = [];
    try {
      const dynamicAreas = await getAreasFromInventory(
        supabase,
        purpose,
        isBangkok ? BKK_VICINITY_PROVINCES : PHUKET_PROVINCES,
        isBangkok ? undefined : PHUKET_PROPERTY_TYPES,
      );
      dynamicAreaReplies = dynamicAreas
        .filter((a) => `Q_ANS_ZONE_PA_${a.name_th}`.length <= 1000)
        .slice(0, 12) // Messenger allows max 13 quick replies (+1 "Any Zone")
        .map((a) => ({
          content_type: "text" as const,
          title: getAreaLabel(a, lang).substring(0, 20),
          payload: `Q_ANS_ZONE_PA_${a.name_th}`,
        }));
    } catch (e) {
      console.warn("[Meta Webhook] Error loading dynamic areas:", e);
    }

    // Fallback only if dynamic inventory lookup returned 0 zones (e.g. initial setup)
    const catalogFallbackReplies = activeCatalog.slice(0, 5).map((z) => {
      const rawTitle =
        lang === "en"
          ? z.label_en
          : lang === "cn"
          ? z.label_cn
          : lang === "ru"
          ? z.label_ru
          : z.label_th;
      return {
        content_type: "text" as const,
        title: rawTitle.substring(0, 20),
        payload: `Q_ANS_ZONE_${z.key}`,
      };
    });

    const zoneReplies = [
      ...(dynamicAreaReplies.length > 0 ? dynamicAreaReplies : catalogFallbackReplies),
      {
        content_type: "text" as const,
        title: anyZoneTitle.substring(0, 20),
        payload: `Q_ANS_ZONE_any`,
      },
    ];

    await sendMetaQuickReplies(senderId, q3Text, zoneReplies, source);
    return;
  }

  // Answer 3 (Zone) -> Proceed to Question 4 (Bedrooms)
  if (payload.startsWith("Q_ANS_ZONE_")) {
    const zoneVal = payload.replace("Q_ANS_ZONE_", "");
    state.answers.zone = zoneVal;
    state.step = "bedrooms";
    state.lang = lang;
    await safeRedisSet(stateKey, JSON.stringify(state), 900);

    const isBangkok = state.answers.province === "bangkok";
    const q4Text = isBangkok
      ? (lang === "en"
          ? "Almost done! How many bedrooms are you looking for in Bangkok? 🛏️"
          : lang === "cn"
          ? "最后一步！请问您需要几间卧室？🛏️"
          : lang === "ru"
          ? "И последнее! Сколько спален вам необходимо? 🛏️"
          : "ข้อสุดท้ายค่ะ ต้องการห้องขนาดกี่ห้องนอนดีคะ? 🛏️")
      : (lang === "en"
          ? "Almost done! How many bedrooms are you looking for in Phuket? 🛏️"
          : lang === "cn"
          ? "最后一步！请问您需要几间卧室？🛏️"
          : lang === "ru"
          ? "И последнее! Сколько спален вам необходимо? 🛏️"
          : "ข้อสุดท้ายค่ะ ต้องการวิลล่าขนาดกี่ห้องนอนดีคะ? 🛏️");

    const bedReplies = isBangkok
      ? [
          { content_type: "text" as const, title: lang === "en" ? "Studio / 1 Bed" : lang === "cn" ? "开间/1卧" : lang === "ru" ? "Студия / 1 сп." : "Studio / 1 นอน", payload: `Q_ANS_BEDS_1` },
          { content_type: "text" as const, title: lang === "en" ? "2 Bedrooms" : lang === "cn" ? "2 间卧室" : lang === "ru" ? "2 спальни" : "2 ห้องนอน", payload: `Q_ANS_BEDS_2` },
          { content_type: "text" as const, title: lang === "en" ? "3+ Bedrooms" : lang === "cn" ? "3+ 间卧室" : lang === "ru" ? "3+ спальни" : "3+ ห้องนอน", payload: `Q_ANS_BEDS_3+` },
        ]
      : [
          { content_type: "text" as const, title: lang === "en" ? "1-2 Bedrooms" : lang === "cn" ? "1-2 间卧室" : lang === "ru" ? "1-2 спальни" : "1 - 2 ห้องนอน", payload: `Q_ANS_BEDS_1-2` },
          { content_type: "text" as const, title: lang === "en" ? "3 Bedrooms" : lang === "cn" ? "3 间卧室" : lang === "ru" ? "3 спальни" : "3 ห้องนอน", payload: `Q_ANS_BEDS_3` },
          { content_type: "text" as const, title: lang === "en" ? "4+ Bedrooms" : lang === "cn" ? "4+ 间卧室" : lang === "ru" ? "4+ спальни" : "4+ ห้องนอน", payload: `Q_ANS_BEDS_4+` },
        ];

    await sendMetaQuickReplies(senderId, q4Text, bedReplies, source);
    return;
  }

  // Answer 4 (Bedrooms) -> Finish questionnaire & Deliver results + HOT Alert
  if (payload.startsWith("Q_ANS_BEDS_")) {
    const bedsVal = payload.replace("Q_ANS_BEDS_", "");
    state.answers.bedrooms = bedsVal;

    const customBudgetOpts = settings.questionnaire_budget_options || [];
    const customZoneOpts = settings.questionnaire_zone_options || [];

    let displayBudgetLabel = "N/A";
    let minBudget: number | null = null;
    let maxBudget: number | null = null;
    let isSaleBudget = false;

    const bVal = state.answers.budget || "";
    if (bVal === "rent_lt25k") {
      displayBudgetLabel = "< ฿25k/mo";
      maxBudget = 25000;
    } else if (bVal === "rent_25k_50k") {
      displayBudgetLabel = "฿25k - ฿50k/mo";
      minBudget = 25000;
      maxBudget = 50000;
    } else if (bVal === "rent_50k_100k") {
      displayBudgetLabel = "฿50k - ฿100k/mo";
      minBudget = 50000;
      maxBudget = 100000;
    } else if (bVal === "rent_gt100k") {
      displayBudgetLabel = "> ฿100k/mo";
      minBudget = 100000;
    } else if (bVal === "rent_gt50k") {
      displayBudgetLabel = "> ฿50k/mo";
      minBudget = 50000;
    } else if (bVal === "sale_lt5m") {
      displayBudgetLabel = "< ฿5M";
      maxBudget = 5000000;
      isSaleBudget = true;
    } else if (bVal === "sale_5m_10m") {
      displayBudgetLabel = "฿5M - ฿10M";
      minBudget = 5000000;
      maxBudget = 10000000;
      isSaleBudget = true;
    } else if (bVal === "sale_gt10m") {
      displayBudgetLabel = "> ฿10M";
      minBudget = 10000000;
      isSaleBudget = true;
    } else if (bVal === "rent_lt50k") {
      displayBudgetLabel = "< ฿50k/mo";
      maxBudget = 50000;
    } else if (bVal === "rent_50k_150k") {
      displayBudgetLabel = "฿50k - ฿150k/mo";
      minBudget = 50000;
      maxBudget = 150000;
    } else if (bVal === "rent_150k_250k") {
      displayBudgetLabel = "฿150k - ฿250k/mo";
      minBudget = 150000;
      maxBudget = 250000;
    } else if (bVal === "rent_gt250k") {
      displayBudgetLabel = "> ฿250k/mo";
      minBudget = 250000;
    } else if (bVal === "rent_lt100k") {
      displayBudgetLabel = "< ฿100k/mo";
      maxBudget = 100000;
    } else if (bVal === "rent_100k_250k") {
      displayBudgetLabel = "฿100k - ฿250k/mo";
      minBudget = 100000;
      maxBudget = 250000;
    } else if (bVal === "sale_lt10m") {
      displayBudgetLabel = "< ฿10M";
      maxBudget = 10000000;
      isSaleBudget = true;
    } else if (bVal === "sale_10m_20m") {
      displayBudgetLabel = "฿10M - ฿20M";
      minBudget = 10000000;
      maxBudget = 20000000;
      isSaleBudget = true;
    } else if (bVal === "sale_20m_40m") {
      displayBudgetLabel = "฿20M - ฿40M";
      minBudget = 20000000;
      maxBudget = 40000000;
      isSaleBudget = true;
    } else if (bVal === "sale_gt40m") {
      displayBudgetLabel = "> ฿40M";
      minBudget = 40000000;
      isSaleBudget = true;
    } else if (bVal === "sale_lt20m") {
      displayBudgetLabel = "< ฿20M";
      maxBudget = 20000000;
      isSaleBudget = true;
    } else if (bVal === "sale_gt20m") {
      displayBudgetLabel = "> ฿20M";
      minBudget = 20000000;
      isSaleBudget = true;
    } else if (bVal.startsWith("idx_")) {
      const bIdx = parseInt(bVal.replace("idx_", ""), 10);
      if (customBudgetOpts[bIdx]) {
        displayBudgetLabel = customBudgetOpts[bIdx].label;
        minBudget = customBudgetOpts[bIdx].min_price ?? null;
        maxBudget = customBudgetOpts[bIdx].max_price ?? null;
      } else {
        const defaultMap = [
          { label: "< ฿100k/mo", max: 100000 },
          { label: "฿100k - ฿200k", min: 100000, max: 200000 },
          { label: "฿200k - ฿350k", min: 200000, max: 350000 },
          { label: "> ฿350k/mo", min: 350000 },
        ];
        if (defaultMap[bIdx]) {
          displayBudgetLabel = defaultMap[bIdx].label;
          minBudget = (defaultMap[bIdx] as any).min ?? null;
          maxBudget = (defaultMap[bIdx] as any).max ?? null;
        }
      }
    } else {
      displayBudgetLabel = bVal || "N/A";
    }

    let purpose = state.answers.purpose || (isSaleBudget ? "sale" : "rent");
    if (bVal.startsWith("rent_")) {
      purpose = "rent";
    } else if (bVal.startsWith("sale_")) {
      purpose = "sale";
    }
    const displayPurposeLabel =
      purpose === "rent"
        ? (lang === "en" ? "Rent" : lang === "cn" ? "租房" : lang === "ru" ? "Аренда" : "เช่า (Rent)")
        : purpose === "sale"
        ? (lang === "en" ? "Buy" : lang === "cn" ? "买房" : lang === "ru" ? "Покупка" : "ซื้อ (Buy)")
        : (lang === "en" ? "Rent & Buy" : lang === "cn" ? "租售皆可" : lang === "ru" ? "Аренда/Покупка" : "เช่า/ซื้อ (ทั้งสอง)");

    const isBangkok = state.answers.province === "bangkok";
    const zoneCatalog = isBangkok ? BANGKOK_ZONE_CATALOG : PHUKET_ZONE_CATALOG;
    const defaultAnyZone = isBangkok
      ? (lang === "en" ? "Any Zone in Bangkok" : lang === "cn" ? "曼谷全区" : lang === "ru" ? "Весь Бангкок" : "ทุกโซนในกรุงเทพฯ (Any Zone)")
      : (lang === "en" ? "Any Zone in Phuket" : lang === "cn" ? "普吉全区" : lang === "ru" ? "Любой район" : "ทุกโซนในภูเก็ต (Any Zone)");

    let displayZoneLabel = defaultAnyZone;
    let targetZoneKeywords: string[] = [];
    let targetPopularArea: string | null = null;

    const zoneAnswer = state.answers.zone || "any";

    if (zoneAnswer === "any" || zoneAnswer === "idx_any" || zoneAnswer === "Any") {
      displayZoneLabel = defaultAnyZone;
      targetZoneKeywords = [];
    } else if (zoneAnswer.startsWith("PA_")) {
      // Dynamic popular area chosen from real inventory
      targetPopularArea = zoneAnswer.replace("PA_", "").trim();
      displayZoneLabel = lang === "th" ? targetPopularArea : (translateLocation(targetPopularArea, lang) || targetPopularArea);

      const cleanName = targetPopularArea.replace(/^(แขวง|ตำบล|เขต|อำเภอ)/, "").trim();
      const enName = translateLocation(targetPopularArea, "en");

      const paKeywords = new Set<string>();
      if (targetPopularArea) paKeywords.add(targetPopularArea);
      if (cleanName && cleanName !== targetPopularArea) paKeywords.add(cleanName);
      if (enName && enName !== targetPopularArea) {
        paKeywords.add(enName);
        const enNoSpace = enName.replace(/\s+/g, "");
        if (enNoSpace !== enName) paKeywords.add(enNoSpace);
      }

      // Also match against static catalogs to pull additional synonyms if available
      const catalogMatch = zoneCatalog.find(
        (z) =>
          z.label_th.includes(cleanName) ||
          (cleanName.length > 2 && z.keywords.some((kw) => kw.toLowerCase() === cleanName.toLowerCase())) ||
          (enName.length > 2 && z.keywords.some((kw) => kw.toLowerCase() === enName.toLowerCase()))
      );
      if (catalogMatch) {
        catalogMatch.keywords.forEach((kw) => paKeywords.add(kw));
      }

      targetZoneKeywords = Array.from(paKeywords);
    } else {
      const catalogMatch = zoneCatalog.find(z => z.key === zoneAnswer);
      if (catalogMatch) {
        displayZoneLabel =
          lang === "en"
            ? catalogMatch.label_en
            : lang === "cn"
            ? catalogMatch.label_cn
            : lang === "ru"
            ? catalogMatch.label_ru
            : catalogMatch.label_th;
        targetZoneKeywords = catalogMatch.keywords;
      } else if (zoneAnswer.startsWith("idx_")) {
        const zIdx = parseInt(zoneAnswer.replace("idx_", ""), 10);
        if (customZoneOpts[zIdx]) {
          displayZoneLabel = customZoneOpts[zIdx].label;
          targetZoneKeywords = customZoneOpts[zIdx].keywords || [customZoneOpts[zIdx].label];
        } else {
          const defaultZones = isBangkok
            ? [
                { label: "สุขุมวิท / อโศก / ทองหล่อ", kws: ["Sukhumvit", "Asoke", "Thonglor"] },
                { label: "สาทร / สีลม", kws: ["Sathorn", "Silom"] },
                { label: "พระราม 9 / รัชดา", kws: ["Rama 9", "Ratchada"] },
              ]
            : [
                { label: "ฉลอง / ราไวย์", kws: ["Chalong", "Rawai", "ฉลอง", "ราไวย์", "ในหาน"] },
                { label: "บางเทา / เชิงทะเล", kws: ["Bangtao", "Cherngtalay", "บางเทา", "เชิงทะเล", "ถลาง"] },
                { label: "กะทู้ / เมืองภูเก็ต", kws: ["Kathu", "Phuket Town", "กะทู้", "เมืองภูเก็ต"] },
              ];
          if (defaultZones[zIdx]) {
            displayZoneLabel = defaultZones[zIdx].label;
            targetZoneKeywords = defaultZones[zIdx].kws;
          }
        }
      }
    }

    // 1. Data Separation: Save actual client requirements in Lead profile
    const supabase = createAdminClient() as any;
    const siteUrl = getPublicSiteUrl();

    if (leadId) {
      try {
        const { data: leadRow } = await supabase
          .from("crm_leads_v3")
          .select("identity_id, utm_data")
          .eq("id", leadId)
          .single();

        const currentUtm = (leadRow?.utm_data as Record<string, any>) || {};
        const currentPrefs = (currentUtm.preferences as Record<string, any>) || {};

        await supabase
          .from("crm_leads_v3")
          .update({
            utm_data: {
              ...currentUtm,
              preferences: {
                ...currentPrefs,
                preferred_lang: lang,
                preferred_province: isBangkok ? "กรุงเทพมหานคร" : "ภูเก็ต",
                client_purpose: purpose,
                client_budget_range: displayBudgetLabel,
                preferred_zone: displayZoneLabel,
                preferred_bedrooms: state.answers.bedrooms,
                requirements_captured_at: new Date().toISOString(),
                requirements_source: "Smart Match Questionnaire",
              },
            },
          })
          .eq("id", leadId);

        if (leadRow?.identity_id) {
          const { data: idRow } = await supabase
            .from("identities_v3")
            .select("social_links")
            .eq("id", leadRow.identity_id)
            .single();

          const currentLinks = (idRow?.social_links as Record<string, any>) || {};
          await supabase
            .from("identities_v3")
            .update({
              social_links: {
                ...currentLinks,
                preferred_lang: lang,
              },
            })
            .eq("id", leadRow.identity_id);
        }
      } catch (err) {
        console.warn("[Meta Webhook] Error updating questionnaire preferences in Lead:", err);
      }
    }

    // 2. Clear questionnaire state but preserve user language preference
    await safeRedisSet(`user_preferred_lang:${senderId}`, lang, 86400 * 30);
    if (redis) {
      try {
        await redis.del(stateKey);
      } catch (e) {
        // fail-open
      }
    }

    // 3. HOT Lead Alert (BYPASS per-sender cooldown! Sent immediately to Telegram with Lead Name)
    const leadCrmUrl = `${siteUrl}/protected/admin/leads`;
    try {
      const leadInfo = await resolveLeadInfo(leadId, senderId);
      await sendAdminNotification(
        `🔥 <b>[HOT LEAD ALERT] ลูกค้าตอบ Requirement ครบแล้ว!</b>\n\n` +
        `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
        `📱 แพลตฟอร์ม: ${source}\n` +
        `🌐 ภาษา: <b>${lang.toUpperCase()}</b>\n` +
        `📍 <b>จังหวัด:</b> <b>${isBangkok ? "🏙️ กรุงเทพมหานคร (Bangkok)" : "🏖️ ภูเก็ต (Phuket)"}</b>\n` +
        `🎯 <b>ความต้องการ:</b> <b>${displayPurposeLabel}</b>\n` +
        `💰 <b>งบประมาณที่ลูกค้าแจ้งจริง:</b> <code>${displayBudgetLabel}</code>\n` +
        `📍 <b>โซนที่สนใจ:</b> <code>${displayZoneLabel}</code>\n` +
        `🛏️ <b>จำนวนห้องนอน:</b> <code>${state.answers.bedrooms}</code>\n\n` +
        `👉 <a href="${leadCrmUrl}">กดเปิดจัดการ Lead ในระบบ CRM ทันที</a>`
      );
    } catch (e) {
      console.error("[Meta Webhook] Error sending HOT Lead Telegram Alert:", e);
    }

    // 4. Multi-tier Query with Purpose + Budget preservation
    const targetProvinceFilter = isBangkok
      ? `province.in.(${BKK_VICINITY_PROVINCES.join(",")}),address_info->>province.ilike.%กรุงเทพ%,address_info->>province.ilike.%bangkok%,address_info->>th.ilike.%กรุงเทพ%,address_info->>en.ilike.%bangkok%`
      : "address_info->>province.ilike.%ภูเก็ต%,address_info->>province.ilike.%phuket%,address_info->>th.ilike.%ภูเก็ต%,address_info->>en.ilike.%phuket%,province.ilike.%ภูเก็ต%,province.ilike.%phuket%";

    // Tier 1 Query: Filter by Status + Purpose + Budget Range + Specific Zone
    let tier1Query = supabase
      .from("properties")
      .select(`
        id,
        slug,
        title,
        title_en,
        title_cn,
        title_ru,
        price,
        original_price,
        rental_price,
        original_rental_price,
        listing_type,
        images,
        bedrooms,
        bathrooms,
        size_sqm,
        status,
        address_info,
        project:projects(name)
      `)
      .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
      .or(targetProvinceFilter);

    if (!isBangkok) {
      tier1Query = tier1Query.in("property_type", ["POOL_VILLA", "HOUSE"]);
    }

    if (purpose === "rent") {
      tier1Query = tier1Query.in("listing_type", ["RENT", "SALE_AND_RENT"]);
    } else if (purpose === "sale") {
      tier1Query = tier1Query.in("listing_type", ["SALE", "SALE_AND_RENT"]);
    }

    const budgetOrParts: string[] = [];
    if (minBudget !== null || maxBudget !== null) {
      const min = minBudget ?? 0;
      if (purpose === "rent") {
        if (maxBudget !== null) {
          budgetOrParts.push(`and(rental_price.gte.${min},rental_price.lte.${maxBudget})`);
          budgetOrParts.push(`and(rental_price.is.null,original_rental_price.gte.${min},original_rental_price.lte.${maxBudget})`);
        } else {
          budgetOrParts.push(`rental_price.gte.${min}`);
          budgetOrParts.push(`and(rental_price.is.null,original_rental_price.gte.${min})`);
        }
      } else if (purpose === "sale") {
        if (maxBudget !== null) {
          budgetOrParts.push(`and(price.gte.${min},price.lte.${maxBudget})`);
          budgetOrParts.push(`and(price.is.null,original_price.gte.${min},original_price.lte.${maxBudget})`);
        } else {
          budgetOrParts.push(`price.gte.${min}`);
          budgetOrParts.push(`and(price.is.null,original_price.gte.${min})`);
        }
      } else {
        // Both
        if (maxBudget !== null) {
          budgetOrParts.push(`and(rental_price.gte.${min},rental_price.lte.${maxBudget})`);
          budgetOrParts.push(`and(price.gte.${min},price.lte.${maxBudget})`);
        } else {
          budgetOrParts.push(`rental_price.gte.${min}`);
          budgetOrParts.push(`price.gte.${min}`);
        }
      }
    }

    // Bedrooms filter with Smart Matching
    const bedsAnswer = state.answers.bedrooms;
    if (bedsAnswer === "1") {
      tier1Query = tier1Query.lte("bedrooms", 1);
    } else if (bedsAnswer === "2") {
      tier1Query = tier1Query.eq("bedrooms", 2);
    } else if (bedsAnswer === "3+") {
      tier1Query = tier1Query.gte("bedrooms", 3);
    } else if (bedsAnswer === "1-2") {
      tier1Query = tier1Query.gte("bedrooms", 1).lte("bedrooms", 2);
    } else if (bedsAnswer === "3") {
      tier1Query = tier1Query.gte("bedrooms", 3).lte("bedrooms", 4);
    } else if (bedsAnswer === "4+") {
      tier1Query = tier1Query.gte("bedrooms", 4);
    }

    // Zone filter across popular_area, district, subdistrict, and address_info
    const zoneOrParts: string[] = [];
    if (targetZoneKeywords.length > 0) {
      targetZoneKeywords.forEach((kw) => {
        const safeKw = kw.replace(/[(),."\\]/g, "").trim();
        if (safeKw) {
          zoneOrParts.push(`popular_area.ilike.%${safeKw}%`);
          zoneOrParts.push(`popular_area_en.ilike.%${safeKw}%`);
          zoneOrParts.push(`district.ilike.%${safeKw}%`);
          zoneOrParts.push(`subdistrict.ilike.%${safeKw}%`);
          zoneOrParts.push(`address_info->>th.ilike.%${safeKw}%`);
          zoneOrParts.push(`address_info->>en.ilike.%${safeKw}%`);
          zoneOrParts.push(`address_info->>district.ilike.%${safeKw}%`);
          zoneOrParts.push(`address_info->>subdistrict.ilike.%${safeKw}%`);
        }
      });
    }

    if (budgetOrParts.length > 0 && zoneOrParts.length > 0) {
      tier1Query = tier1Query.or(
        `and(or(${budgetOrParts.join(",")}),or(${zoneOrParts.join(",")}))`
      );
    } else if (budgetOrParts.length > 0) {
      tier1Query = tier1Query.or(budgetOrParts.join(","));
    } else if (zoneOrParts.length > 0) {
      tier1Query = tier1Query.or(zoneOrParts.join(","));
    }

    let { data: matchedProps } = await tier1Query.limit(5);
    let matchType: "exact" | "relaxed_zone" | "featured_fallback" = "exact";

    // Tier 2 Fallback: If no units in selected zone, relax zone but KEEP PURPOSE AND BUDGET!
    if (!matchedProps || matchedProps.length === 0) {
      if (targetZoneKeywords.length > 0 || targetPopularArea) {
        console.log(`[Meta Webhook] No units found in selected zone ${state.answers.zone} within budget. Relaxing zone while preserving purpose and budget.`);
        let tier2Query = supabase
          .from("properties")
          .select(`
            id,
            slug,
            title,
            title_en,
            title_cn,
            title_ru,
            price,
            original_price,
            rental_price,
            original_rental_price,
            listing_type,
            images,
            bedrooms,
            bathrooms,
            size_sqm,
            status,
            address_info,
            project:projects(name)
          `)
          .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
          .or(targetProvinceFilter);

        if (!isBangkok) {
          tier2Query = tier2Query.in("property_type", ["POOL_VILLA", "HOUSE"]);
        }

        if (purpose === "rent") {
          tier2Query = tier2Query.in("listing_type", ["RENT", "SALE_AND_RENT"]);
        } else if (purpose === "sale") {
          tier2Query = tier2Query.in("listing_type", ["SALE", "SALE_AND_RENT"]);
        }

        if (budgetOrParts.length > 0) {
          tier2Query = tier2Query.or(budgetOrParts.join(","));
        }

        if (bedsAnswer === "1") {
          tier2Query = tier2Query.lte("bedrooms", 1);
        } else if (bedsAnswer === "2") {
          tier2Query = tier2Query.eq("bedrooms", 2);
        } else if (bedsAnswer === "3+") {
          tier2Query = tier2Query.gte("bedrooms", 3);
        } else if (bedsAnswer === "1-2") {
          tier2Query = tier2Query.gte("bedrooms", 1).lte("bedrooms", 2);
        } else if (bedsAnswer === "3") {
          tier2Query = tier2Query.gte("bedrooms", 3).lte("bedrooms", 4);
        } else if (bedsAnswer === "4+") {
          tier2Query = tier2Query.gte("bedrooms", 4);
        }

        const { data: budgetProps } = await tier2Query.limit(5);
        if (budgetProps && budgetProps.length > 0) {
          matchedProps = budgetProps;
          matchType = "relaxed_zone";
        }
      }
    }

    // Tier 3 Fallback: If still no units, fallback to Top Featured properties OF THE SAME PURPOSE!
    if (!matchedProps || matchedProps.length === 0) {
      console.log(`[Meta Webhook] No units matched budget or zone. Falling back to Featured properties for province: ${state.answers.province}, purpose: ${purpose}.`);
      let featuredQuery = supabase
        .from("properties")
        .select(`
          id,
          slug,
          title,
          title_en,
          title_cn,
          title_ru,
          price,
          original_price,
          rental_price,
          original_rental_price,
          listing_type,
          images,
          bedrooms,
          bathrooms,
          size_sqm,
          status,
          address_info,
          project:projects(name)
        `)
        .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
        .or(targetProvinceFilter);

      if (!isBangkok) {
        featuredQuery = featuredQuery.in("property_type", ["POOL_VILLA", "HOUSE"]);
      }

      if (purpose === "rent") {
        featuredQuery = featuredQuery.in("listing_type", ["RENT", "SALE_AND_RENT"]);
      } else if (purpose === "sale") {
        featuredQuery = featuredQuery.in("listing_type", ["SALE", "SALE_AND_RENT"]);
      }

      const { data: featuredProps } = await featuredQuery
        .order("is_featured", { ascending: false, nullsFirst: false })
        .limit(5);

      matchedProps = featuredProps || [];
      matchType = "featured_fallback";
    }

    // Send context-aware completion message reflecting the ACTUAL result
    const cityLabel = isBangkok
      ? (lang === "en" ? "Bangkok" : lang === "cn" ? "曼谷" : lang === "ru" ? "Бангкоке" : "กรุงเทพฯ")
      : (lang === "en" ? "Phuket" : lang === "cn" ? "普吉岛" : lang === "ru" ? "Пхукете" : "ภูเก็ต");
    const propertyTypeLabel = isBangkok
      ? (lang === "en" ? "properties" : lang === "cn" ? "房源" : lang === "ru" ? "недвижимость" : "อสังหาฯ")
      : (lang === "en" ? "villas" : lang === "cn" ? "别墅" : lang === "ru" ? "виллы" : "วิลล่า");

    let completionMsg = "";
    if (matchType === "exact") {
      completionMsg =
        lang === "en"
          ? `Thank you! 😊 We found ${cityLabel} ${propertyTypeLabel} matching your preferences (${displayBudgetLabel}, ${bedsAnswer} beds). Take a look below:`
          : lang === "cn"
          ? `非常感谢！😊 我们为您找到了${cityLabel}符合要求的精选${propertyTypeLabel}（${displayBudgetLabel}，${bedsAnswer}卧）。请查看下方推荐：`
          : lang === "ru"
          ? `Спасибо! 😊 Мы подобрали варианты в ${cityLabel} по вашим параметрам (${displayBudgetLabel}, ${bedsAnswer} сп.). Посмотрите варианты ниже:`
          : `ขอบคุณสำหรับข้อมูลค่ะ! 😊 ระบบคัดสรร${propertyTypeLabel}ใน${cityLabel}ที่ตรงกับงบประมาณและทำเลที่คุณเลือกมาให้ชมด้านล่างนี้นะคะ 👇`;
    } else if (matchType === "relaxed_zone") {
      completionMsg =
        lang === "en"
          ? `Thank you! 😊 Currently there are no available units in your chosen zone within ${displayBudgetLabel}. Here are great ${cityLabel} options in other prime areas:`
          : lang === "cn"
          ? `非常感谢！😊 您所选区域当前在 ${displayBudgetLabel} 预算内暂无空房。为您推荐${cityLabel}其他优质地段房源：`
          : lang === "ru"
          ? `Спасибо! 😊 В выбранном районе сейчас нет свободных вариантов в бюджете ${displayBudgetLabel}. Предлагаем отличные варианты в других районах ${cityLabel}:`
          : `ขอบคุณค่ะ! 😊 ในโซนที่คุณเลือกขณะนี้ยังไม่มีห้องว่างในช่วงงบ ${displayBudgetLabel} พอดี แอดมินจึงคัดสรรทรัพย์ในทำเลเด่นอื่นของ${cityLabel}ที่อยู่ในงบมาให้ชมแทนนะคะ 👇`;
    } else {
      completionMsg =
        lang === "en"
          ? `Thank you! 😊 Our property consultant has received your requirements (${displayBudgetLabel}, ${displayZoneLabel}) and will search our offline network for you shortly.\n\nMeanwhile, here are our most popular featured properties in ${cityLabel}:`
          : lang === "cn"
          ? `非常感谢！😊 我们的专业顾问已收到您的找房要求（${displayBudgetLabel}，${displayZoneLabel}），并将尽快为您跟进。\n\n在此期间，为您推荐${cityLabel}目前最受欢迎的精选房源：`
          : lang === "ru"
          ? `Спасибо! 😊 Наш консультант получил ваши параметры (${displayBudgetLabel}, ${displayZoneLabel}) и скоро свяжется с вами.\n\nА пока предлагаем взглянуть на самые популярные варианты в ${cityLabel}:`
          : `ขอบคุณสำหรับข้อมูลค่ะ! 😊 ทีมงานได้รับเงื่อนไขของคุณลูกค้าเรียบร้อยแล้วค่ะ และกำลังประสานงานค้นหาทรัพย์ที่ตรงใจให้อย่างเร่งด่วนนะคะ\n\nระหว่างนี้ขอแนะนำทรัพย์ไฮไลท์ยอดนิยมของ${cityLabel}มาให้ชมด้านล่างนี้ค่ะ 👇`;
    }

    const targetProvinceSlug = isBangkok ? "bangkok" : "phuket";
    const listingTypeParam =
      purpose === "rent"
        ? "&listing_type=RENT"
        : purpose === "sale"
        ? "&listing_type=SALE"
        : "";
    const allPropsUrl = `${siteUrl}/properties?province=${targetProvinceSlug}${listingTypeParam}`;

    const viewAllWebsiteText =
      lang === "en"
        ? `\n\n🌐 View all properties: ${allPropsUrl}`
        : lang === "cn"
        ? `\n\n🌐 在官网查看全部房源: ${allPropsUrl}`
        : lang === "ru"
        ? `\n\n🌐 Все варианты на сайте: ${allPropsUrl}`
        : `\n\n🌐 ดูทรัพย์ทั้งหมดในเว็บไซต์: ${allPropsUrl}`;

    completionMsg += viewAllWebsiteText;

    await sendMetaMessage(senderId, completionMsg, source);

    if (matchedProps && matchedProps.length > 0) {
      const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : lang === "ru" ? "Продажа" : "售";
      const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : lang === "ru" ? "Аренда" : "租";
      const tBed = lang === "th" ? "นอน" : lang === "en" ? "bed" : lang === "ru" ? "спальни" : "卧";
      const tSqm = lang === "th" ? "ตร.ม." : "sqm";
      const tViewBtn = lang === "th" ? "ดูรายละเอียด" : lang === "en" ? "View Details" : lang === "cn" ? "查看详情" : "Подробнее";
      const tBookBtn = lang === "th" ? "นัดดูหลังนี้" : lang === "en" ? "Book Viewing" : lang === "cn" ? "预约看房" : "На просмотр";
      const tAllBtn = lang === "en" ? "🌐 All Properties" : lang === "cn" ? "🌐 更多房源" : lang === "ru" ? "🌐 Все варианты" : "🌐 ดูทรัพย์ทั้งหมด";

      const carouselCards = matchedProps.map((p: any) => {
        const images = parsePropertyImages(p.images);
        const imageUrl = images[0] || `${siteUrl}/images/luxury-villa.webp`;
        const propUrl = `${siteUrl}/properties/${p.slug || p.id}`;

        const rPrice = p.rental_price || p.original_rental_price;
        const sPrice = p.price || p.original_price;
        let priceText = rPrice ? `${tRent} ฿${rPrice.toLocaleString()}/mo` : sPrice ? `${tSale} ฿${sPrice.toLocaleString()}` : "";
        const bedText = p.bedrooms ? ` • ${p.bedrooms} ${tBed}` : "";
        const sizeText = p.size_sqm ? ` • ${p.size_sqm} ${tSqm}` : "";

        let pTitle = p.title || "Featured Unit";
        if (lang === "en" && p.title_en) pTitle = p.title_en;
        else if (lang === "cn" && (p.title_cn || p.title_en)) pTitle = p.title_cn || p.title_en;
        else if (lang === "ru" && (p.title_ru || p.title_en)) pTitle = p.title_ru || p.title_en;

        const projectName = resolveProjectName(p, lang);
        const subtitleText = projectName ? `${priceText}\n${projectName}${bedText}${sizeText}` : `${priceText}${bedText}${sizeText}`;

        return {
          title: pTitle.substring(0, 80),
          subtitle: subtitleText.substring(0, 80),
          image_url: imageUrl,
          default_action: { type: "web_url", url: propUrl },
          buttons: [
            { type: "web_url", url: propUrl, title: tViewBtn },
            { type: "postback", title: tBookBtn, payload: `ACTION_BOOK_PROPERTY_${p.id}` },
            { type: "web_url", url: allPropsUrl, title: tAllBtn },
          ],
        };
      });

      await sendMetaCarousel(senderId, carouselCards, source);
    }
  }
}

/**
 * Handle Property Language Selection: saves preference, loads property, and delivers the card
 */
async function handlePropertyLanguageSelection(
  senderId: string,
  source: MetaPlatform,
  leadId: string | undefined,
  lang: "th" | "en" | "cn" | "ru",
  propertyRef?: string,
) {
  const supabase = createAdminClient() as any;

  // 1. Save language preference permanently in Identity & Redis
  if (senderId) {
    await safeRedisSet(`user_preferred_lang:${senderId}`, lang, 86400 * 30);
  }

  if (leadId) {
    try {
      const { data: leadRow } = await supabase
        .from("crm_leads_v3")
        .select("identity_id")
        .eq("id", leadId)
        .single();

      if (leadRow?.identity_id) {
        const { data: idRow } = await supabase
          .from("identities_v3")
          .select("social_links")
          .eq("id", leadRow.identity_id)
          .single();

        const currentLinks = (idRow?.social_links as Record<string, any>) || {};
        await supabase
          .from("identities_v3")
          .update({
            social_links: {
              ...currentLinks,
              preferred_lang: lang,
            },
          })
          .eq("id", leadRow.identity_id);
      }
    } catch (e) {
      console.warn("[Meta Webhook] Error updating language preference:", e);
    }
  }

  // 2. Resolve Property Ref (from argument or Redis fallback)
  let refCode = propertyRef;
  if (!refCode) {
    const cachedRef = await safeRedisGet(`lead_ad_ref:${senderId}`);
    if (cachedRef) {
      try {
        const parsed = JSON.parse(cachedRef);
        refCode = parsed.ref;
      } catch (e) {
        refCode = cachedRef;
      }
    }
  }

  if (!refCode) {
    // TTL Expired or missing ref -> Send friendly welcome fallback + featured carousel
    const fallbackText =
      lang === "en"
        ? "Welcome! 😊 Are you interested in any particular property or location? Here are some of our popular options:"
        : lang === "cn"
        ? "欢迎！😊 请问您对哪套房源或地段感兴趣呢？以下是我们的热门房源推荐："
        : lang === "ru"
        ? "Добро пожаловать! 😊 Вас интересует конкретный объект или район? Вот наши популярные варианты:"
        : "ยินดีต้อนรับค่ะ 😊 สนใจอสังหาริมทรัพย์โซนไหนหรือโครงการใดเป็นพิเศษไหมคะ? แอดมินรวบรวมรายการยอดนิยมมาให้ชมด้านล่างนี้ค่ะ:";

    await sendMetaMessage(senderId, fallbackText, source);
    await sendFeaturedPropertiesCarousel(senderId, source, lang);
    return;
  }

  // 3. Deliver the requested property card
  await sendSinglePropertyCard(senderId, source, refCode, lang, leadId);
}

/**
 * Handle Inbound Property Referral Flow (Triggered by ad m.me/?ref=... click)
 */
async function handlePropertyReferralFlow(
  senderId: string,
  source: MetaPlatform,
  leadId: string,
  rawRef: string,
  adId?: string,
  traceId?: string,
) {
  // Validate ref format: alphanumeric, underscore, hyphen, dot up to 250 chars
  const sanitizedRef = rawRef.trim().substring(0, 250);
  if (!/^[a-zA-Z0-9_\-\.]{1,250}$/.test(sanitizedRef)) {
    console.warn(`[Meta Webhook] [${traceId}] Invalid ref parameter format: "${rawRef}"`);
    return;
  }

  // Store in Redis with TTL 2 Hours (Overwrite any older ref)
  const statePayload = JSON.stringify({
    ref: sanitizedRef,
    adId: adId || null,
    timestamp: Date.now(),
  });
  await safeRedisSet(`lead_ad_ref:${senderId}`, statePayload, 7200);

  const supabase = createAdminClient() as any;

  // Multi-touch Analytics Logging: Cap ad_click_history to 20 items in lead utm_data
  try {
    const { data: leadRow } = await supabase
      .from("crm_leads_v3")
      .select("utm_data")
      .eq("id", leadId)
      .single();

    const currentUtmData = (leadRow?.utm_data as Record<string, any>) || {};
    const existingHistory = Array.isArray(currentUtmData.ad_click_history)
      ? currentUtmData.ad_click_history
      : [];

    const newHistory = [
      {
        ref: sanitizedRef,
        ad_id: adId || null,
        source,
        clicked_at: new Date().toISOString(),
      },
      ...existingHistory,
    ].slice(0, 20); // Cap at 20 items

    await supabase
      .from("crm_leads_v3")
      .update({
        utm_data: {
          ...currentUtmData,
          ref: sanitizedRef,
          ad_id: adId || currentUtmData.ad_id,
          ad_click_history: newHistory,
        },
      })
      .eq("id", leadId);
  } catch (err) {
    console.warn(`[Meta Webhook] [${traceId}] Failed to update ad_click_history:`, err);
  }

  // Check if User already has a preferred language remembered
  let rememberedLang: "th" | "en" | "cn" | "ru" | null = null;
  try {
    const { data: leadRow } = await supabase
      .from("crm_leads_v3")
      .select("identity_id")
      .eq("id", leadId)
      .single();

    if (leadRow?.identity_id) {
      const { data: idRow } = await supabase
        .from("identities_v3")
        .select("social_links")
        .eq("id", leadRow.identity_id)
        .single();

      const pref = idRow?.social_links?.preferred_lang;
      if (pref === "th" || pref === "en" || pref === "cn" || pref === "ru") {
        rememberedLang = pref;
      }
    }
  } catch (e) {
    // Non-blocking
  }

  // 3. Deliver the requested property card IMMEDIATELY upon Ad click / referral!
  const effectiveLang: "th" | "en" | "cn" | "ru" = rememberedLang || "en";
  const isMultiCarouselRef = sanitizedRef.includes(",") || sanitizedRef.includes("carousel");
  if (isMultiCarouselRef) {
    console.log(`[Meta Webhook] [${traceId}] Delivering multi-property carousel for "${sanitizedRef}" (lang: ${effectiveLang}).`);
    await sendMultiPropertyCarousel(senderId, source, sanitizedRef, effectiveLang, leadId);
  } else {
    console.log(`[Meta Webhook] [${traceId}] Delivering property card directly for ref "${sanitizedRef}" (lang: ${effectiveLang}).`);
    await sendSinglePropertyCard(senderId, source, sanitizedRef, effectiveLang, leadId);
  }

  // If language wasn't previously remembered, offer optional quick replies to switch language
  if (!rememberedLang) {
    const langPrompt = "Need information in another language? / ต้องการข้อมูลภาษาอื่น เลือกได้เลยค่ะ 😊";
    const quickReplies = [
      {
        content_type: "text" as const,
        title: "🇹🇭 ภาษาไทย",
        payload: `PROP_LANG_th_${sanitizedRef}`,
      },
      {
        content_type: "text" as const,
        title: "🇬🇧 English",
        payload: `PROP_LANG_en_${sanitizedRef}`,
      },
      {
        content_type: "text" as const,
        title: "🇷🇺 Русский",
        payload: `PROP_LANG_ru_${sanitizedRef}`,
      },
      {
        content_type: "text" as const,
        title: "🇨🇳 中文",
        payload: `PROP_LANG_cn_${sanitizedRef}`,
      },
    ];
    await sendMetaQuickReplies(senderId, langPrompt, quickReplies, source);
  }
}

/**
 * Fetch and send a single property card with Lean Select, Transient 503 Retry,
 * Typo Normalization, and 2-Tier Language Fallback (Target -> English -> Thai)
 */
async function sendSinglePropertyCard(
  senderId: string,
  platform: MetaPlatform,
  rawRef: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
  leadId?: string,
) {
  const supabase = createAdminClient() as any;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";

  // Normalization candidates (e.g. "prop_1" vs "prop-1")
  const cleanRef = rawRef.trim().replace(/\/+$/, "");
  const candidates = [
    cleanRef,
    cleanRef.replace(/_/g, "-"),
    cleanRef.replace(/-/g, "_"),
    cleanRef.toLowerCase(),
  ];
  const uniqueCandidates = Array.from(new Set(candidates));

  // In Postgres, id column is UUID. Never pass non-UUID string to id.eq to avoid 22P02 error.
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const orClauses = uniqueCandidates
    .flatMap((c) => {
      const clauses = [`slug.eq.${c}`];
      if (uuidRegex.test(c)) {
        clauses.push(`id.eq.${c}`);
      } else if (c.length >= 3) {
        clauses.push(`slug.ilike.%${c}%`);
      }
      return clauses;
    })
    .join(",");

  // Query property with retry logic for transient 503 / network errors
  let property: any = null;
  const maxRetries = 2;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // 1. Try matching slug or id with candidates
      const { data, error } = await supabase
        .from("properties")
        .select(`
          id,
          slug,
          title,
          title_en,
          title_cn,
          title_ru,
          price,
          rental_price,
          listing_type,
          images,
          bedrooms,
          bathrooms,
          size_sqm,
          status,
          province,
          address_info,
          project:projects(name)
        `)
        .or(orClauses)
        .limit(1)
        .maybeSingle();

      if (!error && data) {
        property = data;
        try {
          const rawProv = data.province || data.address_info?.province || data.address_info?.th || "";
          const normProv = normalizeProvinceInput(rawProv);
          const detectedProv = normProv === "กรุงเทพมหานคร" ? "bangkok" : "phuket";
          await safeRedisSet(`lead_ad_province:${senderId}`, detectedProv, 86400 * 7);
        } catch (e) {
          // non-blocking
        }
        break;
      }
      if (error && attempt < maxRetries) {
        console.warn(`[Meta Webhook] PostgREST query retry attempt ${attempt}:`, error.message);
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
    }
  }

  // 1. Fallback Case: Property Not Found (Possible Admin Typo in Ads Manager)
  if (!property) {
    console.warn(`[Meta Webhook Warning] Property ref "${rawRef}" not found in database! Checked: ${uniqueCandidates.join(", ")}`);
    const notFoundText =
      lang === "en"
        ? "Thank you for your interest! ✨ The specific property you clicked seems to be updating. Here are our top featured properties:"
        : lang === "cn"
        ? "感谢您的咨询！✨ 您所点击的房源信息正在更新中。以下是我们的精选推荐："
        : lang === "ru"
        ? "Спасибо за интерес! ✨ Информация по этому объекту обновляется. Предлагаем посмотреть наши популярные варианты:"
        : "ขอบคุณที่สนใจนะคะ ✨ ทรัพย์ที่คุณลูกค้ากดเข้ามา ระบบกำลังอัปเดตข้อมูลพอดีค่ะ แอดมินขอแนะนำรายการทรัพย์ยอดนิยมด้านล่างนี้นะคะ:";

    await sendMetaMessage(senderId, notFoundText, platform);
    await sendFeaturedPropertiesCarousel(senderId, platform, lang);
    return;
  }

  // 2. Fallback Case: Property Found but Sold/Rented or Inactive
  const isActive = ["AVAILABLE", "ACTIVE", "PUBLISHED"].includes(property.status);
  if (!isActive) {
    const soldText =
      lang === "en"
        ? "Thank you for your interest! ✨ This particular property has recently been booked. However, we have very similar options nearby you might love:"
        : lang === "cn"
        ? "感谢您的咨询！✨ 这套房源近期已被预订。不过我们在附近有非常相似的优质房源推荐："
        : lang === "ru"
        ? "Спасибо за интерес! ✨ Этот объект недавно был забронирован. Но у нас есть очень похожие отличные варианты поблизости:"
        : "ขอบคุณที่สนใจนะคะ ✨ ทรัพย์รายการนี้เพิ่งมีผู้เช่า/ผู้จองไปเมื่อเร็วๆ นี้ค่ะ แต่เรายังมีตัวเลือกทำเลใกล้เคียงที่สวยและคุ้มค่าแนะนำดังนี้ค่ะ:";

    await sendMetaMessage(senderId, soldText, platform);
    await sendAlternativePropertiesCarousel(senderId, platform, property.project_id, property.id, lang);
    return;
  }

  // 3. Success Case: Format Single Property Card
  const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : lang === "ru" ? "Продажа" : "售";
  const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : lang === "ru" ? "Аренда" : "租";
  const tBed = lang === "th" ? "นอน" : lang === "en" ? "bed" : lang === "ru" ? "спальни" : "卧";
  const tSqm = lang === "th" ? "ตร.ม." : "sqm";
  const tViewBtn = lang === "th" ? "ดูรายละเอียด" : lang === "en" ? "View Details" : lang === "cn" ? "查看详情" : "Подробнее";
  const tBookBtn = lang === "th" ? "นัดชมโครงการ" : lang === "en" ? "Book Viewing" : lang === "cn" ? "预约看房" : "На просмотр";

  // Lean Image Resolution (Use Direct CDN URL)
  const images = parsePropertyImages(property.images);
  const imageUrl = images[0] || `${siteUrl}/images/luxury-villa.webp`;

  let priceSubtitle = "";
  if (property.listing_type === "SALE_AND_RENT") {
    const parts = [];
    if (property.price) parts.push(`${tSale} ฿${property.price.toLocaleString()}`);
    if (property.rental_price) parts.push(`${tRent} ฿${property.rental_price.toLocaleString()}/mo`);
    priceSubtitle = parts.join(" | ");
  } else if (property.listing_type === "RENT") {
    priceSubtitle = property.rental_price ? `${tRent} ฿${property.rental_price.toLocaleString()}/mo` : `${tRent} (Inquire)`;
  } else {
    priceSubtitle = property.price ? `${tSale} ฿${property.price.toLocaleString()}` : `${tSale} (Inquire)`;
  }

  const projectName = resolveProjectName(property, lang);
  const sizeInfo = property.size_sqm ? ` • ${property.size_sqm} ${tSqm}` : "";
  const bedInfo = property.bedrooms ? ` • ${property.bedrooms} ${tBed}` : "";

  // 2-Tier Language Fallback for Title
  let title = property.title || "Featured Property";
  if (lang === "en") {
    if (property.title_en) {
      title = property.title_en;
    } else {
      const action = property.listing_type === "RENT" ? "For Rent" : property.listing_type === "SALE" ? "For Sale" : "For Sale/Rent";
      const pName = projectName || "Luxury Residence";
      const bedText = property.bedrooms ? ` (${property.bedrooms} Bed)` : "";
      title = `${action} ${pName}${bedText}`;
    }
  } else if (lang === "cn") {
    if (property.title_cn || property.title_en) {
      title = property.title_cn || property.title_en;
    } else {
      const action = property.listing_type === "RENT" ? "出租" : "出售";
      const pName = projectName || "奢华公寓";
      const bedText = property.bedrooms ? ` (${property.bedrooms}居室)` : "";
      title = `${action} ${pName}${bedText}`;
    }
  } else if (lang === "ru") {
    if (property.title_ru || property.title_en) {
      title = property.title_ru || property.title_en;
    } else {
      const action = property.listing_type === "RENT" ? "Аренда" : "Продажа";
      const pName = projectName || "Элитные апартаменты";
      const bedText = property.bedrooms ? ` (${property.bedrooms} спальни)` : "";
      title = `${action} ${pName}${bedText}`;
    }
  }

  const subtitle = `${priceSubtitle}\n${projectName}${bedInfo}${sizeInfo}`.trim();
  const propUrl = `${siteUrl}/properties/${property.slug || property.id}`;

  const greetingIntro =
    lang === "en"
      ? "Here is the property you requested! 🏡 Click below to view full photos or schedule a viewing:"
      : lang === "cn"
      ? "这是您所咨询的房源详情！🏡 点击下方可查看完整图片或预约看房："
      : lang === "ru"
      ? "Вот объект недвижимости, которым вы интересовались! 🏡 Нажмите ниже, чтобы посмотреть фото или записаться на просмотр:"
      : "นี่คือข้อมูลทรัพย์ที่คุณลูกค้าสนใจค่ะ 🏡 สามารถคลิกดูรูปภาพทั้งหมดหรือกดนัดชมห้องจริงได้เลยนะคะ:";

  await sendMetaMessage(senderId, greetingIntro, platform);

  const cardElement = [
    {
      title: title.substring(0, 80),
      subtitle: subtitle.substring(0, 80),
      image_url: imageUrl,
      default_action: {
        type: "web_url",
        url: propUrl,
      },
      buttons: [
        {
          type: "web_url",
          url: propUrl,
          title: tViewBtn,
        },
        {
          type: "postback",
          title: tBookBtn,
          payload: `ACTION_BOOK_PROPERTY_${property.id}`,
        },
        {
          type: "postback",
          title: lang === "en" ? "🔍 Other Properties" : lang === "cn" ? "🔍 寻找其他房源" : lang === "ru" ? "🔍 Другие варианты" : "🔍 ค้นหาทรัพย์อื่น",
          payload: `START_QUESTIONNAIRE_${lang}`,
        },
      ],
    },
  ];

  await sendMetaCarousel(senderId, cardElement, platform);

  // Per-Lead Telegram Alert (Cooldown 10 mins per senderId to avoid duplicate spam from same user)
  const priceDisplay = property.price 
    ? `฿${property.price.toLocaleString()}` 
    : property.rental_price 
    ? `฿${property.rental_price.toLocaleString()}/mo` 
    : "N/A";

  const publicSiteUrl = (siteUrl && !siteUrl.includes("localhost")) ? siteUrl : "https://vccasset.com";
  const propertyUrl = `${publicSiteUrl}/properties/${property.slug || property.id}`;
  const leadCrmLink = `${publicSiteUrl}/protected/admin/leads`;
  const leadInfo = await resolveLeadInfo(leadId, senderId);
  const clickedPropTitle = getProjectOrPropertyTitle(property, lang);

  const rawProv = property.province || property.address_info?.province || property.address_info?.th || "";
  const normProv = normalizeProvinceInput(rawProv);
  const provEn = normProv ? getProvinceName(normProv, "en") : "";
  const provDisplay = normProv ? `${normProv}${provEn && provEn !== normProv ? ` (${provEn})` : ""}` : "ไม่ระบุ";

  await sendDebouncedTelegramAlert(
    `🎯 <b>[Ad Lead Alert] ลูกค้าสนใจทรัพย์จากโฆษณา (Ad Click)</b>\n\n` +
    `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
    `📱 แพลตฟอร์ม: ${platform}\n` +
    `🌐 ภาษาที่เลือก: <b>${lang.toUpperCase()}</b>\n` +
    `📍 <b>จังหวัด:</b> <b>${provDisplay}</b>\n` +
    `🏡 <b>ทรัพย์ที่คลิก:</b> <b>${clickedPropTitle}</b>\n` +
    `💰 ราคาทรัพย์ที่คลิก: <b>${priceDisplay}</b> (<i>*ราคาทรัพย์ที่กดดู ยังไม่ใช่งบจริงของลูกค้า</i>)\n` +
    `🔗 <b>ลิงก์ทรัพย์:</b> <a href="${propertyUrl}">${propertyUrl}</a>\n\n` +
    `👉 <a href="${leadCrmLink}">เปิดดูข้อมูล Lead ใน CRM</a>`,
    `ad_click_lead_${senderId}`,
    600 // 10 minutes cooldown per sender
  );
}

/**
 * Send Multi-Property Showcase Carousel (up to 10 properties) immediately upon Ad click
 */
async function sendMultiPropertyCarousel(
  senderId: string,
  platform: MetaPlatform,
  rawRef: string,
  lang: "th" | "en" | "cn" | "ru" = "en",
  leadId?: string,
) {
  try {
    const supabase = createAdminClient() as any;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL && !process.env.NEXT_PUBLIC_SITE_URL.includes("localhost"))
      ? process.env.NEXT_PUBLIC_SITE_URL
      : "https://vccasset.com";

    // Extract individual candidate codes if comma-separated (e.g. "code1,code2" or "slug1,slug2")
    const codeCandidates = rawRef
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length >= 3 && !s.startsWith("carousel"));

    let query = supabase
      .from("properties")
      .select(`
        id,
        slug,
        title,
        title_en,
        title_cn,
        title_ru,
        price,
        rental_price,
        listing_type,
        images,
        bedrooms,
        bathrooms,
        size_sqm,
        status,
        province,
        address_info,
        project:projects(name)
      `);

    if (codeCandidates.length > 0) {
      // Build specific query matching the candidate codes (up to 10 cards - Meta Messenger limit)
      const orClauses = codeCandidates
        .flatMap((c) => [`slug.ilike.%${c}%`])
        .join(",");
      query = query.or(orClauses).limit(10);
    } else {
      // Fallback: Default to top active featured villas up to 10 cards
      query = query
        .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
        .order("is_featured", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(10);
    }

    const { data: properties, error } = await query;

    if (error || !properties || properties.length === 0) {
      console.warn("[Meta Webhook] Multi property query fallback to featured carousel:", error);
      await sendFeaturedPropertiesCarousel(senderId, platform, lang);
      return;
    }

    const count = properties.length;
    const greetingIntro =
      lang === "th"
        ? `นี่คืออสังหาริมทรัพย์ ${count > 1 ? `${count} รายการ` : ""}ที่คุณลูกค้าสนใจค่ะ ✨ เลื่อนดูรูปและรายละเอียดได้เลยนะคะ:`
        : lang === "cn"
        ? `这是您所咨询的${count}套精选优质房源！✨ 滑动即可查看完整照片与详情：`
        : lang === "ru"
        ? `Вот ${count} объектов недвижимости по вашему запросу! ✨ Листайте карусель для просмотра деталей:`
        : `Here are the ${count} properties from our showcase! ✨ Swipe to explore photos and details:`;

    await sendMetaMessage(senderId, greetingIntro, platform);

    const tSale = lang === "th" ? "ขาย" : lang === "ru" ? "Продажа" : lang === "cn" ? "售" : "Sale";
    const tRent = lang === "th" ? "เช่า" : lang === "ru" ? "Аренда" : lang === "cn" ? "租" : "Rent";
    const tBed = lang === "th" ? "นอน" : lang === "ru" ? "спальни" : lang === "cn" ? "卧" : "bed";
    const tSqm = lang === "th" ? "ตร.ม." : "sqm";
    const tViewBtn = lang === "th" ? "ดูรายละเอียด" : lang === "cn" ? "查看详情" : lang === "ru" ? "Подробнее" : "View Details";
    const tBookBtn = lang === "th" ? "นัดชมโครงการ" : lang === "cn" ? "预约看房" : lang === "ru" ? "На просмотр" : "Book Viewing";

    const cards = properties.map((prop: any) => {
      const images = parsePropertyImages(prop.images);
      const imageUrl = images[0] || `${siteUrl}/images/luxury-villa.webp`;

      let priceSubtitle = "";
      if (prop.listing_type === "SALE_AND_RENT") {
        const parts = [];
        if (prop.price) parts.push(`${tSale} ฿${prop.price.toLocaleString()}`);
        if (prop.rental_price) parts.push(`${tRent} ฿${prop.rental_price.toLocaleString()}/mo`);
        priceSubtitle = parts.join(" | ");
      } else if (prop.listing_type === "RENT") {
        priceSubtitle = prop.rental_price ? `${tRent} ฿${prop.rental_price.toLocaleString()}/mo` : `${tRent}`;
      } else {
        priceSubtitle = prop.price ? `${tSale} ฿${prop.price.toLocaleString()}` : `${tSale}`;
      }

      const projectName = resolveProjectName(prop, lang);
      const sizeInfo = prop.size_sqm ? ` • ${prop.size_sqm} ${tSqm}` : "";
      const bedInfo = prop.bedrooms ? ` • ${prop.bedrooms} ${tBed}` : "";

      let title = prop.title || "Featured Property";
      if (lang === "en") {
        if (prop.title_en) {
          title = prop.title_en;
        } else {
          const action = prop.listing_type === "RENT" ? "For Rent" : prop.listing_type === "SALE" ? "For Sale" : "For Sale/Rent";
          const pName = projectName || "Luxury Residence";
          const bedText = prop.bedrooms ? ` (${prop.bedrooms} Bed)` : "";
          title = `${action} ${pName}${bedText}`;
        }
      } else if (lang === "cn") {
        if (prop.title_cn || prop.title_en) {
          title = prop.title_cn || prop.title_en;
        } else {
          const action = prop.listing_type === "RENT" ? "出租" : "出售";
          const pName = projectName || "奢华公寓";
          const bedText = prop.bedrooms ? ` (${prop.bedrooms}居室)` : "";
          title = `${action} ${pName}${bedText}`;
        }
      } else if (lang === "ru") {
        if (prop.title_ru || prop.title_en) {
          title = prop.title_ru || prop.title_en;
        } else {
          const action = prop.listing_type === "RENT" ? "Аренда" : "Продажа";
          const pName = projectName || "Элитные апартаменты";
          const bedText = prop.bedrooms ? ` (${prop.bedrooms} спальни)` : "";
          title = `${action} ${pName}${bedText}`;
        }
      }
      const subtitle = `${priceSubtitle}\n${projectName}${bedInfo}${sizeInfo}`.trim();
      const propUrl = `${siteUrl}/properties/${prop.slug || prop.id}`;

      const propButtons: any[] = [
        {
          type: "web_url",
          url: propUrl,
          title: tViewBtn,
        },
        {
          type: "postback",
          title: tBookBtn,
          payload: `ACTION_BOOK_PROPERTY_${prop.id}`,
        },
      ];

      const waPhone = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || process.env.META_WHATSAPP_NUMBER || "");
      const waUrl = buildWhatsAppUrl(waPhone, `Hello VC Connect Asset, I am interested in ${title} (ref: ${prop.slug || prop.id})`);
      if (waUrl) {
        propButtons.push({
          type: "web_url",
          url: waUrl,
          title: "💬 WhatsApp",
        });
      }

      return {
        title: title.substring(0, 80),
        subtitle: subtitle.substring(0, 80),
        image_url: imageUrl,
        default_action: {
          type: "web_url",
          url: propUrl,
        },
        buttons: propButtons,
      };
    });

    await sendMetaCarousel(senderId, cards, platform);

    // Send Admin Telegram Notification
    const leadInfo = await resolveLeadInfo(leadId, senderId);
    const propTitlesList = properties
      .map((p: any) => `• ${p.title || p.title_en || p.slug}`)
      .slice(0, 5)
      .join("\n");
    const morePropsText = properties.length > 5 ? `\n• <i>...และอีก ${properties.length - 5} รายการ</i>` : "";

    await sendDebouncedTelegramAlert(
      `🎯 <b>[Ad Lead Alert] ลูกค้าเปิดดู Carousel (${properties.length} รายการ)</b>\n\n` +
      `👤 <b>ชื่อลูกค้า:</b> <b>${leadInfo.name}</b> (ID: <code>${leadInfo.leadId}</code>)\n` +
      `📱 แพลตฟอร์ม: ${platform}\n` +
      `🌐 ภาษา: <b>${lang.toUpperCase()}</b>\n\n` +
      `🏡 <b>รายการทรัพย์ใน Carousel:</b>\n${propTitlesList}${morePropsText}\n\n` +
      `👉 <a href="${siteUrl}/protected/admin/leads">เปิดดู Lead ใน CRM</a>`,
      `ad_carousel_lead_${senderId}`,
      600
    );
  } catch (err) {
    console.error("[Meta Webhook] Error sending multi property carousel:", err);
  }
}

/**
 * Send Alternative Properties Carousel Card when a unit is Sold/Rented (Multi-language)
 */
async function sendAlternativePropertiesCarousel(
  senderId: string,
  platform: MetaPlatform,
  projectId?: string,
  excludePropertyId?: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
) {
  try {
    const supabase = createAdminClient() as any;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";

    let query = supabase
      .from("properties")
      .select(`
        id,
        slug,
        title,
        price,
        rental_price,
        listing_type,
        images,
        bedrooms,
        bathrooms,
        size_sqm,
        address_info,
        project:projects(name)
      `)
      .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"]);

    if (projectId) {
      query = query.eq("project_id", projectId);
    }
    if (excludePropertyId) {
      query = query.neq("id", excludePropertyId);
    }

    let { data: properties } = await query
      .order("created_at", { ascending: false })
      .limit(5);

    // Fallback: If no other units in same project, query top active properties
    if (!properties || properties.length === 0) {
      const { data: fallbackProps } = await supabase
        .from("properties")
        .select(`
          id,
          slug,
          title,
          price,
          rental_price,
          listing_type,
          images,
          bedrooms,
          bathrooms,
          size_sqm,
          address_info,
          project:projects(name)
        `)
        .in("status", ["AVAILABLE", "ACTIVE", "PUBLISHED"])
        .order("is_featured", { ascending: false, nullsFirst: false })
        .limit(5);
      properties = fallbackProps;
    }

    if (!properties || properties.length === 0) return;

    const tSale = lang === "th" ? "ขาย" : lang === "en" ? "Sale" : lang === "ru" ? "Продажа" : "售";
    const tRent = lang === "th" ? "เช่า" : lang === "en" ? "Rent" : lang === "ru" ? "Аренда" : "租";
    const tBed = lang === "th" ? "นอน" : lang === "en" ? "bed" : lang === "ru" ? "спальни" : "卧";
    const tSqm = lang === "th" ? "ตร.ม." : "sqm";
    const tViewBtn = lang === "th" ? "ดูรายละเอียดห้อง" : lang === "en" ? "View Details" : lang === "cn" ? "查看详情" : "Подробнее";
    const tBookBtn = lang === "th" ? "นัดดูห้องนี้" : lang === "en" ? "Book Viewing" : lang === "cn" ? "预约看房" : "На просмотр";

    const carouselElements = properties.map((prop: any) => {
      const images = parsePropertyImages(prop.images);
      const imageUrl = images[0] || `${siteUrl}/images/luxury-villa.webp`;

      let priceSubtitle = "";
      if (prop.listing_type === "SALE_AND_RENT") {
        const parts = [];
        if (prop.price) parts.push(`${tSale} ฿${prop.price.toLocaleString()}`);
        if (prop.rental_price) parts.push(`${tRent} ฿${prop.rental_price.toLocaleString()}/mo`);
        priceSubtitle = parts.join(" | ");
      } else if (prop.listing_type === "RENT") {
        priceSubtitle = prop.rental_price ? `${tRent} ฿${prop.rental_price.toLocaleString()}/mo` : `${tRent} (Inquire)`;
      } else {
        priceSubtitle = prop.price ? `${tSale} ฿${prop.price.toLocaleString()}` : `${tSale} (Inquire)`;
      }

      const projectName = resolveProjectName(prop, lang);
      const sizeInfo = prop.size_sqm ? ` • ${prop.size_sqm} ${tSqm}` : "";
      const bedInfo = prop.bedrooms ? ` • ${prop.bedrooms} ${tBed}` : "";
      const subtitle = `${priceSubtitle}\n${projectName}${bedInfo}${sizeInfo}`.trim();
      const propUrl = `${siteUrl}/properties/${prop.slug || prop.id}`;

      return {
        title: (prop.title || "Alternative Unit").substring(0, 80),
        subtitle: subtitle.substring(0, 80),
        image_url: imageUrl,
        default_action: {
          type: "web_url",
          url: propUrl,
        },
        buttons: [
          {
            type: "web_url",
            url: propUrl,
            title: tViewBtn,
          },
          {
            type: "postback",
            title: tBookBtn,
            payload: `ACTION_BOOK_PROPERTY_${prop.id}_LANG_${lang}`,
          }
        ],
      };
    });

    await sendMetaCarousel(senderId, carouselElements, platform);
  } catch (err) {
    console.error("[Meta Webhook] Error sending alternative carousel:", err);
  }
}

/**
 * Handle AI Smart Real Estate Assistant for conversational questions (Multi-language)
 */
async function handleAiPropertyAssistant(
  text: string,
  senderId: string,
  platform: MetaPlatform,
  propertyData?: any,
  leadId?: string,
  lang: "th" | "en" | "cn" | "ru" = "th",
): Promise<boolean> {
  try {
    const { generateText } = await import("@/lib/ai/gemini");
    const settings = await getSiteSettings();

    let contextStr = `Agency: ${settings.company_name || "Real Estate Agency"}\nPhone: ${settings.contact_phone || ""}\nLINE ID: ${settings.line_id || ""}\n`;
    if (propertyData) {
      contextStr += `Property: ${propertyData.title}\nPrice: ${propertyData.price || propertyData.rental_price}\nType: ${propertyData.listing_type}\nLocation: ${propertyData.address_info?.th || ""}\nBedrooms: ${propertyData.bedrooms || "-"}\nSize: ${propertyData.size_sqm || "-"} sqm\nStatus: ${propertyData.status}\n`;
    }

    const languageInstruction =
      lang === "en" ? "Answer in English." :
      lang === "cn" ? "Answer in Simplified Chinese." :
      lang === "ru" ? "Answer in Russian." :
      "Answer in Thai.";

    const systemInstruction = `You are a polite, helpful, and professional real estate AI assistant for Facebook & Instagram chat.
${languageInstruction} Answer the customer's question concisely (within 2-3 friendly sentences). Use warm emojis (✨, 🏡, 😊).
If the question is about viewing, booking, or price negotiation, invite them to book a viewing or chat with staff.
Never make up facts not provided in context.`;

    const aiRes = await generateText(
      `Context Information:\n${contextStr}\n\nCustomer Inquiry: "${text}"\n\nAssistant Response:`,
      "gemini-flash-lite-latest",
      0,
      { systemInstruction, maxOutputTokens: 250, temperature: 0.3 }
    );

    if (!aiRes?.text) return false;

    const answer = aiRes.text.trim();
    const btnBook = lang === "en" ? "📅 Book Viewing" : lang === "cn" ? "📅 预约看房" : lang === "ru" ? "📅 На просмотр" : "📅 นัดดูห้องจริง";
    const btnAdmin = lang === "en" ? "💬 Chat with Staff" : lang === "cn" ? "💬 联系客服" : lang === "ru" ? "💬 Менеджер" : "💬 คุยกับแอดมิน";
    const btnLine = lang === "en" ? "🟢 Chat on LINE" : lang === "cn" ? "🟢 LINE 咨询" : "🟢 คุยต่อใน LINE";

    const buttons: SocialButton[] = [
      {
        title: btnBook,
        type: "postback",
        payload: propertyData?.id
          ? `ACTION_BOOK_PROPERTY_${propertyData.id}_LANG_${lang}`
          : `ACTION_BOOK_VIEWING_LANG_${lang}`,
      },
      {
        title: btnAdmin,
        type: "postback",
        payload: `ACTION_TALK_ADMIN_LANG_${lang}`,
      }
    ];

    if (settings.line_url || settings.line_id) {
      buttons.push({
        title: btnLine,
        type: "web_url",
        url: settings.line_url || `https://line.me/R/ti/p/@${(settings.line_id || "").replace(/^@/, "")}`,
      });
    }

    await sendMetaMessage(senderId, answer, platform, buttons);
    return true;
  } catch (err) {
    console.error("[Meta Webhook] AI Assistant error:", err);
    return false;
  }
}

/**
 * Lookup property details by checking audit logs for post_id mapping
 */
async function lookupPropertyByPostId(postId: string) {
  const supabase = createAdminClient();

  // Search system_audit_logs_v3 for the social_post action with this post_id
  const { data, error } = await supabase
    .from("system_audit_logs_v3")
    .select("entity_id")
    .eq("action", "property.social_post")
    .filter("new_data->>post_id", "eq", postId)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();

  if (error || !data?.entity_id) return null;

  // Now fetch property details
  const { data: propertyData } = await supabase
    .from("properties")
    .select(
      `
      *,
      property_agents (
        agent_id,
        profiles:identities_v3 (
          full_name:display_name,
          nickname,
          phone,
          line_id
        )
      ),
      property_features (
        features (
          name,
          icon_key
        )
      )
    `,
    )
    .eq("id", data.entity_id)
    .single();

  const property = propertyData as any;

  if (property && property.property_agents) {
    for (const pa of property.property_agents) {
      if (pa.agent_id) {
        const { data: staffProfile } = await supabase
          .from("profiles")
          .select("full_name, nickname, phone, line_id, whatsapp_id, whatsapp_user_id, wechat_id, wechat_user_id")
          .eq("id", pa.agent_id)
          .maybeSingle();

        if (staffProfile) {
          const profiles = pa.profiles as any;
          pa.profiles = {
            ...profiles,
            full_name: decrypt(profiles?.full_name) || staffProfile.full_name || profiles?.full_name || "",
            nickname: decrypt(profiles?.nickname) || staffProfile.nickname || profiles?.nickname || "",
            phone: decrypt(profiles?.phone) || staffProfile.phone || profiles?.phone || "",
            line_id: decrypt(profiles?.line_id) || staffProfile.line_id || profiles?.line_id || "",
            whatsapp: staffProfile.whatsapp_user_id || staffProfile.whatsapp_id || "",
            wechat: staffProfile.wechat_user_id || staffProfile.wechat_id || "",
          };
        } else if (pa.profiles) {
          const profiles = pa.profiles as any;
          pa.profiles = {
            ...profiles,
            full_name: decrypt(profiles.full_name) || "",
            nickname: decrypt(profiles.nickname) || "",
            phone: decrypt(profiles.phone) || "",
            line_id: decrypt(profiles.line_id) || "",
            whatsapp: "",
            wechat: "",
          };
        }
      }
    }
  }

  if (property && property.project_id) {
    const { data: proj } = await supabase
      .from("projects")
      .select("name")
      .eq("id", property.project_id)
      .single();
    if (proj) {
      property.project = proj;
    }
  }

  return property;
}

async function checkInstagramFollows(psid: string, token: string): Promise<boolean> {
  try {
    const url = `https://graph.facebook.com/v20.0/${psid}?fields=follows_business_page&access_token=${token}`;
    const res = await fetch(url);
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn(`[Meta Webhook] checkInstagramFollows response not ok (${res.status}): ${errText}`);
      // Fallback to true if permission error or Graph API dev restriction so user is not permanently trapped
      if (errText.includes("OAuthException") || errText.includes("Permissions error")) {
        console.warn("[Meta Webhook] Falling back to true due to OAuth/permission restriction.");
        return true;
      }
      return false;
    }
    const data = await res.json();
    return !!data.follows_business_page;
  } catch (err) {
    console.error("[Meta Webhook] checkInstagramFollows network exception:", err);
    return true; // fallback to true to prevent blocking under network hiccups
  }
}
