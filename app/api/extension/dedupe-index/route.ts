import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { decrypt } from "@/lib/crypto";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
  "Access-Control-Expose-Headers": "ETag, X-VCC-Cache",
};

/**
 * Deterministic 53-bit synchronous hash (cyrb53) — shared identically with vcc-search extension
 * so we never expose raw owner PII while keeping synchronous O(1) lookup on Facebook DOM.
 */
function hashDedupeKey(str: string, seed = 42): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const val = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return val.toString(36);
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("66") && digits.length >= 11) {
    return "0" + digits.slice(2);
  }
  return digits;
}

function normalizeLineId(raw: string): string {
  return raw.trim().toLowerCase().replace(/^https?:\/\/(?:line\.me\/ti\/p\/|lin\.ee\/)/i, "");
}

function normalizeFbUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (!/facebook\.com$/i.test(u.hostname) && !/\.facebook\.com$/i.test(u.hostname)) return "";
    const host = u.hostname.replace(/^(m|web|touch|mbasic)\./i, "www.");
    const pathname = u.pathname.replace(/\/+$/, "");
    const keep = new URLSearchParams();
    for (const k of ["id", "story_fbid", "fbid", "multi_permalinks"]) {
      const v = u.searchParams.get(k);
      if (v) keep.set(k, v);
    }
    const qs = keep.toString();
    return qs ? `https://${host}${pathname}?${qs}`.toLowerCase() : `https://${host}${pathname}`.toLowerCase();
  } catch {
    return "";
  }
}

interface DedupePayload {
  ok: true;
  version: string;
  phoneHashes: string[];
  lineHashes: string[];
  urlHashes: string[];
  agentPhoneHashes: string[];
  agentLineHashes: string[];
  blacklistHashes: string[];
  ownerCount: number;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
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
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const ifNoneMatch = (req.headers.get("if-none-match") || "").trim();
    const cacheKey = "vcc_ext_dedupe_index_v1";

    if (!forceRefresh && redis) {
      try {
        const cached = await redis.get<DedupePayload>(cacheKey);
        if (cached && cached.ok && cached.version) {
          const etag = `"${cached.version}"`;
          if (ifNoneMatch && ifNoneMatch === etag) {
            return new NextResponse(null, {
              status: 304,
              headers: {
                ...CORS_HEADERS,
                ETag: etag,
                "Cache-Control": "private, max-age=1800",
                "X-VCC-Cache": "HIT-304",
              },
            });
          }
          return NextResponse.json(cached, {
            headers: {
              ...CORS_HEADERS,
              ETag: etag,
              "Cache-Control": "private, max-age=1800",
              "X-VCC-Cache": "HIT",
            },
          });
        }
      } catch {
        // Ignore Redis error
      }
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("identities_v3")
      .select("role, category, is_active, phone, line_id, fb_url:social_links->>facebook_url")
      .in("role", ["OWNER", "AGENT", "CO_AGENT", "CO_BROKER", "BLACKLIST"])
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(4000);

    if (error) throw error;

    const phoneSet = new Set<string>();
    const lineSet = new Set<string>();
    const urlSet = new Set<string>();
    const agentPhoneSet = new Set<string>();
    const agentLineSet = new Set<string>();
    const blacklistSet = new Set<string>();
    let ownerCount = 0;

    for (const row of (data || []) as Array<{
      role?: string | null;
      category?: number | null;
      is_active?: boolean | null;
      phone?: string | null;
      line_id?: string | null;
      fb_url?: string | null;
    }>) {
      const role = (row.role || "").toUpperCase();
      const isBlacklist = role === "BLACKLIST" || row.is_active === false;
      const isAgent = role === "AGENT" || role === "CO_AGENT" || role === "CO_BROKER";
      const isOwner = role === "OWNER" && row.category === 2 && !isBlacklist;
      if (isOwner) ownerCount++;

      const rawPhone = (decrypt(row.phone) || row.phone || "").trim();
      if (rawPhone) {
        const parts = rawPhone.split(/[,/|;\s]+/);
        for (const p of parts) {
          const norm = normalizePhone(p);
          if (norm.length >= 9 && norm.length <= 11 && norm.startsWith("0")) {
            const h = hashDedupeKey(`p:${norm}`);
            if (isBlacklist) blacklistSet.add(h);
            else if (isAgent) agentPhoneSet.add(h);
            else if (isOwner) phoneSet.add(h);
          }
        }
      }

      const rawLine = (decrypt(row.line_id) || row.line_id || "").trim();
      if (rawLine) {
        const normLine = normalizeLineId(rawLine);
        if (normLine.length >= 3 && !/^(none|no|-|null|n\/a)$/i.test(normLine)) {
          const h = hashDedupeKey(`l:${normLine}`);
          if (isBlacklist) blacklistSet.add(h);
          else if (isAgent) agentLineSet.add(h);
          else if (isOwner) lineSet.add(h);
        }
      }

      const fbRaw =
        typeof row.fb_url === "string"
          ? decrypt(row.fb_url) || row.fb_url
          : "";
      if (fbRaw) {
        const normUrl = normalizeFbUrl(fbRaw);
        if (normUrl) {
          const h = hashDedupeKey(`u:${normUrl}`);
          if (isBlacklist) blacklistSet.add(h);
          else if (isOwner) urlSet.add(h);
        }
      }
    }

    const phoneHashes = Array.from(phoneSet).sort();
    const lineHashes = Array.from(lineSet).sort();
    const urlHashes = Array.from(urlSet).sort();
    const agentPhoneHashes = Array.from(agentPhoneSet).sort();
    const agentLineHashes = Array.from(agentLineSet).sort();
    const blacklistHashes = Array.from(blacklistSet).sort();

    const version = crypto
      .createHash("sha1")
      .update(
        JSON.stringify({
          p: phoneHashes,
          l: lineHashes,
          u: urlHashes,
          ap: agentPhoneHashes,
          al: agentLineHashes,
          bl: blacklistHashes,
        }),
      )
      .digest("hex")
      .slice(0, 12);

    const payload: DedupePayload = {
      ok: true,
      version,
      phoneHashes,
      lineHashes,
      urlHashes,
      agentPhoneHashes,
      agentLineHashes,
      blacklistHashes,
      ownerCount,
    };

    if (redis) {
      try {
        await redis.set(cacheKey, payload, { ex: 3600 });
      } catch {
        // Ignore Redis write error
      }
    }

    const etag = `"${version}"`;
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          "Cache-Control": "private, max-age=1800",
          "X-VCC-Cache": "MISS-304",
        },
      });
    }

    return NextResponse.json(payload, {
      headers: {
        ...CORS_HEADERS,
        ETag: etag,
        "Cache-Control": "private, max-age=1800",
        "X-VCC-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("[ExtDedupeIndex] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load dedupe index" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
