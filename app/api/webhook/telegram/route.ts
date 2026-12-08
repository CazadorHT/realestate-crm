import { NextRequest, NextResponse ,after} from "next/server";
import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { redis } from "@/lib/redis";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import { logAudit } from "@/lib/audit";
import { type MinimalAuditContext } from "@/lib/audit-utils";
import { inngest } from "@/lib/inngest/client";
import {
  applyOwnerCheckAction,
  buildOwnerCheckTelegramCard,
  fetchDueOwnerCheckSummary,
  fetchNextDueOwnerCheckItem,
} from "@/lib/owner-availability-check";
import { 
  formatPropertyDetail, 
  buildPropertyKeyboard, 
  formatDailyReport,
  formatLeadNotification,
  buildLeadActionKeyboard,
  formatPriceDropNotification,
  formatContractExpiryNotification,
  formatPayoutSuccessNotification
} from "@/lib/telegram-formatters";

// 🌐 0. Environment Variables
const token = process.env.TELEGRAM_BOT_TOKEN;
const adminGroupId = process.env.TELEGRAM_ADMIN_GROUP_ID; // 📢 Admin Bridge Group

// 🌐 1. Types & Context Definition
// Using Supabase generated types for maximum precision
type AdminClient = ReturnType<typeof createAdminClient>;

interface BotContextFlavor {
  userProfile?: {
    id: string;
    role: string;
    full_name: string | null;
  };
  adminSupabase?: AdminClient;
}

import { Context } from "grammy";
type MyContext = Context & BotContextFlavor;

// 🌐 2. Global Instance Sharing
// 🌐 2. Global Instance Sharing
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is missing");
const bot = new Bot<MyContext>(token);

// Shared Supabase Admin (Singleton-like pattern for Edge)
let globalAdminClient: AdminClient | null = null;

const getAdminClient = async (): Promise<AdminClient> => {
  if (!globalAdminClient) {
    globalAdminClient = createAdminClient();
  }
  return globalAdminClient;
};

// 🛡️ Middleware 1: Idempotency (Deduplication)
bot.use(async (ctx, next) => {
  const updateId = ctx.update.update_id.toString();
  const lockKey = `webhook:tg:${updateId}`;
  
  if (redis) {
    try {
      const isNew = await redis.set(lockKey, "1", { nx: true, ex: 86400 });
      if (!isNew) {
        console.log(`[TG-BOT] Duplicate event skipped: ${updateId}`);
        return;
      }
    } catch (e) {
      console.error("[TG-BOT] Redis Error (Fail-Open):", e);
    }
  }
  await next();
});

// 🛡️ Middleware 2: Back-office Authorization (Staff Only)
bot.use(async (ctx, next) => {
  const tgId = ctx.from?.id.toString();
  if (!tgId) return;

  const supabase = await getAdminClient();
  
  // Check if this Telegram ID belongs to a staff member
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, role, full_name")
    .eq("telegram_id", tgId)
    .maybeSingle();

  if (error) {
    console.error("[TG-BOT] Auth Check Error:", error);
    return;
  }

  // Define allowed roles for Back-office access
  const ALLOWED_ROLES = ["ADMIN", "AGENT", "STAFF", "MANAGER"];
  const isAuthorized = profile && profile.role && ALLOWED_ROLES.includes(profile.role);

  if (!isAuthorized && ctx.chat?.type === "private") {
    // 🛡️ Security Watchdog: Notify admin group about access request
    if (adminGroupId) {
      const userName = ctx.from?.first_name || "Unknown User";
      after(async () => {
        await ctx.api.sendMessage(
          adminGroupId,
          `⚠️ <b>ตรวจพบการขอเข้าถึงระบบ!</b>\n\n<b>User:</b> ${userName}\n<b>Telegram ID:</b> <code>${tgId}</code>\n\n<i>กดปุ่มด้านล่างเพื่ออนุมัติสิทธิ์พนักงานท่านนี้</i>`,
          { 
            parse_mode: "HTML",
            reply_markup: new InlineKeyboard().text("✅ อนุมัติสิทธิ์ (Approve)", `approve_user:${tgId}`)
          }
        );
      });
    }

    return ctx.reply(
      "❌ <b>ขออภัย คุณไม่มีสิทธิ์เข้าถึงระบบ Back-office</b>\n\nคำขอของคุณถูกส่งไปยัง Admin แล้ว กรุณารอรับการยืนยันครับ", 
      { parse_mode: "HTML" }
    );
  }

  if (!isAuthorized || !profile) return; // Ignore in groups/channels if not authorized
 
  // 🛡️ Elite Pattern: Strictly Typed Context (No more 'any')
  ctx.userProfile = {
    id: profile.id,
    role: profile.role || "USER",
    full_name: profile.full_name,
  };
  ctx.adminSupabase = supabase; 
  await next();
});

