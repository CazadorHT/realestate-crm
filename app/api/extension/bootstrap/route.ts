import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { PROPERTY_TYPE_CONFIG } from "@/features/properties/labels";
import { getTransitStationsAction } from "@/features/properties/actions/fetch-master-data";
import { LEARNED_RULES_KEY, type StoredLearnedRules } from "@/lib/extension-learning-types";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
  "Access-Control-Expose-Headers": "ETag, X-VCC-Cache",
};

interface CompactArea {
  th: string;
  en: string;
  cn: string;
  prov?: string;
}

interface CompactStation {
  code: string;
  type?: string;
  th: string;
  en: string;
  cn: string;
}

interface CompactAgentContact {
  name: string;
  nickname?: string;
  phone?: string;
  lineId?: string;
  wechatId?: string;
  whatsappId?: string;
}

interface CompactProject {
  nameTh: string;
  nameEn: string;
  nameCn?: string;
  district?: string;
  province?: string;
  nearestStationCode?: string;
}

interface RemoteFbSelectorConfig {
  version: string;
  updatedAt?: string;
  composerTextboxes: string[];
  commentTextboxes: string[];
  messengerTextboxes: string[];
  messengerMessageNodes: string[];
  fileInputs: string[];
  submitButtonLabels: string[];
  warningKeywords: string[];
}

const FB_SELECTORS_REDIS_KEY = "vcc_ext_fb_selectors_v1";

const DEFAULT_FB_SELECTORS: RemoteFbSelectorConfig = {
  version: "crm-2026.12",
  composerTextboxes: [
    '[role="dialog"] [role="textbox"][contenteditable="true"]',
    '[role="textbox"][contenteditable="true"][aria-placeholder]',
    '[role="textbox"][contenteditable="true"]',
  ],
  commentTextboxes: [
    '[role="textbox"][contenteditable="true"][aria-label*="แสดงความคิดเห็น"]',
    '[role="textbox"][contenteditable="true"][aria-label*="ความคิดเห็น"]',
    '[role="textbox"][contenteditable="true"][aria-label*="comment" i]',
    '[role="textbox"][contenteditable="true"][aria-placeholder*="comment" i]',
    '[role="textbox"][contenteditable="true"][aria-placeholder*="ความคิดเห็น"]',
  ],
  messengerTextboxes: [
    '[role="main"] [role="textbox"][contenteditable="true"][aria-label*="ข้อความ"]',
    '[role="main"] [role="textbox"][contenteditable="true"][aria-label*="message" i]',
    '[role="textbox"][contenteditable="true"][aria-label*="Aa"]',
    '[role="main"] [role="textbox"][contenteditable="true"]',
  ],
  messengerMessageNodes: [
    '[role="main"] [role="row"] [dir="auto"]',
    '[role="main"] [data-scope="messages_table"] [dir="auto"]',
    '[role="main"] [role="gridcell"] [dir="auto"]',
  ],
  fileInputs: [
    '[role="dialog"] input[type="file"][accept*="image"]',
    '[role="main"] input[type="file"][accept*="image"]',
    'input[type="file"][accept*="image"]',
    'input[type="file"]',
  ],
  submitButtonLabels: ["โพสต์", "post", "ส่ง", "send", "publish", "เผยแพร่"],
  warningKeywords: [
    "คุณถูกบล็อกชั่วคราว",
    "temporarily blocked",
    "restricted from posting",
    "จำกัดการโพสต์",
    "pending approval limit",
    "ครบกำหนดโพสต์ที่รออนุมัติ",
    "something went wrong",
    "limit how often you can post",
  ],
};

interface BootstrapPayload {
  ok: true;
  version: string;
  popularAreas: CompactArea[];
  transitStations: CompactStation[];
  propertyTypes: Record<string, { th: string; en: string; cn: string }>;
  agents: CompactAgentContact[];
  projects: CompactProject[];
  learnedRules?: StoredLearnedRules;
  fbSelectors?: RemoteFbSelectorConfig;
}

