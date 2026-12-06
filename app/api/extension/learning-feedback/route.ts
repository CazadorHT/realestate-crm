import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export const LEARNING_AGG_KEY = "vcc_ext_learning_agg_v1";
export const LEARNED_RULES_KEY = "vcc_ext_learned_rules_v1";

export interface LearningAggStore {
  areaCounts: Record<string, number>;
  budgetBuckets: Record<string, number>;
  bedroomCounts: Record<string, number>;
  phraseCounts: Record<string, number>;
  correctionSamples: Array<{
    snippet: string;
    predicted: string;
    actual: string;
    agentName?: string;
    at: number;
  }>;
  totalTenantPostsSeen: number;
  updatedAt: string;
}

export interface StoredLearnedRules {
  agentKeywords: string[];
  tenantKeywords: string[];
  ownerKeywords: string[];
  hotSearchPhrases: string[];
  topDemand: Array<{ label: string; count: number; kind: "area" | "budget" | "phrase" }>;
  updatedAt: string;
}

function mergeCountMaps(
  target: Record<string, number>,
  incoming?: Record<string, number>,
  maxEntries = 80,
): Record<string, number> {
  const out: Record<string, number> = { ...target };
  if (incoming && typeof incoming === "object") {
    for (const [k, v] of Object.entries(incoming)) {
      const key = String(k || "").trim().slice(0, 60);
      const num = Number(v);
      if (!key || !Number.isFinite(num) || num <= 0) continue;
      // Keep running maximum/increment without runaway double-counting
      out[key] = Math.min((out[key] || 0) + Math.min(Math.round(num), 50), 100000);
    }
  }
  const entries = Object.entries(out)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxEntries);
  return Object.fromEntries(entries);
}

function buildTopDemand(agg: LearningAggStore): StoredLearnedRules["topDemand"] {
  const top = (m: Record<string, number>, kind: "area" | "budget" | "phrase", n: number) =>
    Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([label, count]) => ({ label, count, kind }));

  return [
    ...top(agg.areaCounts, "area", 6),
    ...top(agg.budgetBuckets, "budget", 4),
    ...top(agg.phraseCounts, "phrase", 5),
  ];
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
    const body = (await req.json()) as {
      agentName?: string;
      areaCounts?: Record<string, number>;
      budgetBuckets?: Record<string, number>;
      bedroomCounts?: Record<string, number>;
      phraseCounts?: Record<string, number>;
      recentCorrections?: Array<{ snippet: string; predicted: string; actual: string; at?: number }>;
      totalTenantPostsSeen?: number;
    };

    if (!redis) {
      return NextResponse.json({ ok: true, skipped: "redis_unavailable" }, { headers: CORS_HEADERS });
    }

    const existing = (await redis.get<LearningAggStore>(LEARNING_AGG_KEY)) || {
      areaCounts: {},
      budgetBuckets: {},
      bedroomCounts: {},
      phraseCounts: {},
      correctionSamples: [],
      totalTenantPostsSeen: 0,
      updatedAt: new Date().toISOString(),
    };

    const incomingCorrections = Array.isArray(body.recentCorrections)
      ? body.recentCorrections
          .filter((c) => c && typeof c.snippet === "string" && c.snippet.trim().length >= 8)
          .slice(0, 15)
          .map((c) => ({
            snippet: c.snippet.trim().slice(0, 220),
            predicted: String(c.predicted || "unknown"),
            actual: String(c.actual || "unknown"),
            ...(body.agentName ? { agentName: body.agentName.trim() } : {}),
            at: typeof c.at === "number" ? c.at : Date.now(),
          }))
      : [];

    const nowIso = new Date().toISOString();
    const nextAgg: LearningAggStore = {
      areaCounts: mergeCountMaps(existing.areaCounts, body.areaCounts),
      budgetBuckets: mergeCountMaps(existing.budgetBuckets, body.budgetBuckets),
      bedroomCounts: mergeCountMaps(existing.bedroomCounts, body.bedroomCounts),
      phraseCounts: mergeCountMaps(existing.phraseCounts, body.phraseCounts),
      correctionSamples: [...incomingCorrections, ...(existing.correctionSamples || [])].slice(0, 80),
      totalTenantPostsSeen:
        (existing.totalTenantPostsSeen || 0) +
        Math.min(Math.max(Number(body.totalTenantPostsSeen || 0), 0), 200),
      updatedAt: nowIso,
    };

    await redis.set(LEARNING_AGG_KEY, nextAgg, { ex: 60 * 60 * 24 * 30 });

    // Also refresh topDemand in stored learned rules immediately (preserve AI-distilled keywords)
    const existingRules = (await redis.get<StoredLearnedRules>(LEARNED_RULES_KEY)) || {
      agentKeywords: [],
      tenantKeywords: [],
      ownerKeywords: [],
      hotSearchPhrases: [],
      topDemand: [],
      updatedAt: nowIso,
    };
    const nextRules: StoredLearnedRules = {
      ...existingRules,
      topDemand: buildTopDemand(nextAgg),
      updatedAt: nowIso,
    };
    await redis.set(LEARNED_RULES_KEY, nextRules, { ex: 60 * 60 * 24 * 30 });

    return NextResponse.json(
      { ok: true, topDemandCount: nextRules.topDemand.length },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[ExtLearningFeedback] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save learning feedback" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
