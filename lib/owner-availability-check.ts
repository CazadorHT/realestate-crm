import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import {
  LISTING_TYPE_DB_VALUE,
  PROPERTY_STATUS_DB_VALUE,
} from "@/features/properties/labels";

export const RENT_CHECK_INTERVAL_DAYS = 14;
export const SALE_CHECK_INTERVAL_DAYS = 30;
export const FOLLOW_UP_RETRY_DAYS = 3;
export const UNRESPONSIVE_PAUSE_DAYS = 30;
export const MAX_UNRESPONSIVE_ATTEMPTS = 3;

export interface DraftMessageInput {
  title: string;
  projectName?: string | null;
  area?: string | null;
  bedrooms?: number | null;
  floorArea?: number | null;
  rentPrice?: number | null;
  salePrice?: number | null;
  listingType?: number | null;
  ownerName?: string | null;
  isCoBroker?: boolean;
  customerContext?: string | null;
}

export interface DueOwnerCheckItem {
  id: string;
  slug: string;
  title: string;
  projectName: string;
  area: string;
  listingType: number;
  rentPrice: number | null;
  salePrice: number | null;
  bedrooms: number | null;
  floorArea: number | null;
  isCoBroker: boolean;
  lastVerifiedAt: string | null;
  nextCheckAt: string | null;
  checkAttemptCount: number;
  ownerName: string;
  ownerPhone: string;
  ownerLine: string;
  ownerFbUrl: string;
  propertySource: string;
  publicUrl: string;
  crmEditUrl: string;
  hasAnyContact: boolean;
}

export interface DueOwnerCheckSummary {
  totalDue: number;
  rentDue: number;
  saleOnlyDue: number;
  saleAndRentDue: number;
  missingContactDue: number;
}

export interface OwnerCheckActionResult {
  ok: boolean;
  propertyId: string;
  propertyTitle: string;
  slug: string;
  crmEditUrl: string;
  summaryText: string;
  shouldPurgeCache: boolean;
  error?: string;
}

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function toSafePropertyTitle(val: unknown, fallback = "ทรัพย์ VCC Asset"): string {
  if (typeof val === "string" && val.trim()) return val.trim();
  if (val && typeof val === "object") {
    const rec = val as Record<string, unknown>;
    if (typeof rec.th === "string" && rec.th.trim()) return rec.th.trim();
    if (typeof rec.en === "string" && rec.en.trim()) return rec.en.trim();
  }
  return fallback;
}

/**
 * Converts Facebook desktop-only group URLs into universal links that open
 * directly to the post in Facebook iOS/Android mobile apps AND desktop.
 */
