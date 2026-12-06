import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { redis } from "@/lib/redis";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
  "Access-Control-Expose-Headers": "ETag",
};

const REDIS_KEY = "vcc_ext_team_comments_v1";
const MAX_ENTRIES = 500;
const TTL_SEC = 60 * 60 * 24 * 14; // 14 days

export interface TeamCommentEntry {
  agentName: string;
  at: number;
}

type TeamCommentsMap = Record<string, TeamCommentEntry>;

function isAuthorized(req: NextRequest): boolean {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (!expectedToken) return true;
  const authHeader = req.headers.get("authorization") || "";
  const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
  return Boolean(provided && provided === expectedToken);
}

function computeVersion(map: TeamCommentsMap): string {
  const keys = Object.keys(map).sort();
  const latestAt = keys.reduce((m, k) => Math.max(m, map[k]?.at || 0), 0);
  return crypto.createHash("sha1").update(`${keys.length}:${latestAt}`).digest("hex").slice(0, 12);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    const comments: TeamCommentsMap = redis
      ? ((await redis.get<TeamCommentsMap>(REDIS_KEY)) ?? {})
      : {};
    const version = computeVersion(comments);
    const etag = `"${version}"`;
    const ifNoneMatch = (req.headers.get("if-none-match") || "").trim();
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: { ...CORS_HEADERS, ETag: etag },
      });
    }
    return NextResponse.json(
      { ok: true, version, comments },
      { headers: { ...CORS_HEADERS, ETag: etag } },
    );
  } catch (err) {
    console.error("[TeamComments GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load team comments" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    const body = (await req.json()) as { postUrlHash?: string; agentName?: string };
    const postUrlHash = (body.postUrlHash || "").trim();
    const agentName = (body.agentName || "").trim() || "VCC Team";
    if (!postUrlHash) {
      return NextResponse.json({ ok: false, error: "Missing postUrlHash" }, { status: 400, headers: CORS_HEADERS });
    }

    if (!redis) {
      return NextResponse.json({ ok: true, skipped: "redis_unavailable" }, { headers: CORS_HEADERS });
    }

    const existing: TeamCommentsMap = (await redis.get<TeamCommentsMap>(REDIS_KEY)) ?? {};
    existing[postUrlHash] = { agentName, at: Date.now() };

    // Keep bounded to MAX_ENTRIES most recent
    const entries = Object.entries(existing)
      .sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0))
      .slice(0, MAX_ENTRIES);
    const nextMap: TeamCommentsMap = Object.fromEntries(entries);

    await redis.set(REDIS_KEY, nextMap, { ex: TTL_SEC });

    return NextResponse.json(
      { ok: true, version: computeVersion(nextMap), count: entries.length },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TeamComments POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save team comment" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