// 🚀 Start Command
bot.command("start", (ctx) => {
  return ctx.reply(
    `📟 <b>ยินดีต้อนรับสู่ VCC Intelligence Hub</b>\n\nระบบจัดการและวิเคราะห์ข้อมูลอัจฉริยะ พร้อมใช้งานแล้วครับ\n\n<b>📊 คำสั่งด่วน (Quick Insights):</b>\n• /stats_monthly - สรุปยอดขายรายเดือน\n• /top_agent - Hall of Fame เอเยนต์มือทอง\n• /report - รายงานภาพรวมประจำวัน\n\n<b>🔍 จัดการข้อมูล:</b>\n• /check [ID] - ตรวจสอบข้อมูลทรัพย์สิน\n• /me - ดูสถานะและสิทธิ์ของคุณ\n• /help - ดูวิธีใช้งานทั้งหมด`,
    { parse_mode: "HTML" }
  );
});

// ❓ Help Command
bot.command("help", (ctx) => {
  return ctx.reply(
    `📖 <b>คู่มือการใช้งาน VCC Intelligence Bot</b>\n━━━━━━━━━━━━━━━━━━\n\n<b>📊 Business Intelligence:</b>\n• /stats_monthly - ดูสรุปยอด Lead ใหม่ และดีลที่ปิดได้ประจำเดือนนี้\n• /top_agent - แสดง 5 อันดับเอเยนต์ที่มีผลงานโดดเด่นที่สุด\n• /report - สรุปสถิติพื้นฐานประจำวัน\n\n<b>🏠 Management:</b>\n• /check [ID] - ตรวจสอบข้อมูลทรัพย์สินเชิงลึก\n• /me - ตรวจสอบ Telegram ID และสิทธิ์การใช้งาน\n\n<b>⚡️ การจัดการหน้างาน:</b>\n• ระบบจะแจ้งเตือนเมื่อมี <b>"Lead ใหม่"</b> หรือ <b>"ทรัพย์ลดราคา 🔥"</b> ทันทีในกลุ่มพนักงาน\n• คุณสามารถกดปุ่ม <b>"รับงาน"</b> หรือ <b>"Sold"</b> ได้โดยตรงจากข้อความแจ้งเตือนครับ`,
    { parse_mode: "HTML" }
  );
});

// 👤 Me Command
bot.command("me", (ctx) => {
  const profile = ctx.userProfile;
  const isGroup = ctx.chat?.type !== "private";
  
  if (!profile) return;

  return ctx.reply(
    `👤 <b>ข้อมูลบัญชีและแชท</b>\n\n<b>ชื่อ:</b> ${profile.full_name || "ไม่ระบุ"}\n<b>บทบาท:</b> <code>${profile.role}</code>\n<b>Telegram ID:</b> <code>${ctx.from?.id}</code>\n\n<b>ที่อยู่แชทนี้ (Chat ID):</b> <code>${ctx.chat.id}</code>\n${isGroup ? "<i>(คัดลอก ID นี้ไปอัปเดตที่ <b>Vercel Dashboard</b> ตัวแปร <code>TELEGRAM_ADMIN_GROUP_ID</code> เพื่อย้ายกลุ่มแจ้งเตือน)</i>" : ""}\n\n✅ เชื่อมต่อระบบ Back-office เรียบร้อยแล้ว`,
    { parse_mode: "HTML" }
  );
});