export function normalizeFbPostUrlForMobile(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return trimmed;
    const multi = u.searchParams.get("multi_permalinks");
    const groupMatch = u.pathname.match(/^\/groups\/([^/]+)\/?$/i);
    if (multi && groupMatch?.[1]) {
      const firstPostId = multi.split(",")[0]?.replace(/\D/g, "");
      if (firstPostId) {
        return `https://www.facebook.com/groups/${groupMatch[1]}/permalink/${firstPostId}/`;
      }
    }
    const postsMatch = u.pathname.match(/^\/groups\/([^/]+)\/posts\/(\d+)\/?/i);
    if (postsMatch?.[1] && postsMatch?.[2]) {
      return `https://www.facebook.com/groups/${postsMatch[1]}/permalink/${postsMatch[2]}/`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function normalizeFbProfileUrlForMobile(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return trimmed;
    const groupUserMatch = u.pathname.match(/^\/groups\/[^/]+\/user\/(\d+)\/?/i);
    if (groupUserMatch?.[1]) {
      return `https://www.facebook.com/profile.php?id=${groupUserMatch[1]}`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function buildLineOpenUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(none|no|-|null|n\/a)$/i.test(trimmed)) return null;

  const urlMatch = trimmed.match(/(?:https?:\/\/)?((?:line\.me|lin\.ee)\/\S+)/i);
  if (urlMatch?.[1]) {
    return `https://${urlMatch[1].replace(/[),.;]+$/, "")}`;
  }

  const token = (trimmed.split(/\s+/)[0] || "").replace(/^~+/, "");
  if (token.length < 2 || /[^\x21-\x7E]/.test(token)) return null;
  if (token.startsWith("@")) {
    return `https://line.me/R/ti/p/${encodeURIComponent(token)}`;
  }
  return `https://line.me/ti/p/~${encodeURIComponent(token)}`;
}

export function isRentEligible(
  listingType: number | null | undefined,
  rentPrice: number | null | undefined,
): boolean {
  if (listingType === LISTING_TYPE_DB_VALUE.SALE) return false;
  return (
    listingType === LISTING_TYPE_DB_VALUE.RENT ||
    listingType === LISTING_TYPE_DB_VALUE.SALE_AND_RENT ||
    Number(rentPrice || 0) > 0
  );
}

export function isSaleAndRentListing(
  listingType: number | null | undefined,
  rentPrice: number | null | undefined,
  salePrice: number | null | undefined,
): boolean {
  if (listingType === LISTING_TYPE_DB_VALUE.SALE_AND_RENT) return true;
  if (listingType === LISTING_TYPE_DB_VALUE.SALE || listingType === LISTING_TYPE_DB_VALUE.RENT) {
    return false;
  }
  return Number(rentPrice || 0) > 0 && Number(salePrice || 0) > 0;
}

export function getCheckIntervalDays(
  listingType: number | null | undefined,
  rentPrice: number | null | undefined,
): 14 | 30 {
  return isRentEligible(listingType, rentPrice)
    ? RENT_CHECK_INTERVAL_DAYS
    : SALE_CHECK_INTERVAL_DAYS;
}

export function computeNextCheckAt(now: Date, days: number): string {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function computeFollowUpSchedule(
  currentAttempts: number,
  now: Date = new Date(),
): {
  nextAttemptCount: number;
  nextCheckAt: string;
  isUnresponsiveCapReached: boolean;
  followUpDays: number;
} {
  const safeCurrent = Math.max(0, Number(currentAttempts) || 0);
  const nextAttemptCount = safeCurrent + 1;
  const isUnresponsiveCapReached = nextAttemptCount >= MAX_UNRESPONSIVE_ATTEMPTS;
  const followUpDays = isUnresponsiveCapReached
    ? UNRESPONSIVE_PAUSE_DAYS
    : FOLLOW_UP_RETRY_DAYS;
  return {
    nextAttemptCount,
    nextCheckAt: computeNextCheckAt(now, followUpDays),
    isUnresponsiveCapReached,
    followUpDays,
  };
}

function formatThaiBahtCompact(amount: number): string {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? millions.toString()
      : millions.toFixed(2).replace(/\.?0+$/, "");
    return `${formatted} ล้านบาท`;
  }
  return `${amount.toLocaleString("en-US")} บาท`;
}

export function buildConcisePropertyLabel(
  title: string,
  projectName?: string | null,
  area?: string | null,
): string {
  const cleanProject = (projectName || "").trim();
  if (cleanProject) return cleanProject;

  // Strip emojis, leading hype words, and trim to a natural length for chat
  const stripped = title
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/^(?:หลุดขายด่วน!?|ขายด่วน!?|ให้เช่าด่วน!?|ด่วน!?|ด่วนมาก!?|ลดราคา!?|โปรโมชั่น!?|HOT!?|URGENT!?)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!stripped) return area ? `ทรัพย์ย่าน${area}` : "ทรัพย์";
  if (stripped.length <= 58) return stripped;

  const sliced = stripped.slice(0, 55);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > 30 ? sliced.slice(0, lastSpace) : sliced).trim();
}

/**
 * Generates a short, natural Thai message for FB Messenger & LINE
 * ready to be tapped-and-copied from Telegram <pre>.
 */
