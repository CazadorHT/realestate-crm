import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { redis } from "@/lib/redis";
import { sendAdminNotification } from "@/lib/telegram";

const pingSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(10),
  title: z.string().max(160).optional(),
  url: z.string().max(500).optional(),
});

const BOT_UA_RE = /bot|crawler|spider|preview|facebookexternalhit|line-poker|whatsapp|telegrambot|slackbot/i;

import { siteConfig } from "@/lib/site-config";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeInternalUrl(raw?: string): string {
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    const allowedOrigin = new URL(siteConfig.url).origin;
    if (parsed.origin !== allowedOrigin && parsed.hostname !== "localhost") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export async function POST(req: NextRequest) {
  try {
    // Ignore link-preview crawlers (LINE, WhatsApp, FB, Telegram) so pasting the link doesn't fire a false "client opened" alert!
    const ua = req.headers.get("user-agent") || "";
    if (BOT_UA_RE.test(ua)) {
      return NextResponse.json({ ok: true, ignoredBot: true });
    }

    const body = await req.json();
    const parsed = pingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const { ids, title, url } = parsed.data;
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
    const keySignature = [...ids].sort().join(",").slice(0, 64);
    const dedupeKey = `vcc_shortlist_ping:${keySignature}:${ip}`;

    if (redis) {
      try {
        // Per-IP rate limit (including "anon" bucket): max 5 shortlist pings / 10 min
        const rlKey = `vcc_rl_shortlist_ping:${ip}`;
        const hits = await redis.incr(rlKey);
        if (hits === 1) await redis.expire(rlKey, 600);
        if (hits > (ip === "anon" ? 3 : 5)) {
          return NextResponse.json({ ok: true, rateLimited: true });
        }

        // Dedupe: max 1 TG alert per shortlist+visitor every 30 minutes
        const seen = await redis.get(dedupeKey);
        if (seen) return NextResponse.json({ ok: true, deduped: true });
        await redis.set(dedupeKey, "1", { ex: 1800 });
      } catch {
        // Proceed
      }
    }

    const safeTitle = title?.trim() || "Curated Shortlist";
    const safeUrl = sanitizeInternalUrl(url);

    await sendAdminNotification(
      `👀 <b>ลูกค้ากำลังเปิดดูลิงก์ Shortlist!</b>\n\n` +
        `📋 <b>${escapeHtml(safeTitle)}</b> (${ids.length} ห้อง)\n` +
        `${safeUrl ? `🔗 <a href="${escapeHtml(safeUrl)}">เปิดดูรายการห้องชุดนี้</a>\n` : ""}` +
        `💡 จังหวะดีสำหรับติดตามผลหรือทักเสนอเวลานัดชมห้องครับ`,
      { parseMode: "HTML" },
    );

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
