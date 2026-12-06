import { NextRequest, NextResponse } from "next/server";
import { sendAdminNotification, telegramBot } from "@/lib/telegram";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface MatchedClientBrief {
  clientLabel: string;
  budgetMax?: number | null;
  preferredAreas?: string[];
  crmUrl?: string;
}

interface OwnerMatchAlertRequest {
  agentName?: string;
  authorName?: string;
  authorUrl?: string;
  postUrl?: string;
  groupName?: string;
  postSnippet?: string;
  matchedClients: MatchedClientBrief[];
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function normalizeFbPostUrlForMobile(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return trimmed;
    const multi = u.searchParams.get("multi_permalinks");
    const groupMatch = u.pathname.match(/^\/groups\/([^/]+)\/?$/i);
    if (multi && groupMatch?.[1]) {
      const firstId = multi.split(",")[0]?.replace(/\D/g, "");
      if (firstId) return `https://www.facebook.com/groups/${groupMatch[1]}/permalink/${firstId}/`;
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
    const m = u.pathname.match(/^\/groups\/[^/]+\/user\/(\d+)\/?/i);
    if (m?.[1]) return `https://www.facebook.com/profile.php?id=${m[1]}`;
    return trimmed;
  } catch {
    return trimmed;
  }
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
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
    }
  }

  try {
    const body = (await req.json()) as OwnerMatchAlertRequest;
    const clients = Array.isArray(body.matchedClients) ? body.matchedClients.slice(0, 5) : [];
    const postUrl = normalizeFbPostUrlForMobile(body.postUrl || "");
    const authorUrl = normalizeFbProfileUrlForMobile(body.authorUrl || "");

    const clientLines = clients.map((c, idx) => {
      const budget = c.budgetMax ? ` (งบ ฿${Number(c.budgetMax).toLocaleString()})` : "";
      const areas = c.preferredAreas?.length ? ` • ${c.preferredAreas.slice(0, 2).join(", ")}` : "";
      return `${idx + 1}. <b>${escapeHtml(c.clientLabel)}</b>${escapeHtml(budget)}${escapeHtml(areas)}`;
    });

    const lines = [
      `🎯 <b>เจอโพสต์เจ้าของตรงกับลูกค้าใน CRM!</b> (โดย ${escapeHtml(body.agentName?.trim() || "VCC Team")})`,
      body.authorName ? `👤 <b>เจ้าของโพสต์:</b> ${escapeHtml(body.authorName)}` : "",
      body.groupName ? `👥 <b>กลุ่ม:</b> ${escapeHtml(body.groupName)}` : "",
      body.postSnippet ? `\n📝 ${escapeHtml(body.postSnippet.trim().slice(0, 280))}` : "",
      clientLines.length > 0 ? `\n🔥 <b>ลูกค้าใน CRM ที่ตรง (${clients.length} เคส):</b>\n${clientLines.join("\n")}` : "",
    ].filter(Boolean);

    const buttons: Array<Array<{ text: string; url: string }>> = [];
    const row1: Array<{ text: string; url: string }> = [];
    if (/^https?:\/\//i.test(postUrl)) row1.push({ text: "📌 เปิดโพสต์เจ้าของ", url: postUrl });
    if (/^https?:\/\//i.test(authorUrl)) row1.push({ text: "👤 เปิด FB เจ้าของ", url: authorUrl });
    if (row1.length > 0) buttons.push(row1);
    const firstLeadUrl = clients[0]?.crmUrl || "";
    if (/^https?:\/\//i.test(firstLeadUrl)) {
      buttons.push([{ text: `🎯 เปิดเคส ${clients[0]!.clientLabel} ใน CRM`, url: firstLeadUrl }]);
    }

    const targetId = process.env.TELEGRAM_ADMIN_GROUP_ID;
    if (telegramBot && targetId && buttons.length > 0) {
      await telegramBot.api.sendMessage(targetId, lines.join("\n"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: buttons },
      });
    } else {
      await sendAdminNotification(lines.join("\n"), { parseMode: "HTML" });
    }

    return NextResponse.json({ ok: true }, { headers: CORS_HEADERS });
  } catch (err) {
    console.error("[TelegramOwnerMatchAlert] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send owner match alert" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
