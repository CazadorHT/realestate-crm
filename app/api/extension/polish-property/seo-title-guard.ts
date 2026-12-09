export interface GeoDictEntry {
  kind: "station" | "area" | "project" | "city";
  transitType?: string;
  th: string;
  en: string;
  cn: string;
  ru: string;
}

export const THAI_PROVINCE_CITY_ENTRIES: GeoDictEntry[] = [
  { kind: "city", th: "กรุงเทพมหานคร", en: "Bangkok", cn: "曼谷", ru: "Бангкок" },
  { kind: "city", th: "กรุงเทพฯ", en: "Bangkok", cn: "曼谷", ru: "Бангкок" },
  { kind: "city", th: "กรุงเทพ", en: "Bangkok", cn: "曼谷", ru: "Бангкок" },
  { kind: "city", th: "ภูเก็ต", en: "Phuket", cn: "普吉", ru: "Пхукет" },
  { kind: "city", th: "พัทยา", en: "Pattaya", cn: "芭提雅", ru: "Паттайя" },
  { kind: "city", th: "ชลบุรี", en: "Chonburi", cn: "春武里", ru: "Чонбури" },
  { kind: "city", th: "เชียงใหม่", en: "Chiang Mai", cn: "清迈", ru: "Чиангмай" },
  { kind: "city", th: "หัวหิน", en: "Hua Hin", cn: "华欣", ru: "Хуахин" },
  { kind: "city", th: "ประจวบคีรีขันธ์", en: "Prachuap Khiri Khan", cn: "巴蜀", ru: "Прачуапкхирикхан" },
  { kind: "city", th: "นนทบุรี", en: "Nonthaburi", cn: "暖武里", ru: "Нонтхабури" },
  { kind: "city", th: "ปทุมธานี", en: "Pathum Thani", cn: "巴吞他尼", ru: "Патхумтхани" },
  { kind: "city", th: "สมุทรปราการ", en: "Samut Prakan", cn: "北榄", ru: "Самутпракан" },
  { kind: "city", th: "เกาะสมุย", en: "Koh Samui", cn: "苏梅岛", ru: "Самуи" },
  { kind: "city", th: "สมุย", en: "Samui", cn: "苏梅岛", ru: "Самуи" },
  { kind: "city", th: "สุราษฎร์ธานี", en: "Surat Thani", cn: "素叻他尼", ru: "Сураттхани" },
  { kind: "city", th: "กระบี่", en: "Krabi", cn: "甲米", ru: "Краби" },
  { kind: "city", th: "ระยอง", en: "Rayong", cn: "罗勇", ru: "Районг" },
  { kind: "city", th: "เขาใหญ่", en: "Khao Yai", cn: "考艾", ru: "Кхао Яй" },
  { kind: "city", th: "ขอนแก่น", en: "Khon Kaen", cn: "孔敬", ru: "Кхонкэн" },
  { kind: "city", th: "เชียงราย", en: "Chiang Rai", cn: "清莱", ru: "Чианграй" },
  { kind: "city", th: "หาดใหญ่", en: "Hat Yai", cn: "合艾", ru: "Хатъяй" },
  { kind: "city", th: "พระนครศรีอยุธยา", en: "Ayutthaya", cn: "大城", ru: "Аюттхая" },
  { kind: "city", th: "อยุธยา", en: "Ayutthaya", cn: "大城", ru: "Аюттхая" },
];

export const HAS_THAI_CHAR = /[\u0E00-\u0E7F]/;

const THAI_DIGIT_MAP: Record<string, string> = {
  "๐": "0",
  "๑": "1",
  "๒": "2",
  "๓": "3",
  "๔": "4",
  "๕": "5",
  "๖": "6",
  "๗": "7",
  "๘": "8",
  "๙": "9",
};

export function convertThaiDigits(text: string): string {
  return text.replace(/[๐-๙]/g, (d) => THAI_DIGIT_MAP[d] ?? d);
}