export function buildOwnerCheckDraftMessage(input: DraftMessageInput): string {
  const label = buildConcisePropertyLabel(input.title, input.projectName, input.area);
  const ownerClean = (input.ownerName || "").trim();

  const hasRent =
    input.listingType !== LISTING_TYPE_DB_VALUE.SALE && Number(input.rentPrice || 0) > 0;
  const hasSale =
    input.listingType !== LISTING_TYPE_DB_VALUE.RENT && Number(input.salePrice || 0) > 0;
  const isBoth = isSaleAndRentListing(input.listingType, input.rentPrice, input.salePrice);

  const greetingName = ownerClean
    ? ownerClean.startsWith("คุณ")
      ? ownerClean
      : `คุณ${ownerClean}`
    : "";
  const greeting = `สวัสดีครับ${greetingName ? ` ${greetingName}` : ""} จาก VCC Asset นะครับ 🙏`;

  const specParts: string[] = [];
  if (input.bedrooms) specParts.push(`${input.bedrooms} นอน`);
  if (input.floorArea) specParts.push(`${input.floorArea} ตร.ม.`);
  if (hasRent) specParts.push(`เช่า ${Number(input.rentPrice).toLocaleString("en-US")}/ด.`);
  if (hasSale) specParts.push(`ขาย ${formatThaiBahtCompact(Number(input.salePrice))}`);
  const specText = specParts.length > 0 ? ` (${specParts.join(" | ")})` : "";

  const subject = input.isCoBroker ? "ขออนุญาตเช็คสถานะ" : "ขออนุญาตสอบถามอัปเดต";
  const statusQuestion = isBoth
    ? "ไม่ทราบว่าตอนนี้ยังว่างสำหรับเช่า/ขายอยู่ไหมครับ"
    : hasRent
      ? "ไม่ทราบว่าตอนนี้ยังว่างให้เช่าอยู่ไหมครับ"
      : "ไม่ทราบว่าตอนนี้ยังว่างสำหรับขายอยู่ไหมครับ";

  return `${greeting}\n${subject} ${label}${specText}\n${statusQuestion} ขอบคุณครับ`;
}

export type TelegramInlineButton =
  | { text: string; url: string }
  | { text: string; callback_data: string };

