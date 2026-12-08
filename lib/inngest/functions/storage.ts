import { inngest } from "../client";
import { createAdminClient } from "../../supabase/admin";
import { logger } from "../../logger";

/**
 * 🛡️ Security Hardening: Background Storage Cleanup (Phase 1)
 * This function handles bulk deletion of files from Supabase Storage buckets
 * without requiring the main application actions to have service role access.
 */
export const handleStorageCleanup = inngest.createFunction(
  { 
    id: "handle-storage-cleanup", 
    name: "Background Storage Cleanup",
    triggers: [{ event: "storage.cleanup.requested" }] 
  },
  async ({ event, step }) => {
    const { bucket, paths } = event.data;
    
    if (!paths || paths.length === 0) return { status: "skipped", message: "No paths provided" };

    const supabase = createAdminClient();

    // Expand .webp paths to also remove paired -thumb.webp files across both R2 and Supabase
    const expandedPaths = paths.flatMap((p: string) =>
      p.endsWith(".webp") && !p.endsWith("-thumb.webp")
        ? [p, p.replace(/\.webp$/i, "-thumb.webp")]
        : [p]
    );

    const result = await step.run("delete-storage-files", async () => {
      const { deletePropertyImagesFromR2 } = await import("../../r2-worker");
      const [r2Deleted, supabaseRes] = await Promise.all([
        deletePropertyImagesFromR2(expandedPaths, bucket),
        supabase.storage.from(bucket).remove(expandedPaths),
      ]);

      if (supabaseRes.error) {
        logger.warn(`Supabase storage cleanup warning in bucket ${bucket}`, {
          error: supabaseRes.error.message,
          count: expandedPaths.length,
        });
      }
      return { supabaseDeleted: supabaseRes.data?.length ?? 0, r2Deleted };
    });

    logger.info(`Successfully cleaned up ${expandedPaths.length} files from bucket: ${bucket}`, result);

    return { status: "completed", ...result, bucket };
  }
);