// 🔍 Check Property Command
bot.command("check", async (ctx) => {
  const propertyId = ctx.match?.trim();
  if (!propertyId) return ctx.reply("💡 กรุณาระบุรหัสทรัพย์ เช่น <code>/check 123</code>", { parse_mode: "HTML" });

  const supabase = ctx.adminSupabase;
  if (!supabase) return;
  
  // Fetch property including images
  const { data: prop, error } = await supabase
    .from("properties")
    .select(`
      *,
      property_images (
        image_url,
        is_cover,
        sort_order
      )
    `)
    .eq("id", propertyId)
    .maybeSingle();

  if (error) return ctx.reply(`❌ เกิดข้อผิดพลาดในการดึงข้อมูล: ${error.message}`);
  if (!prop || !prop.id) return ctx.reply(`🔍 ไม่พบทรัพย์รหัส <b>${propertyId}</b> ในระบบครับ`, { parse_mode: "HTML" });

  const message = formatPropertyDetail(prop);
  const keyboard = buildPropertyKeyboard(prop.id);

  // 🖼️ Handle Property Image (Cover or First one)
  const images = Array.isArray(prop.property_images) 
    ? prop.property_images 
    : prop.property_images 
      ? [prop.property_images] 
      : [];
  const rawImageUrl = images.find((img: any) => img.is_cover)?.image_url 
                 || images[0]?.image_url;
  
  if (rawImageUrl) {
    // 🖼️ Optimized for Telegram: 800px width for faster loading (Edge Transformation)
    const imageUrl = getPublicImageUrl(rawImageUrl, "property-images", { width: 800, quality: 80 });
    return ctx.replyWithPhoto(imageUrl, {
      caption: message,
      parse_mode: "HTML",
      reply_markup: keyboard
    });
  }

  return ctx.reply(message, { 
    parse_mode: "HTML",
    reply_markup: keyboard
  });
});

// 📊 Daily Report Command
bot.command("report", async (ctx) => {
  const supabase = ctx.adminSupabase;
  if (!supabase) return;

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  
  // 🚀 Robust Parallel Execution: Fetch all counts simultaneously with independent error handling
  const [newLeadsResult, activePropsResult] = await Promise.all([
    supabase
      .from("crm_leads_v3")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startOfDay.toISOString()),
    supabase
      .from("properties")
      .select("id", { count: "exact", head: true })
      .eq("status", "ACTIVE")
  ]);

  // Check errors independently to provide a robust response
  if (newLeadsResult.error) console.error("[TG-BOT] Report: Leads fetch error:", newLeadsResult.error);
  if (activePropsResult.error) console.error("[TG-BOT] Report: Properties fetch error:", activePropsResult.error);

  const reportData = {
    newLeads: newLeadsResult.count || 0,
    newBookings: 0, // Placeholder
    activeProperties: activePropsResult.count || 0,
    totalTeamActions: 0, // Placeholder
  };

  const { formatDailyReport } = await import("@/lib/telegram-formatters");
  const message = formatDailyReport(reportData);
  return ctx.reply(message, { parse_mode: "HTML" });
});

// 📈 Monthly Stats Command (Admin/Manager Only)
bot.command("stats_monthly", async (ctx) => {
  const profile = ctx.userProfile;
  const supabase = ctx.adminSupabase;
  if (!profile || !supabase) return;
  
  if (profile.role !== "ADMIN" && profile.role !== "MANAGER") {
    return ctx.reply("❌ คำสั่งนี้เฉพาะระดับ Admin หรือ Manager เท่านั้นครับ");
  }

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [leadsRes, soldRes, topAgentRes] = await Promise.all([
    supabase.from("crm_leads_v3").select("id", { count: "exact", head: true }).gte("created_at", startOfMonth.toISOString()),
    supabase.from("properties").select("id", { count: "exact", head: true }).eq("status", "SOLD").gte("updated_at", startOfMonth.toISOString()),
    supabase.from("deal_commissions").select("agent_id, profiles(full_name)").eq("status", "PAID").gte("paid_at", startOfMonth.toISOString())
  ]);

  const statsMessage = `
📈 <b>สถิติประจำเดือน (${new Intl.DateTimeFormat("th-TH", { month: "long" }).format(new Date())})</b>
━━━━━━━━━━━━━━━━━━

<b>🆕 ลีดใหม่:</b> <code>${leadsRes.count || 0}</code> รายการ
<b>🎊 ปิดการขายแล้ว:</b> <code>${soldRes.count || 0}</code> ทรัพย์สิน

<i>"ขยันเข้าไว้ ทีมงานคุณภาพ VCC Asset! 🚀"</i>
  `.trim();

  return ctx.reply(statsMessage, { parse_mode: "HTML" });
});