export function buildOwnerCheckTelegramCard(
  item: DueOwnerCheckItem,
  remainingCount: number,
  statusBanner?: string,
): {
  text: string;
  reply_markup: {
    inline_keyboard: TelegramInlineButton[][];
  };
} {
  const isBoth = isSaleAndRentListing(item.listingType, item.rentPrice, item.salePrice);
  const intervalDays = getCheckIntervalDays(item.listingType, item.rentPrice);

  const priceParts: string[] = [];
  if (item.rentPrice) priceParts.push(`เช่า ฿${Number(item.rentPrice).toLocaleString("en-US")}/ด.`);
  if (item.salePrice) priceParts.push(`ขาย ฿${Number(item.salePrice).toLocaleString("en-US")}`);

  const daysSinceVerified = item.lastVerifiedAt
    ? Math.max(0, Math.floor((Date.now() - new Date(item.lastVerifiedAt).getTime()) / (24 * 60 * 60 * 1000)))
    : null;

  const draft = buildOwnerCheckDraftMessage({
    title: item.title,
    projectName: item.projectName,
    area: item.area,
    bedrooms: item.bedrooms,
    floorArea: item.floorArea,
    rentPrice: item.rentPrice,
    salePrice: item.salePrice,
    listingType: item.listingType,
    ownerName: item.ownerName,
    isCoBroker: item.isCoBroker,
  });

  const lines: string[] = [
    statusBanner ? `${statusBanner}\n━━━━━━━━━━━━━━━━━━` : "",
    `🔔 <b>คิวเช็คห้องว่าง</b> (เหลือ ${remainingCount} ห้อง | รอบ ${intervalDays} วัน${daysSinceVerified !== null ? ` • ผ่านมา ${daysSinceVerified} วัน` : ""})`,
    `🏠 <b>${escapeTelegramHtml(item.title)}</b>`,
    [
      item.area ? `📍 ${escapeTelegramHtml(item.area)}` : "",
      priceParts.length > 0 ? `💰 ${escapeTelegramHtml(priceParts.join(" | "))}` : "",
    ]
      .filter(Boolean)
      .join(" | "),
    item.checkAttemptCount > 0
      ? `⚠️ ทักติดตามแล้ว ${item.checkAttemptCount} รอบ (ยังไม่ยืนยัน)`
      : "",
    "",
    `👤 <b>${item.isCoBroker ? "Co-Broker / ผู้ติดต่อ" : "เจ้าของ"}:</b> ${escapeTelegramHtml(item.ownerName || "ไม่ระบุชื่อ")}`,
    item.ownerPhone ? `📞 <b>เบอร์:</b> <code>${escapeTelegramHtml(item.ownerPhone)}</code>` : "",
    item.ownerLine ? `💬 <b>LINE:</b> <code>${escapeTelegramHtml(item.ownerLine)}</code>` : "",
    !item.hasAnyContact ? `⚠️ <b>ขาดข้อมูลติดต่อ (ไม่มีเบอร์ / LINE / FB)</b>` : "",
    "",
    `📋 <b>ร่างข้อความ (แตะเพื่อก๊อปไปวาง):</b>`,
    `<pre>${escapeTelegramHtml(draft)}</pre>`,
  ].filter((line) => line !== "");

  const keyboard: TelegramInlineButton[][] = [];

  // Max 2 buttons per row so labels never truncate with "..." on mobile Telegram
  const linkButtons: TelegramInlineButton[] = [];
  const lineUrl = buildLineOpenUrl(item.ownerLine);
  if (lineUrl) {
    linkButtons.push({ text: "💬 LINE เจ้าของ", url: lineUrl });
  }
  if (/^https?:\/\//i.test(item.ownerFbUrl)) {
    linkButtons.push({ text: "👤 FB เจ้าของ", url: item.ownerFbUrl });
  }
  if (/^https?:\/\//i.test(item.propertySource)) {
    linkButtons.push({ text: "📌 โพสต์ต้นทาง", url: item.propertySource });
  }
  linkButtons.push({ text: "⚙️ เปิดใน CRM", url: item.crmEditUrl });

  for (let i = 0; i < linkButtons.length; i += 2) {
    keyboard.push(linkButtons.slice(i, i + 2));
  }

  keyboard.push([
    { text: "📨 ทักแล้ว (รอตอบ)", callback_data: `avail_contacted:${item.id}` },
    { text: "✅ ยังว่าง", callback_data: `avail_ok:${item.id}` },
  ]);

  if (isBoth) {
    keyboard.push([
      {
        text: "🏷 ปล่อยเช่าแล้ว (เหลือขายอย่างเดียว)",
        callback_data: `avail_sale_only:${item.id}`,
      },
    ]);
  }

  keyboard.push([
    { text: "🗄 ไม่ว่าง (เก็บถาวร)", callback_data: `avail_archive:${item.id}` },
    { text: "⏭ ข้ามไปก่อน", callback_data: `avail_skip:${item.id}` },
  ]);

  return {
    text: lines.join("\n"),
    reply_markup: { inline_keyboard: keyboard },
  };
}

function getSiteUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(raw) || /localhost|127\.0\.0\.1/i.test(raw)) {
    return "https://vccasset.com";
  }
  return raw;
}

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";
  try {
    return (decrypt(value) || value || "").trim();
  } catch {
    return value.trim();
  }
}

