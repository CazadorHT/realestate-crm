import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { sendAdminNotification, telegramBot } from "@/lib/telegram";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { buildOwnerCheckDraftMessage } from "@/lib/owner-availability-check";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface TelegramOwnerCheckRequest {
  propertyId: string;
  agentName?: string;
  customerContext?: string;
  note?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toSafeTitle(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object") {
    const rec = val as Record<string, unknown>;
    if (typeof rec.th === "string" && rec.th.trim()) return rec.th.trim();
    if (typeof rec.en === "string" && rec.en.trim()) return rec.en.trim();
  }
  return "ทรัพย์ VCC Asset";
}

/**
 * Converts Facebook desktop-only group URLs into universal links that open
 * directly to the post or user profile in Facebook iOS/Android mobile apps AND desktop.
 * - /groups/<gid>/?multi_permalinks=<pid>  -> /groups/<gid>/permalink/<pid>/
 * - /groups/<gid>/user/<uid>/              -> /profile.php?id=<uid>
 */
function normalizeFbPostUrlForMobile(raw: string): string {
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

function normalizeFbProfileUrlForMobile(raw: string): string {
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

function buildLineOpenUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(none|no|-|null|n\/a)$/i.test(trimmed)) return null;

  // Full or schemeless LINE invite URLs (line.me/..., lin.ee/...)
  const urlMatch = trimmed.match(/(?:https?:\/\/)?((?:line\.me|lin\.ee)\/\S+)/i);
  if (urlMatch?.[1]) {
    return `https://${urlMatch[1].replace(/[),.;]+$/, "")}`;
  }

  // Plain LINE ID or @OA (take first token if someone wrote "zico.chi (โทรได้)")
  const token = (trimmed.split(/\s+/)[0] || "").replace(/^~+/, "");
  if (token.length < 2 || /[^\x21-\x7E]/.test(token)) return null;
  if (token.startsWith("@")) {
    return `https://line.me/R/ti/p/${encodeURIComponent(token)}`;
  }
  return `https://line.me/ti/p/~${encodeURIComponent(token)}`;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as TelegramOwnerCheckRequest;
    const propertyId = (body.propertyId || "").trim();
    if (!propertyId) {
      return NextResponse.json(
        { ok: false, error: "Missing propertyId" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const supabase = createAdminClient();
    const { data: propData, error } = await supabase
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
        bathrooms,
        floor_area,
        properties_details (
          title,
          address_info,
          meta_data
        ),
        property_images (
          image_url,
          storage_path,
          is_cover,
          sort_order
        )
      `,
      )
      .eq("id", propertyId)
      .maybeSingle();

    const prop = propData as {
      id: string;
      slug?: string | null;
      owner_id?: string | null;
      co_broker_id?: string | null;
      listing_type?: number | null;
      rent_price?: number | null;
      sale_price?: number | null;
      bedrooms?: number | null;
      bathrooms?: number | null;
      floor_area?: number | null;
      properties_details?: unknown;
      property_images?: unknown;
    } | null;

    if (error || !prop) {
      return NextResponse.json(
        { ok: false, error: "ไม่พบทรัพย์นี้ใน CRM" },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    const detailsRaw = Array.isArray(prop.properties_details)
      ? prop.properties_details[0]
      : prop.properties_details;
    const details = (detailsRaw || {}) as {
      title?: unknown;
      address_info?: { popular_area?: string; district?: string };
      meta_data?: {
        slug?: string;
        property_source?: string;
        availability_status?: string;
        available_from?: string;
      };
    };

    let ownerName = "";
    let ownerPhone = "";
    let ownerLine = "";
    let ownerFbUrl = "";

    if (prop.owner_id) {
      const { data: ownerData } = await supabase
        .from("identities_v3")
        .select("display_name, nickname, phone, line_id, social_links")
        .eq("id", prop.owner_id)
        .maybeSingle();
      const owner = ownerData as {
        display_name?: string | null;
        nickname?: string | null;
        phone?: string | null;
        line_id?: string | null;
        social_links?: Record<string, unknown> | null;
      } | null;
      if (owner) {
        ownerName = (decrypt(owner.display_name) || owner.display_name || owner.nickname || "").trim();
        ownerPhone = (decrypt(owner.phone) || owner.phone || "").trim();
        ownerLine = (decrypt(owner.line_id) || owner.line_id || "").trim();
        const social = (owner.social_links || {}) as Record<string, unknown>;
        const fbRaw = typeof social.facebook_url === "string" ? social.facebook_url : "";
        ownerFbUrl = normalizeFbProfileUrlForMobile((decrypt(fbRaw) || fbRaw || "").trim());
      }
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");
    const slug = String(prop.slug || details.meta_data?.slug || prop.id);
    const publicUrl = `${siteUrl}/properties/${slug}`;
    const crmEditUrl = `${siteUrl}/protected/properties/${prop.id}`;
    const title = toSafeTitle(details.title);
    const area = details.address_info?.popular_area || details.address_info?.district || "";
    const propertySource = normalizeFbPostUrlForMobile((details.meta_data?.property_source || "").trim());

    const priceParts: string[] = [];
    if (prop.rent_price) priceParts.push(`เช่า ฿${Number(prop.rent_price).toLocaleString()}/ด.`);
    if (prop.sale_price) priceParts.push(`ขาย ฿${Number(prop.sale_price).toLocaleString()}`);

    const draftMessage = buildOwnerCheckDraftMessage({
      title,
      bedrooms: prop.bedrooms,
      floorArea: prop.floor_area,
      rentPrice: prop.rent_price,
      salePrice: prop.sale_price,
      listingType: prop.listing_type,
      ownerName,
      isCoBroker: Boolean(prop.co_broker_id && !prop.owner_id),
      customerContext: body.customerContext,
    });

    const lines: string[] = [
      `🔍 <b>เช็คห้องว่างกับเจ้าของด่วน</b> (โดย ${escapeHtml(body.agentName?.trim() || "VCC Team")})`,
      `🏠 <b>${escapeHtml(title)}</b>`,
      area ? `📍 ${escapeHtml(area)}` : "",
      priceParts.length > 0 ? `💰 ${escapeHtml(priceParts.join(" | "))}` : "",
      details.meta_data?.available_from
        ? `📅 ว่าง: ${escapeHtml(details.meta_data.available_from)}`
        : "",
      "",
      `👤 <b>เจ้าของ:</b> ${escapeHtml(ownerName || "ไม่ระบุชื่อใน CRM")}`,
      ownerPhone ? `📞 <b>เบอร์:</b> <code>${escapeHtml(ownerPhone)}</code>` : "",
      ownerLine ? `💬 <b>LINE:</b> <code>${escapeHtml(ownerLine)}</code>` : "",
      ownerFbUrl ? `📘 <b>FB เจ้าของ:</b> ${escapeHtml(ownerFbUrl)}` : "",
      propertySource ? `🔗 <b>ที่มาทรัพย์:</b> ${escapeHtml(propertySource)}` : "",
      body.customerContext?.trim()
        ? `\n📝 <b>ลูกค้าสนใจ:</b> ${escapeHtml(body.customerContext.trim().slice(0, 220))}`
        : "",
      body.note?.trim() ? `💡 <b>หมายเหตุ:</b> ${escapeHtml(body.note.trim())}` : "",
      "",
      `📋 <b>ร่างข้อความ (แตะเพื่อก๊อปไปวาง):</b>`,
      `<pre>${escapeHtml(draftMessage)}</pre>`,
    ].filter(Boolean);

    const buttons: Array<Array<{ text: string; url: string }>> = [
      [
        { text: "🔗 ดูหน้าเว็บ", url: publicUrl },
        { text: "⚙️ แก้ไขใน CRM", url: crmEditUrl },
      ],
    ];
    const secondRow: Array<{ text: string; url: string }> = [];
    const lineOpenUrl = buildLineOpenUrl(ownerLine);
    if (lineOpenUrl) {
      secondRow.push({ text: "💬 เปิด LINE เจ้าของ", url: lineOpenUrl });
    }
    if (/^https?:\/\//i.test(ownerFbUrl)) {
      secondRow.push({ text: "👤 เปิด FB เจ้าของ", url: ownerFbUrl });
    }
    if (secondRow.length > 0) buttons.push(secondRow);
    if (/^https?:\/\//i.test(propertySource)) {
      buttons.push([{ text: "📌 โพสต์ต้นทาง", url: propertySource }]);
    }

    const rawImages = (Array.isArray(prop.property_images) ? prop.property_images : []) as Array<{
      image_url?: string | null;
      storage_path?: string | null;
      is_cover?: boolean | null;
      sort_order?: number | null;
    }>;
    const sorted = [...rawImages].sort((a, b) => {
      if (a.is_cover && !b.is_cover) return -1;
      if (!a.is_cover && b.is_cover) return 1;
      return (a.sort_order ?? 999) - (b.sort_order ?? 999);
    });
    const coverRaw = sorted[0]?.image_url || sorted[0]?.storage_path;
    const coverUrl = coverRaw ? getPublicImageUrl(coverRaw) : "";

    const targetId = process.env.TELEGRAM_ADMIN_GROUP_ID;
    const fullText = lines.join("\n");

    if (telegramBot && targetId && coverUrl && /^https?:\/\//i.test(coverUrl) && fullText.length <= 1020) {
      try {
        await telegramBot.api.sendPhoto(targetId, coverUrl, {
          caption: fullText,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: buttons },
        });
      } catch {
        await sendAdminNotification(fullText, {
          parseMode: "HTML",
          replyMarkup: { inline_keyboard: buttons },
        });
      }
    } else {
      await sendAdminNotification(fullText, {
        parseMode: "HTML",
        replyMarkup: { inline_keyboard: buttons },
      });
    }

    return NextResponse.json(
      { ok: true, ownerName, ownerPhone, ownerLine, ownerFacebookUrl: ownerFbUrl, source: propertySource },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TelegramOwnerCheck] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send Telegram owner check" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