const getCachedPopularAreasForExt = unstable_cache(
  async (): Promise<CompactArea[]> => {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("popular_areas_v3")
      .select("name, province")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error || !data) return [];

    const out: CompactArea[] = [];
    for (const row of data as Array<{ name: unknown; province?: string | null }>) {
      const n = row.name;
      let th = "";
      let en = "";
      let cn = "";
      if (typeof n === "string") {
        th = n.trim();
      } else if (n && typeof n === "object") {
        const rec = n as Record<string, unknown>;
        th = typeof rec.th === "string" ? rec.th.trim() : "";
        en = typeof rec.en === "string" ? rec.en.trim() : "";
        cn = typeof rec.cn === "string" ? rec.cn.trim() : "";
      }
      if (!th && !en && !cn) continue;
      out.push({
        th,
        en,
        cn,
        ...(row.province ? { prov: row.province.trim() } : {}),
      });
    }
    return out;
  },
  ["ext-bootstrap-popular-areas-v1"],
  { revalidate: 31536000, tags: ["popular-areas", "master-data"] },
);

const getCachedAgentContactsForExt = unstable_cache(
  async (): Promise<CompactAgentContact[]> => {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("display_name, full_name, nickname, phone, line_id, wechat_id, whatsapp_id")
      .eq("is_active", true)
      .is("deleted_at", null)
      .limit(100);

    if (error || !data) return [];

    return (
      data as Array<{
        display_name?: string | null;
        full_name?: string | null;
        nickname?: string | null;
        phone?: string | null;
        line_id?: string | null;
        wechat_id?: string | null;
        whatsapp_id?: string | null;
      }>
    )
      .map((p) => {
        const name = (p.display_name || p.full_name || p.nickname || "").trim();
        if (!name) return null;
        return {
          name,
          ...(p.nickname?.trim() ? { nickname: p.nickname.trim() } : {}),
          ...(p.phone?.trim() ? { phone: p.phone.trim() } : {}),
          ...(p.line_id?.trim() ? { lineId: p.line_id.trim() } : {}),
          ...(p.wechat_id?.trim() ? { wechatId: p.wechat_id.trim() } : {}),
          ...(p.whatsapp_id?.trim() ? { whatsappId: p.whatsapp_id.trim() } : {}),
        };
      })
      .filter((x): x is CompactAgentContact => Boolean(x));
  },
  ["ext-bootstrap-agents-v1"],
  { revalidate: 86400, tags: ["profiles", "master-data"] },
);

