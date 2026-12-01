import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { generateText } from "@/lib/ai/gemini";
import { getListingTypeFromDb, getPropertyTypeFromDb } from "@/features/properties/labels";
import { getTransitStationsAction } from "@/features/properties/actions/fetch-master-data";

export const maxDuration = 45;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function stripHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getLangString(val: unknown, lang: "th" | "en" | "cn"): string {
  if (!val) return "";
  if (typeof val === "string") return lang === "th" ? val : "";
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const v = rec[lang];
    return typeof v === "string" ? v.trim() : "";
  }
  return "";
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
      propertyId?: string;
      updatedAt?: string;
      property?: { id?: string; updatedAt?: string };
      forceRefresh?: boolean;
    };
    const propertyId = (body.propertyId || body.property?.id || "").trim();
    if (!propertyId) {
      return NextResponse.json(
        { ok: false, error: "Missing propertyId" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    // Fast-path Redis check BEFORE touching Supabase (0 Supabase egress on cache hit!)
    const hintUpdatedAt = (body.updatedAt || body.property?.updatedAt || "").trim();
    if (!body.forceRefresh && redis && hintUpdatedAt) {
      try {
        const hintKey = `vcc_ext_wechat_note_v1:${propertyId}:${hintUpdatedAt.replace(/[^a-zA-Z0-9]/g, "")}`;
        const cached = await redis.get<string>(hintKey);
        if (cached && /[\u4e00-\u9fff]/.test(cached)) {
          return NextResponse.json(
            { ok: true, text: cached, cached: true },
            { headers: CORS_HEADERS },
          );
        }
      } catch {
        // Ignore Redis error and fall through to DB
      }
    }

    const supabase = createAdminClient();
    const { data: row, error } = await supabase
      .from("properties_core")
      .select(
        `
        id,
        slug,
        listing_type,
        property_type,
        sale_price,
        rent_price,
        bedrooms,
        bathrooms,
        floor_area,
        land_area,
        updated_at,
        projects (
          name
        ),
        properties_details (
          title,
          description,
          address_info,
          amenities,
          transit_info,
          pricing_details,
          meta_data
        ),
        property_features (
          features (
            name,
            name_en,
            name_cn,
            category
          )
        )
      `,
      )
      .eq("id", propertyId)
      .maybeSingle();

    if (error || !row) {
      return NextResponse.json(
        { ok: false, error: error?.message || "Property not found" },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    const updatedKey = String(row.updated_at || "0").replace(/[^a-zA-Z0-9]/g, "");
    const cacheKey = `vcc_ext_wechat_note_v1:${propertyId}:${updatedKey}`;

    if (!body.forceRefresh && redis) {
      try {
        const cached = await redis.get<string>(cacheKey);
        if (cached && /[\u4e00-\u9fff]/.test(cached)) {
          return NextResponse.json(
            { ok: true, text: cached, cached: true },
            { headers: CORS_HEADERS },
          );
        }
      } catch {
        // Ignore Redis error
      }
    }

    const detailsRaw = Array.isArray(row.properties_details)
      ? row.properties_details[0]
      : row.properties_details;
    const details = (detailsRaw || {}) as Record<string, any>;

    const projectRaw = Array.isArray(row.projects) ? row.projects[0] : row.projects;
    const projectObj = (projectRaw || {}) as { name?: string | { th?: string; en?: string; cn?: string } };
    const projectName =
      (typeof projectObj.name === "string"
        ? projectObj.name
        : projectObj.name?.en || projectObj.name?.cn || projectObj.name?.th) ||
      details.meta_data?.project_name_en ||
      details.meta_data?.project_name ||
      "";

    const titleCn = getLangString(details.title, "cn");
    const titleEn = getLangString(details.title, "en");
    const titleTh = getLangString(details.title, "th");

    const descCn = stripHtml(getLangString(details.description, "cn"));
    const descEn = stripHtml(getLangString(details.description, "en"));
    const descTh = stripHtml(getLangString(details.description, "th"));

    const address = (details.address_info || {}) as Record<string, any>;
    const amenities = (details.amenities || {}) as Record<string, any>;
    const pricing = (details.pricing_details || {}) as Record<string, any>;
    const transitInfo = (details.transit_info || {}) as Record<string, any>;

    // Resolve transit station Chinese names from CRM master_data (cached 1 year)
    const stationZhLookup = new Map<string, string>();
    try {
      const stations = await getTransitStationsAction();
      for (const s of stations || []) {
        const lbl = (s.label || {}) as Record<string, string>;
        const en = (lbl.en || "").trim();
        const cn = (lbl.cn || "").trim();
        const formatted = en && cn ? `${en}（${cn}）` : cn || en;
        if (!formatted) continue;
        if (lbl.th) stationZhLookup.set(lbl.th.trim().toLowerCase(), formatted);
        if (en) stationZhLookup.set(en.trim().toLowerCase(), formatted);
        if (s.code) {
          stationZhLookup.set(s.code.trim().toLowerCase(), formatted);
          stationZhLookup.set(s.code.replace(/_/g, " ").trim().toLowerCase(), formatted);
        }
      }
    } catch {
      // Ignore master data failure
    }

    const rawTransits: Array<Record<string, any>> = Array.isArray(transitInfo?.transits)
      ? transitInfo.transits
      : Array.isArray(transitInfo)
        ? transitInfo
        : [];

    const resolvedTransits = rawTransits
      .map((t) => {
        if (!t) return null;
        const typeStr = String(t.type || t.transit_type || "").toUpperCase();
        const prefix =
          typeStr === "BTS" || typeStr === "MRT" || typeStr === "ARL" || typeStr === "SRT"
            ? `${typeStr} `
            : "";
        const cnDirect = (t.station_name_cn || "").trim();
        const enDirect = (t.station_name_en || "").trim();
        const thDirect = (t.station_name || "").trim();
        const fromLookup =
          stationZhLookup.get(thDirect.toLowerCase()) ||
          stationZhLookup.get(enDirect.toLowerCase()) ||
          "";
        const namePart =
          enDirect && cnDirect
            ? `${enDirect}（${cnDirect}）`
            : fromLookup || cnDirect || enDirect || thDirect;
        if (!namePart) return null;
        const dist = t.distance_meters ? `（约${t.distance_meters}米）` : "";
        return `${prefix}${namePart}${dist}`;
      })
      .filter((x): x is string => Boolean(x));

    const nearbyPlaces: string[] = Array.isArray(transitInfo?.places)
      ? transitInfo.places
          .map((p: Record<string, any>) => {
            const n = p.name_cn || p.name_en || p.name || "";
            const dist = p.distance_meters ? `(${p.distance_meters}m)` : "";
            return n ? `${n}${dist}` : "";
          })
          .filter(Boolean)
      : [];

    const featuresCn: string[] = Array.isArray(row.property_features)
      ? row.property_features
          .map((pf: Record<string, any>) => {
            const f = pf?.features;
            if (!f) return "";
            return f.name_cn || f.name_en || f.name || "";
          })
          .filter(Boolean)
      : [];

    const salePrice = row.sale_price ? Number(row.sale_price) : null;
    const rentPrice = row.rent_price ? Number(row.rent_price) : null;
    const listingType =
      getListingTypeFromDb(row.listing_type as number) ||
      (salePrice && rentPrice ? "SALE_AND_RENT" : salePrice ? "SALE" : "RENT");
    const propertyType = getPropertyTypeFromDb(row.property_type as number) || "CONDO";

    const areaDisplay = [
      address.popular_area_cn || address.popular_area_en || address.popular_area || "",
      address.district_cn || address.district_en || address.district || "",
      address.province_cn || address.province_en || address.province || "曼谷",
    ]
      .filter(Boolean)
      .join(" / ");

    const prompt = `你是曼谷高端房产公司 VCC Asset 的专业中文置业顾问。
请根据以下 CRM 真实房源数据（其中包含我们已翻译好的中文标题、中文详情、地铁站中文名及配套设施），整理成一篇格式清晰、高级、可直接粘贴到 **WeChat Note（微信笔记）** 发给中国客户的房源介绍。

【CRM 房源原始数据】
- 项目名称：${projectName || titleEn || titleCn || titleTh}
- 交易类型：${listingType}（出售价格：${salePrice ? `${salePrice.toLocaleString()} 泰铢` : "无"}｜月租金：${rentPrice ? `${rentPrice.toLocaleString()} 泰铢/月` : "无"}）
- 物业类型：${propertyType}
- 区域地点：${areaDisplay}
- 户型面积：${row.bedrooms ?? "-"} 卧 ${row.bathrooms ?? "-"} 卫${amenities.unit_layout && amenities.unit_layout !== "SIMPLEX" ? `（户型类别：${amenities.unit_layout}）` : ""}｜使用面积：${row.floor_area ? `${row.floor_area} ㎡` : "-"}｜土地面积：${row.land_area ? `${row.land_area} 平方哇` : "无"}
- 租赁/交易参数：最短租期 ${pricing.min_contract_months ?? "默认1年"} 个月｜押金 ${pricing.deposit_months ?? "2"} 个月｜预付 ${pricing.advance_months ?? "1"} 个月｜允许宠物：${amenities.is_pet_friendly ? "是（Pet Friendly）" : "未注明/否"}｜楼层：${amenities.floor ?? "-"}｜车位：${amenities.parking_spaces ?? amenities.parking ?? "-"}｜装修状态：${amenities.furnishing ?? "-"}
- 附近交通（CRM已翻译）：${resolvedTransits.length > 0 ? resolvedTransits.join("、") : "见详情"}
- 附近地标：${nearbyPlaces.length > 0 ? nearbyPlaces.join("、") : "见详情"}
- 项目/房屋配套（CRM已翻译）：${featuresCn.length > 0 ? featuresCn.join("、") : "见详情"}
- CRM 中文标题：${titleCn || "无"}
- CRM 英文标题：${titleEn || "无"}
- CRM 中文详情（优先参考）：
${(descCn || "").slice(0, 2200) || "无"}
- CRM 泰/英详情（补充参考）：
${(descEn || descTh || "").slice(0, 1600) || "无"}

【严格输出格式要求】
1. **绝对禁止出现任何泰文字符（ก-ฮ）！** 所有地名、地铁站、商场、医院、学校、亮点必须使用自然准确的**简体中文**（专有名词/项目名/国际学校/商场/BTS站名可保留英文或写"英文（中文）"，如 BTS Udom Suk（乌东素））。
2. **严格遵守以下结构和标题（用 **加粗** 标记板块标题，第一行标题与正文之间放一行 --- 作为 Divider Line）**：

🌟【出售／出租】[核心卖点]｜[户型／面积]｜[交通或地段优势]｜[项目名称] 🏙️✨
---
📍 项目名称：[项目名称]
📌 地点：[区域／地段，曼谷]

💰 **价格信息**
• 出售价格：[如有出售价才写，格式如 11,000,000 泰铢]
• 月租金：[如有月租金才写，格式如 60,000 泰铢/月]

📋 **交易／租赁条件**
• 最短租期：[如有出租才写]
• 押金：[如有出租才写]
• 预付租金：[如有出租才写]
• 其他条件：[宠物/注册公司/过户费等补充说明]

🏠 **房屋基本信息**
• 房屋类型：[公寓／独栋别墅／联排别墅／Home Office等]
• 使用面积：[如 30.56㎡]
• 土地面积：[如有土地面积才写，无则省略该行]
• 户型：[如 1卧1卫]
• 楼层：[如有楼层信息才写，无则省略]
• 停车位：[如有车位信息才写，无则省略]
• 房屋状态：[如 全新／精装修，可立即入住]

🛋️ **家具及家电**
• 家具：[根据详情整理]
• 家电：[根据详情整理]
• 特别配置：[如有智能家居/私家电梯/浴缸/挑高等才写，无则省略]

✨ **房屋特色与核心优势**
• [卖点1]
• [卖点2]
• [卖点3]

🏢 **项目配套设施**
• [设施1]
• [设施2]
• [设施3]
• [安全系统]

📍 **交通及周边配套**
🚇 交通：[BTS／MRT／高速公路，使用中文或英文（中文）]
🛍️ 商场：[如有则写，无则省略]
🏥 医院：[如有则写，无则省略]
🎓 学校：[如有则写，无则省略]
🏢 商业区域：[附近商圈／CBD]

📩 欢迎私信咨询及预约看房！

3. **真实准确**：严禁编造不存在的价格、楼层、面积或设施。如果只有出租没有出售，标题写【出租】且只保留月租金；如果只有出售没有出租，标题写【出售】且只保留出售价格。
4. **严禁输出任何解释性废话、Markdown代码块标记（\`\`\`）或 URL 链接**，直接输出最终 WeChat Note 正文。`;

    const aiRes = await generateText(prompt);
    const cleaned = aiRes.text
      .trim()
      .replace(/^```(?:\w+)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .replace(/[\u0E00-\u0E7F]+/g, "")
      .replace(/\r\n/g, "\n")
      .trim();

    if (redis && cleaned && /[\u4e00-\u9fff]/.test(cleaned)) {
      try {
        await redis.set(cacheKey, cleaned, { ex: 60 * 60 * 24 });
      } catch {
        // Ignore Redis write error
      }
    }

    return NextResponse.json(
      { ok: true, text: cleaned, cached: false },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[WeChatNote] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to generate WeChat note" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