export async function fetchDueOwnerCheckSummary(): Promise<DueOwnerCheckSummary> {
  const supabase = createAdminClient();
  const nowIso = new Date().toISOString();

  // Ultra-low egress: select only 5 lightweight scalar columns from properties_core (no JSONB join)
  const { data, count, error } = await (supabase as any)
    .from("properties_core")
    .select("listing_type, rent_price, sale_price, owner_id, co_broker_id", { count: "exact" })
    .eq("status", PROPERTY_STATUS_DB_VALUE.ACTIVE)
    .is("deleted_at", null)
    .lte("next_check_at", nowIso)
    .order("next_check_at", { ascending: true })
    .limit(500);

  if (error) throw error;

  const rows = (data || []) as Array<{
    listing_type?: number | null;
    rent_price?: number | null;
    sale_price?: number | null;
    owner_id?: string | null;
    co_broker_id?: string | null;
  }>;

  let rentDue = 0;
  let saleOnlyDue = 0;
  let saleAndRentDue = 0;
  let missingContactDue = 0;

  for (const row of rows) {
    if (isSaleAndRentListing(row.listing_type, row.rent_price, row.sale_price)) {
      saleAndRentDue++;
    } else if (isRentEligible(row.listing_type, row.rent_price)) {
      rentDue++;
    } else {
      saleOnlyDue++;
    }

    if (!row.owner_id && !row.co_broker_id) {
      missingContactDue++;
    }
  }

  return {
    totalDue: typeof count === "number" ? count : rows.length,
    rentDue,
    saleOnlyDue,
    saleAndRentDue,
    missingContactDue,
  };
}

export async function fetchNextDueOwnerCheckItem(
  excludeIds: string[] = [],
): Promise<{ item: DueOwnerCheckItem | null; remainingCount: number }> {
  const supabase = createAdminClient();
  const nowIso = new Date().toISOString();

  // Step 1 (Ultra-low egress): fetch ONLY IDs to determine queue count & next property ID
  const { data: idRows, error: idError } = await (supabase as any)
    .from("properties_core")
    .select("id")
    .eq("status", PROPERTY_STATUS_DB_VALUE.ACTIVE)
    .is("deleted_at", null)
    .lte("next_check_at", nowIso)
    .order("next_check_at", { ascending: true })
    .limit(100);

  if (idError) throw idError;

  const excludeSet = new Set(excludeIds);
  const candidateIds = ((idRows || []) as Array<{ id: string }>)
    .map((r) => String(r.id))
    .filter((id) => !excludeSet.has(id));

  if (candidateIds.length === 0) {
    return { item: null, remainingCount: 0 };
  }

  const nextId = candidateIds[0];

  // Step 2: fetch details + project name for ONLY the single next property (1 row)
  const { data: prop, error } = await (supabase as any)
    .from("properties_core")
    .select(
      `
      id,
      slug,
      owner_id,
      co_broker_id,
      listing_type,
      rent_price,
      sale_price,
      bedrooms,
      floor_area,
      last_verified_at,
      next_check_at,
      check_attempt_count,
      projects (
        name
      ),
      properties_details (
        title,
        address_info,
        meta_data
      )
    `,
    )
    .eq("id", nextId)
    .maybeSingle();

  if (error) throw error;
  if (!prop) return { item: null, remainingCount: 0 };

  const detailsRaw = Array.isArray(prop.properties_details)
    ? prop.properties_details[0]
    : prop.properties_details;
  const details = (detailsRaw || {}) as {
    title?: unknown;
    address_info?: { popular_area?: string; district?: string };
    meta_data?: { slug?: string; property_source?: string };
  };
  const projectRaw = Array.isArray(prop.projects) ? prop.projects[0] : prop.projects;
  const projectName = projectRaw?.name ? toSafePropertyTitle(projectRaw.name, "") : "";

  let ownerName = "";
  let ownerPhone = "";
  let ownerLine = "";
  let ownerFbUrl = "";

  const contactIdentityId = prop.owner_id || prop.co_broker_id;
  if (contactIdentityId) {
    const { data: ownerData } = await supabase
      .from("identities_v3")
      .select("display_name, nickname, phone, line_id, social_links")
      .eq("id", contactIdentityId)
      .maybeSingle();

    const owner = ownerData as {
      display_name?: string | null;
      nickname?: string | null;
      phone?: string | null;
      line_id?: string | null;
      social_links?: Record<string, unknown> | null;
    } | null;

    if (owner) {
      ownerName = safeDecrypt(owner.display_name) || (owner.nickname || "").trim();
      ownerPhone = safeDecrypt(owner.phone);
      ownerLine = safeDecrypt(owner.line_id);
      const social = (owner.social_links || {}) as Record<string, unknown>;
      const fbRaw = typeof social.facebook_url === "string" ? social.facebook_url : "";
      ownerFbUrl = normalizeFbProfileUrlForMobile(safeDecrypt(fbRaw));
    }
  }

  const siteUrl = getSiteUrl();
  const slug = String(prop.slug || details.meta_data?.slug || prop.id);
  const propertySource = normalizeFbPostUrlForMobile(
    String(details.meta_data?.property_source || "").trim(),
  );
  const hasAnyContact = Boolean(
    ownerPhone || ownerLine || ownerFbUrl || propertySource,
  );

  return {
    remainingCount: candidateIds.length,
    item: {
      id: String(prop.id),
      slug,
      title: toSafePropertyTitle(details.title),
      projectName,
      area: details.address_info?.popular_area || details.address_info?.district || "",
      listingType: Number(prop.listing_type ?? 0),
      rentPrice: prop.rent_price != null ? Number(prop.rent_price) : null,
      salePrice: prop.sale_price != null ? Number(prop.sale_price) : null,
      bedrooms: prop.bedrooms != null ? Number(prop.bedrooms) : null,
      floorArea: prop.floor_area != null ? Number(prop.floor_area) : null,
      isCoBroker: Boolean(prop.co_broker_id && !prop.owner_id),
      lastVerifiedAt: prop.last_verified_at || null,
      nextCheckAt: prop.next_check_at || null,
      checkAttemptCount: Number(prop.check_attempt_count ?? 0),
      ownerName,
      ownerPhone,
      ownerLine,
      ownerFbUrl,
      propertySource,
      publicUrl: `${siteUrl}/properties/${slug}`,
      crmEditUrl: `${siteUrl}/admin/properties/${prop.id}`,
      hasAnyContact,
    },
  };
}