const getCachedProjectsForExt = unstable_cache(
  async (): Promise<CompactProject[]> => {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("projects")
      .select("name, district, province, nearest_station_code")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(1000);

    if (error || !data) return [];

    const out: CompactProject[] = [];
    for (const row of data as Array<{
      name: unknown;
      district?: string | null;
      province?: string | null;
      nearest_station_code?: string | null;
    }>) {
      let nameTh = "";
      let nameEn = "";
      let nameCn = "";
      if (typeof row.name === "string") {
        nameTh = row.name.trim();
      } else if (row.name && typeof row.name === "object") {
        const rec = row.name as Record<string, unknown>;
        nameTh = typeof rec.th === "string" ? rec.th.trim() : "";
        nameEn = typeof rec.en === "string" ? rec.en.trim() : "";
        nameCn = typeof rec.cn === "string" ? rec.cn.trim() : "";
      }
      if (!nameTh && !nameEn && !nameCn) continue;
      out.push({
        nameTh: nameTh || nameEn,
        nameEn: nameEn || nameTh,
        ...(nameCn ? { nameCn } : {}),
        ...(row.district?.trim() ? { district: row.district.trim() } : {}),
        ...(row.province?.trim() ? { province: row.province.trim() } : {}),
        ...(row.nearest_station_code?.trim()
          ? { nearestStationCode: row.nearest_station_code.trim() }
          : {}),
      });
    }
    return out;
  },
  ["ext-bootstrap-projects-v1"],
  { revalidate: 86400, tags: ["projects", "master-data"] },
);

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
    const cacheKey = "vcc_ext_bootstrap_v1";

    if (!forceRefresh && redis) {
      try {
        const cached = await redis.get<BootstrapPayload>(cacheKey);
        if (cached && cached.ok && cached.version) {
          const etag = `"${cached.version}"`;
          if (ifNoneMatch && ifNoneMatch === etag) {
            return new NextResponse(null, {
              status: 304,
              headers: {
                ...CORS_HEADERS,
                ETag: etag,
                "Cache-Control": "private, max-age=86400",
                "X-VCC-Cache": "HIT-304",
              },
            });
          }
          return NextResponse.json(cached, {
            headers: {
              ...CORS_HEADERS,
              ETag: etag,
              "Cache-Control": "private, max-age=86400",
              "X-VCC-Cache": "HIT",
            },
          });
        }
      } catch {
        // Ignore Redis error
      }
    }

    const [popularAreas, rawStations, agents, projects, learnedRules, redisFbSelectors] =
      await Promise.all([
        getCachedPopularAreasForExt(),
        getTransitStationsAction().catch(() => []),
        getCachedAgentContactsForExt().catch(() => []),
        getCachedProjectsForExt().catch(() => []),
        redis
          ? redis.get<StoredLearnedRules>(LEARNED_RULES_KEY).catch(() => null)
          : Promise.resolve(null),
        redis
          ? redis.get<Partial<RemoteFbSelectorConfig>>(FB_SELECTORS_REDIS_KEY).catch(() => null)
          : Promise.resolve(null),
      ]);

    const fbSelectors: RemoteFbSelectorConfig = redisFbSelectors
      ? {
          ...DEFAULT_FB_SELECTORS,
          ...redisFbSelectors,
          version: redisFbSelectors.version || DEFAULT_FB_SELECTORS.version,
        }
      : DEFAULT_FB_SELECTORS;

    const transitStations: CompactStation[] = (rawStations || [])
      .map((s) => {
        const lbl = (s.label || {}) as Record<string, string>;
        const th = (lbl.th || "").trim();
        const en = (lbl.en || "").trim();
        const cn = (lbl.cn || "").trim();
        if (!th && !en && !cn) return null;
        return {
          code: s.code,
          ...(s.metadata?.transit_type ? { type: String(s.metadata.transit_type) } : {}),
          th,
          en,
          cn,
        };
      })
      .filter((x): x is CompactStation => Boolean(x));

    const propertyTypes: Record<string, { th: string; en: string; cn: string }> = {};
    for (const [key, cfg] of Object.entries(PROPERTY_TYPE_CONFIG)) {
      propertyTypes[key] = {
        th: cfg.label.th,
        en: cfg.label.en,
        cn: cfg.label.cn,
      };
    }

    const hashSource = JSON.stringify({
      a: popularAreas.length,
      s: transitStations.length,
      p: Object.keys(propertyTypes).length,
      g: agents.length,
      pr: projects.length,
      areas: popularAreas,
      stations: transitStations,
      agents,
      projects,
      lr: learnedRules?.updatedAt || "",
      fbSel: fbSelectors.version,
    });
    const version = crypto.createHash("sha1").update(hashSource).digest("hex").slice(0, 12);

    const payload: BootstrapPayload = {
      ok: true,
      version,
      popularAreas,
      transitStations,
      propertyTypes,
      agents,
      projects,
      ...(learnedRules ? { learnedRules } : {}),
      fbSelectors,
    };

    if (redis) {
      try {
        await redis.set(cacheKey, payload, { ex: 60 * 60 * 24 });
      } catch {
        // Ignore Redis write failure
      }
    }

    const etag = `"${version}"`;
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          "Cache-Control": "private, max-age=86400",
          "X-VCC-Cache": "MISS-304",
        },
      });
    }

    return NextResponse.json(payload, {
      headers: {
        ...CORS_HEADERS,
        ETag: etag,
        "Cache-Control": "private, max-age=86400",
        "X-VCC-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("[ExtBootstrap] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load bootstrap data" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
