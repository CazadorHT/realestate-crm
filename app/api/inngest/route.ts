import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { processPropertyCreated, scanPropertyImage } from "@/lib/inngest/functions";
import { syncCommissionPayment } from "@/lib/inngest/finance-functions";
import { dailyContractExpiryCheck } from "@/lib/inngest/contract-functions";
import { onLeadCreated, onUserLogin } from "@/lib/inngest/intelligence-functions";
import { onBlogGenerateRequested } from "@/lib/inngest/functions/blog-functions";
import { weeklyPartitionMaintenance } from "@/lib/inngest/partition-functions";
import {
  leadSlaWatchdog,
  smartPropertyMatchAlert,
  staleListingWatchdog,
  weeklyBlogRefreshCron,
} from "@/lib/inngest/functions/crm-watchdogs";
import {
  delayedTempMediaCleanup,
  debouncedCachePurge,
  syncPortalXmlFeeds,
  bulkStationSeoGenerator,
  leadFollowupWatchdog,
  viewingReminderWorkflow,
  dailyStorageHygieneCron,
  priceDropMatchAlert,
  weeklyExecutiveDigestCron,
} from "@/lib/inngest/functions/automation-suite";
import {
  queuedFacebookPostWorker,
  queuedInstagramPostWorker,
  queuedTikTokPostWorker,
} from "@/lib/inngest/functions/social-queue";
import { weeklyExtensionLearningDistillCron } from "@/lib/inngest/functions/extension-learning-cron";
import { dailyOwnerAvailabilityCheckDigest } from "@/lib/inngest/functions/owner-availability-check";
import { weeklyR2DatabaseBackupCron } from "@/lib/inngest/functions/r2-backup";

// ✅ Export the Inngest API route handler
export const maxDuration = 300; // 5 minutes max duration for Vercel functions

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    processPropertyCreated,
    scanPropertyImage,
    syncCommissionPayment,
    dailyContractExpiryCheck,
    onLeadCreated,
    onUserLogin,
    onBlogGenerateRequested,
    weeklyPartitionMaintenance,
    leadSlaWatchdog,
    smartPropertyMatchAlert,
    staleListingWatchdog,
    weeklyBlogRefreshCron,
    delayedTempMediaCleanup,
    debouncedCachePurge,
    syncPortalXmlFeeds,
    bulkStationSeoGenerator,
    leadFollowupWatchdog,
    viewingReminderWorkflow,
    dailyStorageHygieneCron,
    priceDropMatchAlert,
    weeklyExecutiveDigestCron,
    queuedFacebookPostWorker,
    queuedInstagramPostWorker,
    queuedTikTokPostWorker,
    weeklyExtensionLearningDistillCron,
    dailyOwnerAvailabilityCheckDigest,
    weeklyR2DatabaseBackupCron,
  ],
});