export async function applyOwnerCheckAction(
  action: "ok" | "contacted" | "archive" | "sale_only",
  propertyId: string,
): Promise<OwnerCheckActionResult> {
  const supabase = createAdminClient();
  const now = new Date();
  const nowIso = now.toISOString();
  const siteUrl = getSiteUrl();

  const { data: propData, error: fetchError } = await (supabase as any)
    .from("properties_core")
    .select(
      `
      id,
      slug,
      listing_type,
      rent_price,
      sale_price,
      check_attempt_count,
      properties_details (
        title,
        meta_data
      )
    `,
    )
    .eq("id", propertyId)
    .maybeSingle();

  if (fetchError || !propData) {
    return {
      ok: false,
      propertyId,
      propertyTitle: propertyId.slice(0, 8),
      slug: propertyId,
      crmEditUrl: `${siteUrl}/admin/properties/${propertyId}`,
      summaryText: "❌ ไม่พบทรัพย์นี้ในระบบ",
      shouldPurgeCache: false,
      error: fetchError?.message || "Property not found",
    };
  }

  const detailsRaw = Array.isArray(propData.properties_details)
    ? propData.properties_details[0]
    : propData.properties_details;
  const title = toSafePropertyTitle(detailsRaw?.title, `Property #${propertyId.slice(0, 8)}`);
  const slug = String(propData.slug || detailsRaw?.meta_data?.slug || propertyId);
  const crmEditUrl = `${siteUrl}/admin/properties/${propertyId}`;

  if (action === "ok") {
    const intervalDays = getCheckIntervalDays(propData.listing_type, propData.rent_price);
    const nextCheckAt = computeNextCheckAt(now, intervalDays);

    const { error } = await (supabase as any)
      .from("properties_core")
      .update({
        last_verified_at: nowIso,
        next_check_at: nextCheckAt,
        check_attempt_count: 0,
        updated_at: nowIso,
      })
      .eq("id", propertyId);

    if (error) {
      return {
        ok: false,
        propertyId,
        propertyTitle: title,
        slug,
        crmEditUrl,
        summaryText: "❌ อัปเดตสถานะไม่สำเร็จ",
        shouldPurgeCache: false,
        error: error.message,
      };
    }

    return {
      ok: true,
      propertyId,
      propertyTitle: title,
      slug,
      crmEditUrl,
      summaryText: `✅ ยืนยันว่ายังว่าง: <b>${escapeTelegramHtml(title)}</b> (เช็คอีกทีใน ${intervalDays} วัน)`,
      shouldPurgeCache: false,
    };
  }

  if (action === "contacted") {
    const schedule = computeFollowUpSchedule(Number(propData.check_attempt_count ?? 0), now);
    const { error } = await (supabase as any)
      .from("properties_core")
      .update({
        next_check_at: schedule.nextCheckAt,
        check_attempt_count: schedule.nextAttemptCount,
      })
      .eq("id", propertyId);

    if (error) {
      return {
        ok: false,
        propertyId,
        propertyTitle: title,
        slug,
        crmEditUrl,
        summaryText: "❌ บันทึกการติดตามไม่สำเร็จ",
        shouldPurgeCache: false,
        error: error.message,
      };
    }

    const summaryText = schedule.isUnresponsiveCapReached
      ? `⚠️ ทักครบ ${schedule.nextAttemptCount} รอบแล้ว (เจ้าของเงียบ): <b>${escapeTelegramHtml(title)}</b> — พักเตือน ${schedule.followUpDays} วัน`
      : `📨 บันทึกว่าทักแล้ว (รอบที่ ${schedule.nextAttemptCount}): <b>${escapeTelegramHtml(title)}</b> — เตือนตามอีก ${schedule.followUpDays} วัน`;

    return {
      ok: true,
      propertyId,
      propertyTitle: title,
      slug,
      crmEditUrl,
      summaryText,
      shouldPurgeCache: false,
    };
  }

  if (action === "sale_only") {
    const nextCheckAt = computeNextCheckAt(now, SALE_CHECK_INTERVAL_DAYS);
    const { error } = await (supabase as any)
      .from("properties_core")
      .update({
        listing_type: LISTING_TYPE_DB_VALUE.SALE,
        last_verified_at: nowIso,
        next_check_at: nextCheckAt,
        check_attempt_count: 0,
        updated_at: nowIso,
      })
      .eq("id", propertyId);

    if (error) {
      return {
        ok: false,
        propertyId,
        propertyTitle: title,
        slug,
        crmEditUrl,
        summaryText: "❌ เปลี่ยนเป็นขายอย่างเดียวไม่สำเร็จ",
        shouldPurgeCache: false,
        error: error.message,
      };
    }

    return {
      ok: true,
      propertyId,
      propertyTitle: title,
      slug,
      crmEditUrl,
      summaryText: `🏷 ปรับเป็นขายอย่างเดียวแล้ว: <b>${escapeTelegramHtml(title)}</b> (เช็คอีกทีใน ${SALE_CHECK_INTERVAL_DAYS} วัน)`,
      shouldPurgeCache: true,
    };
  }

  // action === "archive"
  const { error } = await (supabase as any)
    .from("properties_core")
    .update({
      status: PROPERTY_STATUS_DB_VALUE.ARCHIVED,
      next_check_at: null,
      updated_at: nowIso,
    })
    .eq("id", propertyId);

  if (error) {
    return {
      ok: false,
      propertyId,
      propertyTitle: title,
      slug,
      crmEditUrl,
      summaryText: "❌ เก็บถาวรไม่สำเร็จ",
      shouldPurgeCache: false,
      error: error.message,
    };
  }

  return {
    ok: true,
    propertyId,
    propertyTitle: title,
    slug,
    crmEditUrl,
    summaryText: `🗄 เก็บถาวรแล้ว: <b>${escapeTelegramHtml(title)}</b> (<a href="${crmEditUrl}">แก้ไขใน CRM</a>)`,
    shouldPurgeCache: true,
  };
}