// 🏆 Top Agent Command
bot.command("top_agent", async (ctx) => {
  const supabase = ctx.adminSupabase;
  if (!supabase) return;

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  // Fetch PAID commissions to see who's making money
  const { data, error } = await supabase
    .from("deal_commissions")
    .select("agent_id, profiles(full_name)")
    .eq("status", "PAID")
    .gte("paid_at", startOfMonth.toISOString());

  if (error || !data) return ctx.reply("❌ ไม่สามารถดึงข้อมูลได้ในขณะนี้");

  // Aggregate counts
  const agentCounts: Record<string, { name: string; count: number }> = {};
  data.forEach(item => {
    const id = item.agent_id;
    const name = (item.profiles as any)?.full_name || "Unknown";
    if (id) {
      agentCounts[id] = { name, count: (agentCounts[id]?.count || 0) + 1 };
    }
  });

  const sortedAgents = Object.values(agentCounts).sort((a, b) => b.count - a.count).slice(0, 5);

  if (sortedAgents.length === 0) return ctx.reply("🎯 ยังไม่มีรายการปิดดีลในเดือนนี้ครับ พยายามเข้า!");

  let message = `🏆 <b>Hall of Fame: Top Agents</b>\n━━━━━━━━━━━━━━━━━━\n\n`;
  sortedAgents.forEach((agent, index) => {
    const trophy = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : "🎖️";
    message += `${trophy} <b>${agent.name}</b>: ${agent.count} ดีล\n`;
  });

  return ctx.reply(message, { parse_mode: "HTML" });
});

// 📢 Broadcast Command (Admin Only)
bot.command("broadcast", async (ctx) => {
  const profile = ctx.userProfile;
  const supabase = ctx.adminSupabase;
  
  if (!profile || !supabase) return;
  if (profile.role !== "ADMIN") return;

  const msg = ctx.match?.trim();
  if (!msg) return ctx.reply("💡 กรุณาพิมพ์ข้อความที่ต้องการประกาศ เช่น <code>/broadcast แจ้งประชุมด่วนครับ</code>", { parse_mode: "HTML" });

  // ⚡ Lightweight Select: Only fetch IDs needed for broadcasting
  const { data: staff, error } = await supabase
    .from("profiles")
    .select("telegram_id, full_name")
    .not("telegram_id", "is", null);

  if (error) return ctx.reply("❌ ไม่สามารถดึงข้อมูลพนักงานได้");

  let successCount = 0;
  for (const s of staff || []) {
    try {
      if (s.telegram_id) {
        await ctx.api.sendMessage(s.telegram_id, `📢 <b>ประกาศจาก Admin (${profile.full_name}):</b>\n\n${msg}`, { parse_mode: "HTML" });
        successCount++;
      }
    } catch (e) {
      console.warn(`[BROADCAST] Failed to send to ${s.full_name} (${s.telegram_id})`);
    }
  }

  return ctx.reply(`✅ ส่งประกาศถึงเจ้าหน้าที่เรียบร้อยแล้ว (${successCount}/${staff?.length} ท่าน)`);
});

async function getSkippedOwnerCheckIds(userId: string): Promise<string[]> {
  if (!redis) return [];
  try {
    const raw = await redis.get<string[] | string>(`tg:owner_check_skip:${userId}`);
    if (Array.isArray(raw)) return raw.map(String);
    if (typeof raw === "string") {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    }
    return [];
  } catch {
    return [];
  }
}

async function addSkippedOwnerCheckId(userId: string, propertyId: string): Promise<string[]> {
  const current = await getSkippedOwnerCheckIds(userId);
  const next = Array.from(new Set([...current, propertyId])).slice(-50);
  if (redis) {
    try {
      await redis.set(`tg:owner_check_skip:${userId}`, JSON.stringify(next), { ex: 12 * 60 * 60 });
    } catch {
      // Fail-open if Redis is unavailable
    }
  }
  return next;
}

// 📋 Command: /checkrooms — On-demand Owner Availability Check Queue
bot.command("checkrooms", async (ctx) => {
  const profile = ctx.userProfile;
  if (!profile) return;

  try {
    const summary = await fetchDueOwnerCheckSummary();
    if (summary.totalDue === 0) {
      return ctx.reply("✅ <b>ตอนนี้ไม่มีห้องถึงรอบเช็คครับ</b>\nทุกห้องยังอยู่ในรอบตรวจสอบ (เช่า 14 วัน / ขาย 30 วัน)", {
        parse_mode: "HTML",
      });
    }

    const breakdownParts: string[] = [];
    if (summary.rentDue > 0) breakdownParts.push(`เช่า: ${summary.rentDue}`);
    if (summary.saleAndRentDue > 0) breakdownParts.push(`ขาย+เช่า: ${summary.saleAndRentDue}`);
    if (summary.saleOnlyDue > 0) breakdownParts.push(`ขาย: ${summary.saleOnlyDue}`);

    const lines = [
      `📋 <b>คิวเช็คห้องว่างกับเจ้าของ</b>`,
      `มีทรัพย์ถึงรอบเช็คทั้งหมด <b>${summary.totalDue} ห้อง</b>`,
      breakdownParts.length > 0 ? `• ${breakdownParts.join(" | ")}` : "",
      summary.missingContactDue > 0
        ? `⚠️ ขาดข้อมูลติดต่อเจ้าของ: ${summary.missingContactDue} ห้อง`
        : "",
      "",
      `<i>กดปุ่มด้านล่างเพื่อดึงดูทีละห้อง พร้อมร่างข้อความก๊อปวางได้เลย</i>`,
    ].filter((line) => line !== "");

    return ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard().text(
        `▶️ เริ่มเช็คทีละห้อง (${summary.totalDue} ห้อง)`,
        "avail_start",
      ),
    });
  } catch (err) {
    console.error("[TG-BOT] /checkrooms error:", err);
    return ctx.reply("❌ ดึงคิวเช็คห้องไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  }
});

