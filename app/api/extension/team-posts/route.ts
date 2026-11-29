import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const REDIS_KEY = "vcc_ext_team_post_logs_v1";
const MAX_TEAM_LOGS = 800;

export interface TeamPostLogEntry {
  id: string;
  propertyId: string;
  propertyTitle: string;
  targetType: "group" | "marketplace";
  targetName: string;
  targetUrl: string;
  postedAt: string;
  agentName: string;
}

function isAuthorized(req: NextRequest): boolean {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (!expectedToken) return true;
  const authHeader = req.headers.get("authorization") || "";
  const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
  return Boolean(provided && provided === expectedToken);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    if (!redis) {
      return NextResponse.json({ ok: true, logs: [] }, { headers: CORS_HEADERS });
    }
    const logs = (await redis.get<TeamPostLogEntry[]>(REDIS_KEY)) ?? [];
    return NextResponse.json(
      { ok: true, logs: Array.isArray(logs) ? logs : [] },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TeamPosts GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load team post logs" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    if (!redis) {
      return NextResponse.json({ ok: true, logs: [] }, { headers: CORS_HEADERS });
    }

    const body = (await req.json()) as {
      logs?: TeamPostLogEntry[];
      log?: TeamPostLogEntry;
    };

    const incoming: TeamPostLogEntry[] = [];
    if (body.log) incoming.push(body.log);
    if (Array.isArray(body.logs)) incoming.push(...body.logs);

    const existing = (await redis.get<TeamPostLogEntry[]>(REDIS_KEY)) ?? [];
    const byId = new Map<string, TeamPostLogEntry>();

    for (const item of Array.isArray(existing) ? existing : []) {
      if (item?.id) byId.set(item.id, item);
    }
    for (const item of incoming) {
      if (!item?.id || !item?.propertyId) continue;
      byId.set(item.id, {
        id: String(item.id),
        propertyId: String(item.propertyId),
        propertyTitle: String(item.propertyTitle || ""),
        targetType: item.targetType === "marketplace" ? "marketplace" : "group",
        targetName: String(item.targetName || ""),
        targetUrl: String(item.targetUrl || ""),
        postedAt: item.postedAt || new Date().toISOString(),
        agentName: String(item.agentName || "Team").slice(0, 40),
      });
    }

    const merged = Array.from(byId.values())
      .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime())
      .slice(0, MAX_TEAM_LOGS);

    await redis.set(REDIS_KEY, merged);

    return NextResponse.json({ ok: true, logs: merged }, { headers: CORS_HEADERS });
  } catch (err) {
    console.error("[TeamPosts POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save team post log" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
