import { gzipSync } from "zlib";
import { inngest } from "../client";
import { createAdminClient } from "@/lib/supabase/admin";
import { isR2WorkerConfigured, uploadToR2 } from "@/lib/r2-worker";
import { sendAdminNotification } from "@/lib/telegram";
import { logger } from "@/lib/logger";

const BACKUP_TABLES = [
  "properties_core",
  "properties_details",
  "property_media_v3",
  "identities_v3",
  "crm_leads_v3",
  "crm_deals_v3",
] as const;

type BackupTableName = (typeof BACKUP_TABLES)[number];

const PAGE_SIZE = 1000;
const MAX_ROWS_PER_TABLE = 20000;

async function fetchAllTableRows(
  supabase: ReturnType<typeof createAdminClient>,
  table: BackupTableName
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let offset = 0; offset < MAX_ROWS_PER_TABLE; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Backup query failed on ${table} (offset ${offset}): ${error.message}`);
    }
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return rows;
}

/**
 * Weekly Automated Database Backup to Cloudflare R2 (Private Prefix)
 * - Runs every Sunday at 03:30 ICT (Saturday 20:30 UTC) + manual trigger via `backup.r2.requested`
 * - Paginates past Supabase's 1,000-row limit
 * - Keeps PII encrypted as stored in DB (never decrypts identities_v3)
 * - Compresses with gzip (~80-85% smaller) and uploads to `private-backups/vcc-backup-YYYY-MM-DD.json.gz`
 * - `private-backups/` is NOT exposed by `supabase-media-proxy` Worker (returns 404 publicly)
 * - Returns only lightweight metadata across Inngest steps (never hits Inngest's 4MB step payload limit)
 */
export const weeklyR2DatabaseBackupCron = inngest.createFunction(
  {
    id: "weekly-r2-database-backup-cron",
    name: "Weekly R2 Database Backup (Private Gzip)",
    retries: 2,
    triggers: [
      { cron: "30 20 * * 6" },
      { event: "backup.r2.requested" },
    ],
  },
  async ({ step }) => {
    const summary = await step.run("dump-compress-upload-r2", async () => {
      if (!isR2WorkerConfigured()) {
        return {
          status: "skipped" as const,
          reason: "R2_WORKER_SECRET not configured",
          key: null,
          bytes: 0,
          counts: {} as Record<string, number>,
        };
      }

      const supabase = createAdminClient();
      const tables: Record<string, unknown[]> = {};
      const counts: Record<string, number> = {};

      for (const table of BACKUP_TABLES) {
        const rows = await fetchAllTableRows(supabase, table);
        tables[table] = rows;
        counts[table] = rows.length;
      }

      const generatedAt = new Date().toISOString();
      const dateStamp = generatedAt.slice(0, 10);
      const r2Key = `private-backups/vcc-backup-${dateStamp}.json.gz`;

      const snapshot = {
        version: 1,
        generatedAt,
        counts,
        tables,
      };

      const rawJson = JSON.stringify(snapshot);
      const gzipped = gzipSync(Buffer.from(rawJson, "utf-8"), { level: 9 });

      const uploadRes = await uploadToR2(
        r2Key,
        gzipped,
        "application/gzip",
        "private, no-store",
        45000
      );

      if (!uploadRes.ok) {
        throw new Error(`Failed to upload R2 backup snapshot to ${r2Key}: ${uploadRes.error || "unknown"}`);
      }

      return {
        status: "completed" as const,
        reason: null,
        key: r2Key,
        bytes: gzipped.byteLength,
        rawBytes: Buffer.byteLength(rawJson, "utf-8"),
        counts,
      };
    });

    if (summary.status === "completed") {
      await step.run("notify-telegram-backup-summary", async () => {
        const sizeKb = (summary.bytes / 1024).toFixed(1);
        const totalRows = Object.values(summary.counts).reduce((a, b) => a + b, 0);
        const breakdown = Object.entries(summary.counts)
          .map(([t, c]) => `• ${t}: ${c.toLocaleString()}`)
          .join("\n");

        await sendAdminNotification(
          `💾 <b>Weekly R2 Backup สำเร็จ</b>\n📦 ไฟล์: <code>${summary.key}</code>\n📏 ขนาด (gzip): <b>${sizeKb} KB</b> (${totalRows.toLocaleString()} แถว)\n${breakdown}`
        ).catch((err) => logger.warn("[R2 Backup] Telegram notify skipped:", err));
      });
    }

    return summary;
  }
);
