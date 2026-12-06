import { inngest } from "../client";
import { fetchDueOwnerCheckSummary } from "@/lib/owner-availability-check";
import { sendAdminNotification } from "@/lib/telegram";

/**
 * Daily Owner Availability Check Digest (10:00 AM ICT = 03:00 UTC)
 * Sends a single clean summary card to Telegram with a button to pull
 * due properties one-by-one (with copyable FB/LINE drafts & status buttons).
 */
export const dailyOwnerAvailabilityCheckDigest = inngest.createFunction(
  {
    id: "daily-owner-availability-check-digest",
    name: "Daily Owner Availability Check Digest",
    triggers: [{ cron: "0 3 * * *" }],
  },
  async ({ step }) => {
    const summary = await step.run("fetch-due-owner-check-summary", async () => {
      return await fetchDueOwnerCheckSummary();
    });

    if (summary.totalDue === 0) {
      return { ok: true, notified: false, totalDue: 0 };
    }

    await step.run("send-telegram-owner-check-digest", async () => {
      const targetChatId =
        process.env.TELEGRAM_OWNER_CHECK_CHAT_ID?.trim() ||
        process.env.TELEGRAM_ADMIN_GROUP_ID?.trim();

      const breakdownParts: string[] = [];
      if (summary.rentDue > 0) breakdownParts.push(`เช่า: ${summary.rentDue}`);
      if (summary.saleAndRentDue > 0) breakdownParts.push(`ขาย+เช่า: ${summary.saleAndRentDue}`);
      if (summary.saleOnlyDue > 0) breakdownParts.push(`ขาย: ${summary.saleOnlyDue}`);

      const lines = [
        `📋 <b>คิวเช็คห้องว่างกับเจ้าของประจำวัน</b>`,
        `มีทรัพย์ถึงรอบเช็คทั้งหมด <b>${summary.totalDue} ห้อง</b>`,
        breakdownParts.length > 0 ? `• ${breakdownParts.join(" | ")}` : "",
        summary.missingContactDue > 0
          ? `⚠️ ขาดข้อมูลติดต่อเจ้าของ: ${summary.missingContactDue} ห้อง`
          : "",
        "",
        `<i>กดปุ่มด้านล่างเพื่อดึงดูทีละห้อง พร้อมร่างข้อความให้ก๊อปไปวางได้เลย (หรือพิมพ์ /checkrooms ได้ทุกเวลา)</i>`,
      ].filter((line) => line !== "");

      await sendAdminNotification(lines.join("\n"), {
        chatId: targetChatId,
        parseMode: "HTML",
        replyMarkup: {
          inline_keyboard: [
            [
              {
                text: `▶️ เริ่มเช็คทีละห้อง (${summary.totalDue} ห้อง)`,
                callback_data: "avail_start",
              },
            ],
          ],
        },
      });
    });

    return { ok: true, notified: true, ...summary };
  },
);
