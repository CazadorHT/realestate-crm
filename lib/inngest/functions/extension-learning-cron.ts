import { inngest } from "@/lib/inngest/client";
import { redis } from "@/lib/redis";
import { generateText } from "@/lib/ai/gemini";
import { sendAdminNotification } from "@/lib/telegram";
import {
  LEARNING_AGG_KEY,
  LEARNED_RULES_KEY,
  type LearningAggStore,
  type StoredLearnedRules,
} from "@/app/api/extension/learning-feedback/route";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function mergeKeywordList(existing: string[], incoming: unknown, maxLen = 25): string[] {
  const set = new Set<string>(existing.map((s) => s.trim()).filter(Boolean));
  if (Array.isArray(incoming)) {
    for (const raw of incoming) {
      const s = String(raw || "").trim();
      if (s.length >= 2 && s.length <= 40) set.add(s);
    }
  }
  return Array.from(set).slice(0, maxLen);
}

export async function distillExtensionLearningCore() {
  if (!redis) {
    return { ok: false as const, skipped: "redis_unavailable" };
  }

  const agg = await redis.get<LearningAggStore>(LEARNING_AGG_KEY);
  if (!agg) {
    return { ok: true as const, skipped: "no_learning_data_yet" };
  }

  const existingRules = (await redis.get<StoredLearnedRules>(LEARNED_RULES_KEY)) || {
    agentKeywords: [],
    tenantKeywords: [],
    ownerKeywords: [],
    hotSearchPhrases: [],
    topDemand: [],
    updatedAt: new Date().toISOString(),
  };

  const topAreas = Object.entries(agg.areaCounts || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const topBudgets = Object.entries(agg.budgetBuckets || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topPhrases = Object.entries(agg.phraseCounts || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const corrections = (agg.correctionSamples || []).slice(0, 30);

  let aiResult: {
    agentKeywords?: string[];
    tenantKeywords?: string[];
    ownerKeywords?: string[];
    hotSearchPhrases?: string[];
    weeklyInsightTh?: string;
  } = {};

  try {
    const prompt = `คุณคือระบบ AI วิเคราะห์พฤติกรรมผู้เช่าอสังหาฯ ใน Facebook Groups สำหรับทีม VCC Asset
ข้อมูลสถิติที่ Extension เก็บได้ล่าสุด:
- ย่านที่มีคนหาเยอะสุด: ${JSON.stringify(topAreas)}
- ช่วงงบประมาณฮิต: ${JSON.stringify(topBudgets)}
- ความต้องการ/คำค้นที่พบบ่อย: ${JSON.stringify(topPhrases)}
- ตัวอย่างโพสต์ที่ทีมกดแก้ป้าย (Radar ทายผิด): ${JSON.stringify(corrections)}

โปรดตอบกลับเป็น JSON ล้วน (ห้ามมี markdown) ตามโครงสร้างนี้:
{
  "agentKeywords": ["คำหรือวลีสั้นๆ ที่บ่งชี้ว่าเป็นเอเจนต์ สูงสุด 6 คำ"],
  "tenantKeywords": ["คำหรือวลีสั้นๆ ที่บ่งชี้ว่าเป็นผู้เช่าตัวจริง สูงสุด 6 คำ"],
  "ownerKeywords": ["คำหรือวลีสั้นๆ ที่บ่งชี้ว่าเป็นเจ้าของทรัพย์ตัวจริง สูงสุด 6 คำ"],
  "hotSearchPhrases": ["คำค้นหายอดฮิตที่ควรใช้ล่าผู้เช่า สูงสุด 5 คำ"],
  "weeklyInsightTh": "สรุปสั้นๆ 3-4 บรรทัดภาษาไทยว่าสัปดาห์นี้คนหาห้องโซนไหน งบไหน และทีมควรไปหาทรัพย์แบบไหนมาเติมพอร์ต"
}`;
    const aiRes = await generateText(prompt);
    const rawText = aiRes.text || "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch?.[0]) {
      aiResult = JSON.parse(jsonMatch[0]);
    }
  } catch (aiErr) {
    console.warn("[DistillExtensionLearning] Gemini fallback:", aiErr);
  }

  const nowIso = new Date().toISOString();
  const nextRules: StoredLearnedRules = {
    agentKeywords: mergeKeywordList(existingRules.agentKeywords, aiResult.agentKeywords),
    tenantKeywords: mergeKeywordList(existingRules.tenantKeywords, aiResult.tenantKeywords),
    ownerKeywords: mergeKeywordList(existingRules.ownerKeywords, aiResult.ownerKeywords),
    hotSearchPhrases: mergeKeywordList(existingRules.hotSearchPhrases, aiResult.hotSearchPhrases, 12),
    topDemand: [
      ...topAreas.slice(0, 6).map(([label, count]) => ({ label, count, kind: "area" as const })),
      ...topBudgets.slice(0, 4).map(([label, count]) => ({ label, count, kind: "budget" as const })),
      ...topPhrases.slice(0, 5).map(([label, count]) => ({ label, count, kind: "phrase" as const })),
    ],
    updatedAt: nowIso,
  };

  await redis.set(LEARNED_RULES_KEY, nextRules, { ex: 60 * 60 * 24 * 30 });
  // Invalidate bootstrap cache so all extensions pull the freshly distilled rules
  await redis.del("vcc_ext_bootstrap_v1").catch(() => {});

  const tgLines = [
    `🧠 <b>สรุปพฤติกรรมผู้เช่า & อัปเดตสมอง Extension ประจำสัปดาห์</b>`,
    topAreas.length > 0
      ? `📍 <b>โซนคนหาเยอะสุด:</b> ${escapeHtml(topAreas.slice(0, 5).map(([a, c]) => `${a} (${c})`).join(", "))}`
      : "",
    topBudgets.length > 0
      ? `💰 <b>งบประมาณฮิต:</b> ${escapeHtml(topBudgets.slice(0, 3).map(([b, c]) => `${b} (${c})`).join(", "))}`
      : "",
    topPhrases.length > 0
      ? `🔥 <b>ความต้องการมาแรง:</b> ${escapeHtml(topPhrases.slice(0, 4).map(([p, c]) => `${p} (${c})`).join(", "))}`
      : "",
    aiResult.weeklyInsightTh ? `\n💡 <b>AI แนะนำ:</b>\n${escapeHtml(aiResult.weeklyInsightTh)}` : "",
    `\n✅ อัปเดตกฎอัตโนมัติแล้ว (Agent: ${nextRules.agentKeywords.length}, Tenant: ${nextRules.tenantKeywords.length}, Owner: ${nextRules.ownerKeywords.length})`,
  ].filter(Boolean);

  await sendAdminNotification(tgLines.join("\n"), { parseMode: "HTML" }).catch(() => {});

  return {
    ok: true as const,
    rulesUpdated: {
      agentKeywords: nextRules.agentKeywords.length,
      tenantKeywords: nextRules.tenantKeywords.length,
      ownerKeywords: nextRules.ownerKeywords.length,
      hotSearchPhrases: nextRules.hotSearchPhrases.length,
    },
    insight: aiResult.weeklyInsightTh || null,
  };
}

/**
 * ⏰ weekly-extension-learning-distill
 * Runs every Monday at 08:00 AM ICT (01:00 UTC) via Inngest.
 */
export const weeklyExtensionLearningDistillCron = inngest.createFunction(
  {
    id: "weekly-extension-learning-distill",
    name: "Weekly Extension Learning & Demand Distillation",
    triggers: [{ cron: "0 1 * * 1" }],
  },
  async ({ step }) => {
    return step.run("distill-extension-learning", async () => {
      return distillExtensionLearningCore();
    });
  },
);
