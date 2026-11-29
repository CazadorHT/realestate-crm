import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const REDIS_KEY = "vcc_ext_team_leads_v1";
const MAX_TEAM_LEADS = 300;

interface SharedLead {
  id: string;
  category: string;
  authorName: string;
  authorUrl?: string;
  groupName?: string;
  postUrl?: string;
  postedAt?: string;
  images?: string[];
  text: string;
  contact: {
    phones: string[];
    lineIds: string[];
    budgetOrPrice?: string;
    sizeSqm?: string;
    bedrooms?: string;
  };
  reasons: string[];
  note: string;
  status: string;
  savedAt: string;
  savedBy?: string;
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
      return NextResponse.json({ ok: true, leads: [] }, { headers: CORS_HEADERS });
    }
    const leads = (await redis.get<SharedLead[]>(REDIS_KEY)) ?? [];
    return NextResponse.json(
      { ok: true, leads: Array.isArray(leads) ? leads : [] },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TeamLeads GET] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load team leads" },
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
      return NextResponse.json({ ok: false, error: "Redis not configured" }, { status: 503, headers: CORS_HEADERS });
    }

    const body = (await req.json()) as { leads?: SharedLead[]; agentName?: string };
    const incoming = Array.isArray(body.leads) ? body.leads : [];
    const agentName = (body.agentName || "").trim();

    const existing = (await redis.get<SharedLead[]>(REDIS_KEY)) ?? [];
    const byId = new Map<string, SharedLead>();
    for (const item of Array.isArray(existing) ? existing : []) {
      if (item?.id) byId.set(item.id, item);
    }

    let uploadedNew = 0;
    for (const item of incoming) {
      if (!item?.id || !item?.text) continue;
      const prev = byId.get(item.id);
      if (!prev) {
        uploadedNew++;
        byId.set(item.id, {
          ...item,
          images: (item.images || []).slice(0, 12),
          text: item.text.slice(0, 2000),
          note: item.note || (agentName ? `[เก็บโดย ${agentName}]` : ""),
          savedBy: item.savedBy || agentName || undefined,
        });
      } else {
        // Merge: preserve richer images, non-empty note, and non-'new' status
        byId.set(item.id, {
          ...prev,
          images: (item.images?.length ?? 0) > (prev.images?.length ?? 0) ? item.images!.slice(0, 12) : prev.images,
          note: item.note && item.note.length > (prev.note?.length ?? 0) ? item.note : prev.note,
          status: prev.status === "new" && item.status !== "new" ? item.status : prev.status,
        });
      }
    }

    const merged = Array.from(byId.values())
      .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
      .slice(0, MAX_TEAM_LEADS);

    await redis.set(REDIS_KEY, merged);

    return NextResponse.json(
      { ok: true, leads: merged, uploadedNew, total: merged.length },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[TeamLeads POST] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to sync team leads" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