export function sanitizeSeoTitle(val: unknown): string {
  if (typeof val !== "string") return "";
  return val
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}★☆✨🔥💥✅📌📍🔴🟢🔵🟠🟡⚫⚪]+/gu, " ")
    .replace(/#[^\s#]+/g, "")
    .replace(/^\s*(?:FOR\s+(?:RENT|SALE(?:\s*(?:&|AND)\s*RENT)?)\s*[|\-:]\s*)/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripTransitPrefix(name: string): string {
  return name.replace(/^(?:BTS|MRT|ARL|SRT|BRT|Airport\s*Rail\s*Link)\s*/i, "").trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findMatchingGeoEntries(text: string, dict: GeoDictEntry[]): GeoDictEntry[] {
  if (!text) return [];
  const combinedDict = [...dict, ...THAI_PROVINCE_CITY_ENTRIES];
  const normalizedText = text.replace(/[\u200B-\u200D\uFEFF]/g, "");
  const lower = normalizedText.toLowerCase();
  const matched: GeoDictEntry[] = [];
  const seen = new Set<string>();

  // Sort longer Thai names first so specific stations/areas/projects match before shorter substrings
  const sorted = [...combinedDict].sort(
    (a, b) => stripTransitPrefix(b.th).length - stripTransitPrefix(a.th).length,
  );

  for (const entry of sorted) {
    const coreTh = entry.kind === "station" ? stripTransitPrefix(entry.th) : entry.th.trim();
    const coreEn = entry.kind === "station" ? stripTransitPrefix(entry.en) : entry.en.trim();
    const thHit = coreTh.length >= 2 && lower.includes(coreTh.toLowerCase());
    const enHit =
      !thHit &&
      coreEn.length >= 3 &&
      new RegExp(`\\b${escapeRegExp(coreEn)}\\b`, "i").test(normalizedText);

    if (thHit || enHit) {
      const key =
        entry.kind === "city"
          ? `city:${entry.en}`
          : `${entry.kind}:${entry.transitType || ""}:${coreTh || coreEn}`;
      if (!seen.has(key)) {
        seen.add(key);
        matched.push(entry);
      }
    }
  }

  // Cap to keep prompt concise (max 8 stations + 8 areas + 4 projects + 2 cities)
  const stations = matched.filter((e) => e.kind === "station").slice(0, 8);
  const areas = matched.filter((e) => e.kind === "area").slice(0, 8);
  const projects = matched.filter((e) => e.kind === "project").slice(0, 4);
  const cities = matched.filter((e) => e.kind === "city").slice(0, 2);
  return [...cities, ...projects, ...stations, ...areas];
}

export function formatGeoPromptHint(entries: GeoDictEntry[]): string {
  if (entries.length === 0) return "";
  const kindLabelMap: Record<GeoDictEntry["kind"], string> = {
    station: "สถานี",
    area: "ย่าน",
    project: "โครงการ",
    city: "เมือง/จังหวัด",
  };
  const lines = entries
    .map((e) => {
      const prefix = e.kind === "station" && e.transitType ? `${e.transitType} ` : "";
      const labelTh = e.th
        ? e.th.toUpperCase().startsWith(prefix.trim()) && prefix
          ? e.th
          : `${prefix}${e.th}`
        : e.en;
      const cleanEn = e.en && !HAS_THAI_CHAR.test(e.en) ? e.en : "";
      const cleanCn = e.cn && !HAS_THAI_CHAR.test(e.cn) ? e.cn : "";
      const cleanRu = e.ru && !HAS_THAI_CHAR.test(e.ru) ? e.ru : "";
      const parts: string[] = [];
      if (cleanEn) {
        parts.push(
          `EN="${cleanEn.toUpperCase().startsWith(prefix.trim()) && prefix ? cleanEn : `${prefix}${cleanEn}`}"`,
        );
      }
      if (cleanCn) {
        const cnPrefix = e.kind === "station" && e.transitType ? e.transitType : "";
        parts.push(
          `CN="${cnPrefix && !cleanCn.toUpperCase().startsWith(cnPrefix) ? `${cnPrefix}${cleanCn}` : cleanCn}"`,
        );
      }
      if (cleanRu) {
        parts.push(
          `RU="${cleanRu.toUpperCase().startsWith(prefix.trim()) && prefix ? cleanRu : `${prefix}${cleanRu}`}"`,
        );
      }
      if (parts.length === 0) return null;
      return `     • ${kindLabelMap[e.kind]} ${labelTh} → ${parts.join(" | ")}`;
    })
    .filter((x): x is string => Boolean(x));

  if (lines.length === 0) return "";
  return `\n   - **พจนานุกรมชื่อโครงการ สถานี ย่านทำเล และเมืองจากฐานข้อมูล CRM (ให้ใช้คำแปลนี้เป็นหลักใน title_en / title_cn / title_ru):**\n${lines.join("\n")}`;
}

export function replaceThaiWithCrmDict(
  title: string,
  lang: "en" | "cn" | "ru",
  entries: GeoDictEntry[],
): string {
  if (!title) return "";
  let result = convertThaiDigits(title.replace(/[\u200B-\u200D\uFEFF]/g, ""));
  if (!HAS_THAI_CHAR.test(result)) return result;

  const combined = [...entries, ...THAI_PROVINCE_CITY_ENTRIES];

  const resolveTarget = (e: GeoDictEntry): string => {
    const cleanEn = e.en && !HAS_THAI_CHAR.test(e.en) ? e.en : "";
    const cleanCn = e.cn && !HAS_THAI_CHAR.test(e.cn) ? e.cn : "";
    const cleanRu = e.ru && !HAS_THAI_CHAR.test(e.ru) ? e.ru : "";
    if (lang === "cn") {
      // For projects, falling back to official English project name is valid and preferred in Chinese SEO titles
      return cleanCn || (e.kind === "project" ? cleanEn : "");
    }
    if (lang === "en") return cleanEn;
    return cleanRu || cleanEn;
  };

  // Replace longest Thai phrases first so "ห้าแยกลาดพร้าว" matches before "ลาดพร้าว"
  const sorted = [...combined]
    .filter((e) => e.th && resolveTarget(e))
    .sort((a, b) => {
      const aLen = (a.kind === "station" ? stripTransitPrefix(a.th) : a.th.trim()).length;
      const bLen = (b.kind === "station" ? stripTransitPrefix(b.th) : b.th.trim()).length;
      return bLen - aLen;
    });

  for (const e of sorted) {
    const coreTh = e.kind === "station" ? stripTransitPrefix(e.th) : e.th.trim();
    if (coreTh.length < 2) continue;
    const targetRaw = resolveTarget(e);
    const coreTarget = e.kind === "station" ? stripTransitPrefix(targetRaw) : targetRaw.trim();
    if (!coreTarget) continue;

    if (e.kind === "station") {
      // Match optional "รถไฟฟ้า", transit prefix, and "สถานี" before the Thai name
      // so we don't duplicate "BTS BTS通罗" or leave "รถไฟฟ้า"/"สถานี" behind
      const re = new RegExp(
        `(?:รถไฟฟ้า\\s*)?((?:BTS|MRT|ARL|SRT|Airport\\s*Rail\\s*Link)\\s*)?(?:รถไฟฟ้า\\s*)?(?:สถานี\\s*)?${escapeRegExp(coreTh)}`,
        "gi",
      );
      result = result.replace(re, (_match, existingPrefix: string | undefined) => {
        if (existingPrefix) {
          const cleanPrefix = /airport\s*rail\s*link/i.test(existingPrefix)
            ? "ARL"
            : existingPrefix.trim().toUpperCase();
          return lang === "cn" ? `${cleanPrefix}${coreTarget}` : `${cleanPrefix} ${coreTarget}`;
        }
        return targetRaw;
      });
    } else {
      const re = new RegExp(escapeRegExp(coreTh), "gi");
      result = result.replace(re, coreTarget);
    }
  }

  return result.replace(/(公寓|别墅|办公楼)\1+/g, "$1").replace(/\s+/g, " ").trim();
}

export function stripResidualThai(text: string): string {
  return convertThaiDigits(text.replace(/[\u200B-\u200D\uFEFF]/g, ""))
    // Remove Thai sandwiched directly between CJK chars without introducing a stray space
    .replace(/(?<=[\u4e00-\u9fff])[\u0E00-\u0E7F]+(?=[\u4e00-\u9fff])/g, "")
    .replace(/[\u0E00-\u0E7F]+/g, " ")
    .replace(/\s*(?:\(\s*\)|\[\s*\]|（\s*）)\s*(?=[\u4e00-\u9fff,，。]|$)/g, "")
    .replace(/\(\s*\)|\[\s*\]|（\s*）/g, "")
    .replace(/近\s*(?:(?:BTS|MRT|ARL|SRT)\s*)?(?=$|\s|,|，|\d+房|\d+㎡)/gi, "")
    .replace(/\bnear\s+(?:(?:BTS|MRT|ARL|SRT)\s*)?(?=$|,|，)/gi, "")
    .replace(/\s*[-/|]\s*(?=$|,|，)/g, "")
    .replace(/^\s*[-/|]\s*/g, "")
    .replace(/\s+([,，。])/g, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+/g, " ")
    .trim();
}

export async function guardNonThaiSeoTitles(params: {
  titleTh: string;
  titleEn: string;
  titleCn: string;
  titleRu: string;
  /** Full CRM dictionary used for deterministic 0ms replacement (uncapped) */
  fullGeoDict?: GeoDictEntry[];
  /** Compact matched subset used for AI repair prompt hints */
  matchedGeo: GeoDictEntry[];
  projectNameEn?: string;
  propTypeStr?: string;
  popularArea?: string;
  transitStationName?: string;
  rewriteWithAi: (prompt: string) => Promise<string>;
}): Promise<{
  titleEn: string;
  titleCn: string;
  titleRu: string;
  aiRepairCalled: boolean;
}> {
  const dictForReplace =
    params.fullGeoDict && params.fullGeoDict.length > 0 ? params.fullGeoDict : params.matchedGeo;

  let titleEn = replaceThaiWithCrmDict(params.titleEn, "en", dictForReplace);
  let titleCn = replaceThaiWithCrmDict(params.titleCn, "cn", dictForReplace);
  let titleRu = replaceThaiWithCrmDict(params.titleRu, "ru", dictForReplace);

  const taintedTitles: Partial<Record<"title_en" | "title_cn" | "title_ru", string>> = {};
  if (HAS_THAI_CHAR.test(titleEn)) taintedTitles.title_en = titleEn;
  if (HAS_THAI_CHAR.test(titleCn)) taintedTitles.title_cn = titleCn;
  if (HAS_THAI_CHAR.test(titleRu)) taintedTitles.title_ru = titleRu;

  let aiRepairCalled = false;

  if (Object.keys(taintedTitles).length > 0) {
    aiRepairCalled = true;
    try {
      const repairGeoHint = formatGeoPromptHint(params.matchedGeo);
      const repairPrompt = `Fix the following real estate SEO titles so they contain ZERO Thai characters (ก-ฮ).
Translate or transliterate every Thai project name, area/district name, and BTS/MRT station name into the target language (official English project names are allowed in Chinese/Russian, but NO Thai script at all).

Context:
- Thai title: ${params.titleTh}
- English project name: ${params.projectNameEn || ""}
- Property type: ${params.propTypeStr || ""}
- Area: ${params.popularArea || ""}
- Transit: ${params.transitStationName || ""}${repairGeoHint}

Titles to fix (return JSON with the exact same keys only, no markdown):
${JSON.stringify(taintedTitles, null, 2)}`;

      const rawRepair = await params.rewriteWithAi(repairPrompt);
      const repairCleaned = rawRepair
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const repairMatch = repairCleaned.match(/\{[\s\S]*\}/);
      if (repairMatch) {
        const repaired = JSON.parse(repairMatch[0]) as Record<string, unknown>;
        if (taintedTitles.title_en && typeof repaired.title_en === "string") {
          titleEn = replaceThaiWithCrmDict(
            sanitizeSeoTitle(repaired.title_en),
            "en",
            dictForReplace,
          );
        }
        if (taintedTitles.title_cn && typeof repaired.title_cn === "string") {
          titleCn = replaceThaiWithCrmDict(
            sanitizeSeoTitle(repaired.title_cn),
            "cn",
            dictForReplace,
          );
        }
        if (taintedTitles.title_ru && typeof repaired.title_ru === "string") {
          titleRu = replaceThaiWithCrmDict(
            sanitizeSeoTitle(repaired.title_ru),
            "ru",
            dictForReplace,
          );
        }
      }
    } catch {
      // Fall through to deterministic residual Thai stripping below
    }

    if (HAS_THAI_CHAR.test(titleEn)) titleEn = stripResidualThai(titleEn);
    if (HAS_THAI_CHAR.test(titleCn)) titleCn = stripResidualThai(titleCn);
    if (HAS_THAI_CHAR.test(titleRu)) titleRu = stripResidualThai(titleRu);
  }

  return { titleEn, titleCn, titleRu, aiRepairCalled };
}
