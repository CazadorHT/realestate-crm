import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { sendAdminNotification, telegramBot } from "@/lib/telegram";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface DailyReportItem {
  title: string;
  groups: number;
  marketplace: number;
  priceLabel?: string;
  area?: string;
  coverImage?: string;
  publicUrl?: string;
}

interface DailyReportRequest {
  agentName?: string;
  dateLabel?: string;
  totalPosts: number;
  groupTotal: number;
  marketTotal: number;
  items: DailyReportItem[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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
    const body = (await req.json()) as DailyReportRequest;
    const dateLabel = body.dateLabel || new Date().toLocaleDateString("th-TH");
    const agentLabel = body.agentName?.trim() || "VCC Team";
    const items = Array.isArray(body.items) ? body.items : [];

    const lines: string[] = [
      `📊 <b>สรุปงานโพสต์ VCC Asset (${escapeHtml(dateLabel)})</b>`,
      `👤 <b>ผู้โพสต์:</b> ${escapeHtml(agentLabel)}`,
      `✅ <b>รวมทั้งหมด:</b> ${body.totalPosts} โพสต์ (${body.groupTotal} กลุ่ม + ${body.marketTotal} Marketplace)`,
      "",
    ];

    items.forEach((item, idx) => {
      const parts: string[] = [];
      if (item.groups > 0) parts.push(`${item.groups} กลุ่ม`);
      if (item.marketplace > 0) parts.push(`${item.marketplace} Marketplace`);
      lines.push(`${idx + 1}. ${escapeHtml(item.title)} — <b>${parts.join(", ")}</b>`);
    });

    await sendAdminNotification(lines.join("\n"), { parseMode: "HTML" });

    // Send visual Property Photo Cards (cover image + specs + post counts) for each property posted today
    const targetId = process.env.TELEGRAM_ADMIN_GROUP_ID;
    let cardsSent = 0;
    if (telegramBot && targetId) {
      for (const item of items.slice(0, 10)) {
        if (!item.coverImage || !/^https?:\/\//i.test(item.coverImage)) continue;
        const countParts: string[] = [];
        if (item.groups > 0) countParts.push(`👥 ${item.groups} กลุ่ม`);
        if (item.marketplace > 0) countParts.push(`🏪 Marketplace`);

        const captionLines = [
          `🏠 <b>${escapeHtml(item.title)}</b>`,
          item.area ? `📍 ${escapeHtml(item.area)}` : "",
          item.priceLabel ? `💰 ${escapeHtml(item.priceLabel)}` : "",
          `🚀 <b>ลงวันนี้:</b> ${countParts.join(" + ")} (โดย ${escapeHtml(agentLabel)})`,
        ].filter(Boolean);

        try {
          await telegramBot.api.sendPhoto(targetId, item.coverImage, {
            caption: captionLines.join("\n"),
            parse_mode: "HTML",
            reply_markup: item.publicUrl
              ? {
                  inline_keyboard: [[{ text: "🔗 ดูหน้าเว็บทรัพย์", url: item.publicUrl }]],
                }
              : undefined,
          });
          cardsSent++;
          // Brief 250ms spacing to stay comfortably under Telegram rate limits
          await new Promise((r) => setTimeout(r, 250));
        } catch (photoErr) {
          console.warn("[DailyReport] sendPhoto skipped for:", item.title, photoErr);
        }
      }
    }

    // Compute KPI snapshot using Thailand timezone (ICT = UTC+7)
    const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;
    const nowIct = new Date(Date.now() + ICT_OFFSET_MS);
    const todayIctStr = nowIct.toISOString().slice(0, 10);
    const dayOfWeekIct = nowIct.getUTCDay();
    const diffToMonday = dayOfWeekIct === 0 ? 6 : dayOfWeekIct - 1;
    const weekStartIctMs =
      Date.UTC(
        nowIct.getUTCFullYear(),
        nowIct.getUTCMonth(),
        nowIct.getUTCDate() - diffToMonday,
        0,
        0,
        0,
        0
      ) - ICT_OFFSET_MS;
    const weekStartUtcIso = new Date(weekStartIctMs).toISOString();

    let weeklyNewListings = 0;
    try {
      const supabase = createAdminClient();
      const { count } = await supabase
        .from("properties_core")
        .select("id", { count: "exact", head: true })
        .gte("created_at", weekStartUtcIso)
        .is("deleted_at", null);
      weeklyNewListings = count ?? 0;
    } catch {
      // ignore
    }

    // Store per-agent counts in a Redis Hash so multiple agents reporting on the same day never overwrite each other
    const todayKey = `vcc_ext_daily_posts_v2:${todayIctStr}`;
    const agentField = (body.agentName || "default").trim().toLowerCase() || "default";
    const reportedPosts = Math.max(body.totalPosts || 0, 0);
    let todayPosts = reportedPosts;
    if (redis) {
      try {
        await redis.hset(todayKey, { [agentField]: reportedPosts });
        await redis.expire(todayKey, 60 * 60 * 48);
        const allCounts = await redis.hgetall<Record<string, number | string>>(todayKey);
        if (allCounts && typeof allCounts === "object") {
          todayPosts = Object.values(allCounts).reduce<number>(
            (sum, val) => sum + (Number(val) || 0),
            0
          );
        }
      } catch {
        // ignore
      }
    }

    const kpi = {
      todayPosts,
      dailyTarget: 20,
      weeklyNewListings,
      weeklyTarget: 15,
    };

    return NextResponse.json({ ok: true, cardsSent, kpi }, { headers: CORS_HEADERS });
  } catch (err) {
    console.error("[DailyReport] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send Telegram report" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