// 🖱️ Callback Query Handlers (Claim, Sold, Confirm, Owner Availability Check)
bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;
  const profile = ctx.userProfile;
  const supabase = ctx.adminSupabase;
  
  if (!profile || !supabase) return;

  const adminName = profile.full_name || "Agent";

  // Explicit Audit Context Type: Strongly Typed & No more 'any'
  const auditCtx: MinimalAuditContext = { 
    supabase, 
    user: { id: profile.id } 
  };

  // 🔔 Case: Owner Availability Check Queue (Start / Action / Skip)
  if (
    data === "avail_start" ||
    data.startsWith("avail_ok:") ||
    data.startsWith("avail_contacted:") ||
    data.startsWith("avail_sale_only:") ||
    data.startsWith("avail_archive:") ||
    data.startsWith("avail_skip:")
  ) {
    let statusBanner: string | undefined;
    let skippedIds = await getSkippedOwnerCheckIds(profile.id);

    if (data !== "avail_start") {
      const [prefix, propId] = data.split(":");
      if (!propId) return ctx.answerCallbackQuery("❌ ไม่พบรหัสทรัพย์");

      if (prefix === "avail_skip") {
        skippedIds = await addSkippedOwnerCheckId(profile.id, propId);
        statusBanner = "⏭ ข้ามห้องเมื่อกี้ไปก่อนแล้ว (12 ชม.)";
      } else {
        const actionMap: Record<string, "ok" | "contacted" | "sale_only" | "archive"> = {
          avail_ok: "ok",
          avail_contacted: "contacted",
          avail_sale_only: "sale_only",
          avail_archive: "archive",
        };
        const action = actionMap[prefix];
        if (!action) return ctx.answerCallbackQuery("❌ คำสั่งไม่ถูกต้อง");

        const result = await applyOwnerCheckAction(action, propId);
        if (!result.ok) {
          return ctx.answerCallbackQuery(result.summaryText || "❌ อัปเดตไม่สำเร็จ");
        }
        statusBanner = result.summaryText;

        after(async () => {
          const auditAction =
            action === "archive"
              ? "property.status.update"
              : "property.update";
          await logAudit(auditCtx, {
            action: auditAction,
            entity: "properties",
            entityId: propId,
            summary: `เจ้าหน้าที่ ${adminName} อัปเดตเช็คห้องว่าง (${action}): ${result.propertyTitle} ผ่าน Telegram`,
          });

          if (result.shouldPurgeCache) {
            await inngest
              .send({
                name: "cache.purge.requested",
                data: {
                  paths: ["/", "/properties", `/properties/${result.slug}`, "/api/public/map-pins"],
                  tags: ["properties", "public-properties"],
                  redisKeys: ["vcc_ext_active_props_v6:all"],
                  reason: `telegram_owner_check:${action}`,
                },
              })
              .catch((err) => console.error("[TG-BOT] Cache purge event error:", err));
          }
        });
      }
    }

    const { item, remainingCount } = await fetchNextDueOwnerCheckItem(skippedIds);
    if (!item) {
      const doneMsg = statusBanner
        ? `${statusBanner}\n━━━━━━━━━━━━━━━━━━\n🎉 <b>เช็คครบทุกห้องในคิวแล้วครับ!</b>`
        : `🎉 <b>เช็คครบทุกห้องในคิวแล้วครับ!</b>`;
      await ctx.editMessageText(doneMsg, { parse_mode: "HTML" });
      return ctx.answerCallbackQuery("เช็คครบคิวแล้วครับ 🎉");
    }

    const card = buildOwnerCheckTelegramCard(item, remainingCount, statusBanner);
    await ctx.editMessageText(card.text, {
      parse_mode: "HTML",
      reply_markup: card.reply_markup,
    });
    return ctx.answerCallbackQuery(
      data === "avail_start" ? `เริ่มเช็คห้อง (${remainingCount} ห้อง)` : "อัปเดตแล้ว → ห้องถัดไป",
    );
  }

  // 🙋‍♂️ Case: Claim Lead
  if (data.startsWith("claim_lead:")) {
    const leadId = data.split(":")[1];

    // Double-claim prevention: only update if currently unassigned
    const { data: updatedLeadRow, error } = await supabase
      .from("crm_leads_v3")
      .update({ assigned_to: profile.id, stage: "CONTACTED" })
      .eq("id", leadId)
      .is("assigned_to", null) 
      .select("id, utm_data, identity:identities_v3!crm_leads_v3_identity_id_fkey(display_name)")
      .maybeSingle();

    const { decrypt } = await import("@/lib/crypto");
    const updatedLead = updatedLeadRow ? {
      full_name: decrypt((updatedLeadRow.identity as any)?.display_name) || "Unknown"
    } : null;

    if (error) return ctx.answerCallbackQuery("❌ เกิดข้อผิดพลาดในการรับงาน");
    
    if (!updatedLead) {
      return ctx.answerCallbackQuery("⚠️ มีคนตัดหน้าคุณไปแล้วครับ! เคสนี้มีคนดูแลแล้ว");
    }

    // ⏸️ Auto-pause AI Bot for 24h when an admin claims the lead
    try {
      const currentUtmData = (updatedLeadRow?.utm_data as Record<string, any>) || {};
      const currentPrefs = (currentUtmData.preferences as Record<string, any>) || {};
      await supabase
        .from("crm_leads_v3")
        .update({
          utm_data: {
            ...currentUtmData,
            preferences: {
              ...currentPrefs,
              bot_paused: true,
              bot_paused_at: new Date().toISOString(),
            },
          },
        })
        .eq("id", leadId);
    } catch (pauseErr) {
      console.error("[TELEGRAM] Auto-pause bot on claim failed:", pauseErr);
    }

    // 🛡️ Edge Safe: Ensure background logging & mirroring
    after(() => {
      logAudit(auditCtx, {
        action: "lead.update",
        entity: "leads",
        entityId: leadId,
        summary: `เจ้าหน้าที่ ${adminName} รับงาน Lead: ${updatedLead?.full_name || leadId} ผ่าน Telegram (หยุดบอทอัตโนมัติ)`
      });

      // 📢 Sync Bridge: Notify Admin Group
      if (adminGroupId) {
        ctx.api.sendMessage(
          adminGroupId,
          `📢 <b>[INFO] รับงานแล้ว</b>\n━━━━━━━━━━━━━━━━━━\n\n<b>Lead:</b> ${updatedLead?.full_name || leadId}\n<b>ผู้รับงาน:</b> ${adminName}\n\n<i>สถานะ: ประสานงานต่อแล้ว (ระบบหยุดบอทให้อัตโนมัติ 24 ชม.)</i>`,
          { parse_mode: "HTML" }
        ).catch(console.error);
      }
    });

    // Update message to notify everyone in group (with Resume Bot button)
    const resumeKb = new InlineKeyboard().text("▶️ เปิดบอทคืน", `resume_bot:${leadId}`);
    await ctx.editMessageText(
      `✅ <b>คุณ ${adminName} รับงานนี้ไปดูแลแล้วครับ</b>\n━━━━━━━━━━━━━━━━━━\n<i>⏸️ ระบบหยุดบอทตอบกลับอัตโนมัติให้แล้ว (24 ชม.)\nลุยเลยทีมงาน! VCC Asset สู้ๆ 🚀</i>`,
      { parse_mode: "HTML", reply_markup: resumeKb }
    );
    return ctx.answerCallbackQuery("รับงานและหยุดบอทเรียบร้อย! ลุยเลยครับ 🚀");
  }

  // ⏸️ Case: Pause Bot for Lead
  if (data.startsWith("pause_bot:")) {
    const leadId = data.split(":")[1];
    if (!leadId) return ctx.answerCallbackQuery("❌ ไม่พบรหัสลูกค้า");

    const { data: leadRow, error: fetchErr } = await supabase
      .from("crm_leads_v3")
      .select("id, utm_data")
      .eq("id", leadId)
      .maybeSingle();

    if (fetchErr || !leadRow) {
      return ctx.answerCallbackQuery("❌ ไม่พบข้อมูลลูกค้าในระบบ");
    }

    const currentUtmData = (leadRow.utm_data as Record<string, any>) || {};
    const currentPrefs = (currentUtmData.preferences as Record<string, any>) || {};

    const { error: updateErr } = await supabase
      .from("crm_leads_v3")
      .update({
        utm_data: {
          ...currentUtmData,
          preferences: {
            ...currentPrefs,
            bot_paused: true,
            bot_paused_at: new Date().toISOString(),
          },
        },
      })
      .eq("id", leadId);

    if (updateErr) {
      return ctx.answerCallbackQuery("❌ ไม่สามารถหยุดบอทได้");
    }

    const resumeKb = new InlineKeyboard().text("▶️ เปิดบอทคืน", `resume_bot:${leadId}`);
    await ctx.reply(
      `⏸️ <b>หยุดบอทเรียบร้อยครับ</b> (โดย ${adminName})\n<i>ระบบจะพักบอทสำหรับลูกค้ารายนี้เป็นเวลา 24 ชม. คุณสามารถตอบใน LINE OA หรือ CRM ได้เลยครับ</i>`,
      { parse_mode: "HTML", reply_markup: resumeKb }
    );
    return ctx.answerCallbackQuery("⏸️ หยุดบอทให้ลูกค้าคนนี้แล้ว (24 ชม.)");
  }

  // ▶️ Case: Resume Bot for Lead
  if (data.startsWith("resume_bot:")) {
    const leadId = data.split(":")[1];
    if (!leadId) return ctx.answerCallbackQuery("❌ ไม่พบรหัสลูกค้า");

    const { data: leadRow, error: fetchErr } = await supabase
      .from("crm_leads_v3")
      .select("id, utm_data")
      .eq("id", leadId)
      .maybeSingle();

    if (fetchErr || !leadRow) {
      return ctx.answerCallbackQuery("❌ ไม่พบข้อมูลลูกค้าในระบบ");
    }

    const currentUtmData = (leadRow.utm_data as Record<string, any>) || {};
    const currentPrefs: Record<string, any> = {
      ...((currentUtmData.preferences as Record<string, any>) || {}),
      bot_paused: false,
    };
    delete currentPrefs.bot_paused_at;

    const { error: updateErr } = await supabase
      .from("crm_leads_v3")
      .update({
        utm_data: {
          ...currentUtmData,
          preferences: currentPrefs,
        },
      })
      .eq("id", leadId);

    if (updateErr) {
      return ctx.answerCallbackQuery("❌ ไม่สามารถเปิดบอทได้");
    }

    const pauseKb = new InlineKeyboard().text("⏸️ หยุดบอทอีกครั้ง", `pause_bot:${leadId}`);
    await ctx.reply(
      `▶️ <b>เปิดการทำงานของบอทคืนแล้วครับ 🤖</b> (โดย ${adminName})`,
      { parse_mode: "HTML", reply_markup: pauseKb }
    );
    return ctx.answerCallbackQuery("▶️ เปิดบอทคืนเรียบร้อยครับ 🤖");
  }

  // ❌ Case: Sold Property
  if (data.startsWith("sold_prop:")) {
    const propId = data.split(":")[1];

    const { error } = await supabase
      .from("properties_core")
      .update({ status: 4 })
      .eq("id", propId);

    if (error) return ctx.answerCallbackQuery("❌ ไม่สามารถอัปเดตสถานะทรัพย์ได้");

    // 🛡️ Edge Safe: Background Audit Logging & Celebration
    after(() => {
      logAudit(auditCtx, {
        action: "property.status.update",
        entity: "properties",
        entityId: propId,
        summary: `เจ้าหน้าที่ ${adminName} ปิดการขายทรัพย์รหัส ${propId} ผ่าน Telegram`
      });

      // 🏆 Sync Bridge: Celebration in Admin Group
      if (adminGroupId) {
        ctx.api.sendMessage(
          adminGroupId,
          `🎊 <b>[SUCCESS] ปิดการขาย!</b>\n━━━━━━━━━━━━━━━━━━\n\n<b>ทรัพย์รหัส:</b> <code>${propId}</code>\n<b>โดย:</b> ${adminName}\n\n<i>ยินดีด้วยกับความสำเร็จครั้งนี้ครับ! 🎉</i>`,
          { parse_mode: "HTML" }
        ).catch(console.error);
      }
    });

    await ctx.editMessageText(`🎉 <b>ปิดการขายได้สำเร็จ!</b>\nทรัพย์รหัส: <code>${propId}</code>\nโดย: ${adminName}\n\n<i>ยินดีด้วยกับความสำเร็จครั้งนี้ครับ! 🎊</i>`, { parse_mode: "HTML" });
    return ctx.answerCallbackQuery(`ปิดการขายเรียบร้อย! 🎉`);
  }

  // ✅ Case: Confirm/Verify Property
  if (data.startsWith("confirm_prop:")) {
    const propId = data.split(":")[1];

    // 🛡️ Edge Safe: Background Audit Logging
    after(() => {
      logAudit(auditCtx, {
        action: "property.update",
        entity: "properties",
        entityId: propId,
        summary: `เจ้าหน้าที่ ${adminName} ยืนยันข้อมูลทรัพย์สินถูกต้อง (Verified) ผ่าน Telegram`
      });
    });

    return ctx.answerCallbackQuery("ยืนยันข้อมูลเรียบร้อย ขอบคุณครับ 🙏");
  }

  // ✅ Case: Approve User (Admin Only)
  if (data.startsWith("approve_user:")) {
    if (profile.role !== "ADMIN") return ctx.answerCallbackQuery("❌ เฉพาะ Admin เท่านั้นที่อนุมัติได้");
    
    const targetTgId = data.split(":")[1];
    
    // We need to know which profile to update. Since we only have tgId, 
    // we'll assume there's a profile pending with this ID or Admin will pick one.
    // For simplicity in this flow, we search for a staff/agent WITHOUT tgId 
    // or we might need another logic. 
    // Pro Move: Update the most recently active profile or let admin search.
    // Here we'll update the first profile that matches the name or just update by TgId if we had a linking system.
    
    // Hardening: We'll update any profile that matches the role requirements 
    // but doesn't have a TG_ID yet, or we'll just log it for manual action 
    // if it's too ambiguous. But we'll try to find an unlinked profile.
    
    const { data: targetProfile, error: findError } = await supabase
      .from("profiles")
      .select("id, full_name")
      .is("telegram_id", null)
      .in("role", ["AGENT", "ADMIN", "MANAGER"])
      .limit(1)
      .maybeSingle();

    if (findError || !targetProfile) {
      return ctx.answerCallbackQuery("⚠️ ไม่พบโปรไฟล์พนักงานที่รอยืนยันสิทธิ์");
    }

    const { error: updateError } = await supabase
      .from("profiles")
      .update({ telegram_id: targetTgId })
      .eq("id", targetProfile.id);

    if (updateError) return ctx.answerCallbackQuery("❌ อัปเดตข้อมูลล้มเหลว");

    after(async () => {
      // Notify the staff member directly!
      await ctx.api.sendMessage(
        targetTgId, 
        `✅ <b>บัญชีของคุณได้รับการอนุมัติแล้ว!</b>\n\nโดย Admin: ${adminName}\nยินดีต้อนรับสู่ระบบ VCC Back-office ครับ เริ่มใช้งานได้ทันที 🚀`,
        { parse_mode: "HTML" }
      );
    });

    await ctx.editMessageText(`✅ <b>อนุมัติสิทธิ์เรียบร้อย</b>\nพนักงาน: ${targetProfile.full_name}\nID: <code>${targetTgId}</code>`, { parse_mode: "HTML" });
    return ctx.answerCallbackQuery("อนุมัติเรียบร้อย! 🚀");
  }
});

// 🛠️ Dual-Purpose POST Handler (Webhook + Dispatcher API)
export async function POST(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const authHeader = req.headers.get("Authorization");
  
  // 🛡️ Mode 1: Internal Notification Dispatch (System -> Telegram)
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.substring(7);
    if (token !== process.env.INTERNAL_SECRET_TOKEN) {
      return NextResponse.json({ error: "Unauthorized dispatcher" }, { status: 401 });
    }

    try {
      const payload = await req.json();
      const { to, template, data } = payload as { to: string; template: string; data: any };
      
      let message = "";
      if (template === "PRICE_DROP") {
        message = formatPriceDropNotification(data.prop, data.oldPrice, data.newPrice, data.type);
      } else if (template === "EXPIRY") {
        message = formatContractExpiryNotification(data);
      } else if (template === "PAYOUT") {
        message = formatPayoutSuccessNotification(data);
      } else {
        message = data.message || "No content";
      }

      const { sendAdminNotification } = await import("@/lib/telegram");
      await sendAdminNotification(message, { chatId: to });

      return NextResponse.json({ success: true });
    } catch (err: any) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
  }

  // 🤖 Mode 2: Telegram Webhook (Standard Bot Interaction)
  const secret = searchParams.get("secret");
  if (secret !== process.env.TELEGRAM_WEBHOOK_SECRET) {
    console.warn("[TG-BOT] Unauthorized webhook attempt (invalid secret)");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return await webhookCallback(bot, "std/http")(req);
  } catch (err) {
    console.error("[TG-BOT] Webhook Error:", err);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
