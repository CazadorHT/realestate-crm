import { eventType, Inngest, staticSchema } from "inngest";

/**
 * 🎫 S-Tier Event Definitions (v4 Compatible)
 */
export const leadCreatedEvent = eventType("lead.created", {
  schema: staticSchema<{
    leadId: string;
    tenantId?: string;
  }>(),
});

export const authLoginEvent = eventType("auth.login", {
  schema: staticSchema<{
    userId: string;
    email: string;
    role: string;
    metadata?: {
      userAgent?: string;
      location?: string;
      [key: string]: any;
    };
  }>(),
});

export const financeCommissionPaidEvent = eventType("finance.commission_paid", {
  schema: staticSchema<{
    commissionId: string;
    agentName: string;
    amount: number;
    taxAmount: number;
    netAmount: number;
    dealId: string;
    reference: string;
    paidAt: string;
    idempotencyKey?: string;
    lineUserId?: string | null;
    telegramId?: string | null;
  }>(),
});

export const propertyProactiveTriggerEvent = eventType("property.proactive_trigger", {
  schema: staticSchema<{
    propertyId: string;
    visitorId: string;
    userId?: string | null;
    tenantId?: string;
  }>(),
});

export const propertyCreatedEvent = eventType("property.created", {
  schema: staticSchema<{
    propertyId: string;
    userId: string;
    tenantId?: string;
  }>(),
});

export const userDeleteRequestedEvent = eventType("user.delete.requested", {
  schema: staticSchema<{
    userId: string;
    adminId: string;
    reason?: string;
  }>(),
});

export const storageCleanupRequestedEvent = eventType("storage.cleanup.requested", {
  schema: staticSchema<{
    bucket: string;
    paths: string[];
  }>(),
});

export const blogGenerateRequestedEvent = eventType("blog.generate.requested", {
  schema: staticSchema<{
    taskId: string;
    keyword: string;
    targetAudience: string;
    tone: string;
    length: string;
    imageStyle: string;
    authorId: string;
    tenantId: string | null;
  }>(),
});

export const tempMediaScheduleDeleteEvent = eventType("storage.temp_media.schedule_delete", {
  schema: staticSchema<{
    bucket: string;
    paths: string[];
    delayMinutes?: number;
    reason?: string;
  }>(),
});

export const cachePurgeRequestedEvent = eventType("cache.purge.requested", {
  schema: staticSchema<{
    paths: string[];
    tags?: string[];
    redisKeys?: string[];
    reason?: string;
  }>(),
});

export const bulkStationSeoRequestedEvent = eventType("seo.stations.bulk_generate", {
  schema: staticSchema<{
    stationCodes: string[];
    requestedBy: string;
  }>(),
});

export const viewingScheduledEvent = eventType("viewing.scheduled", {
  schema: staticSchema<{
    leadId?: string;
    propertyId?: string;
    propertyTitle: string;
    scheduledAt: string;
    agentName?: string;
    customerName?: string;
  }>(),
});

export const propertyPriceDroppedEvent = eventType("property.price_dropped", {
  schema: staticSchema<{
    propertyId: string;
    title: string;
    priceType: "SALE" | "RENT";
    oldPrice: number;
    newPrice: number;
    popularArea?: string | null;
    tenantId?: string | null;
  }>(),
});

export const metaPostRequestedEvent = eventType("social.meta.post_requested", {
  schema: staticSchema<{
    propertyId: string;
    platform: "FACEBOOK" | "INSTAGRAM";
    finalContent: string;
    images: string[];
    targetAccountId?: string;
    actorUserId: string;
    tempCoverPath?: string | null;
  }>(),
});

export const tiktokPostRequestedEvent = eventType("social.tiktok.post_requested", {
  schema: staticSchema<{
    propertyId: string;
    caption?: string;
    lang: "th" | "en" | "cn" | "ru";
    customCoverUrl?: string;
    targetListingType?: "ALL" | "SALE" | "RENT";
    actorUserId: string;
    tempCoverPath?: string | null;
  }>(),
});

export const backupR2RequestedEvent = eventType("backup.r2.requested", {
  schema: staticSchema<{
    requestedBy?: string;
    reason?: string;
  }>(),
});

export const feedsXmlSyncRequestedEvent = eventType("feeds.xml.sync_requested", {
  schema: staticSchema<{
    requestedBy?: string;
    reason?: string;
  }>(),
});

// 🔥 Create Inngest Client
export const inngest = new Inngest({ 
  id: "real-estate-crm",
  schemas: {
    "lead.created": leadCreatedEvent,
    "auth.login": authLoginEvent,
    "finance.commission_paid": financeCommissionPaidEvent,
    "property.proactive_trigger": propertyProactiveTriggerEvent,
    "property.created": propertyCreatedEvent,
    "user.delete.requested": userDeleteRequestedEvent,
    "storage.cleanup.requested": storageCleanupRequestedEvent,
    "blog.generate.requested": blogGenerateRequestedEvent,
    "storage.temp_media.schedule_delete": tempMediaScheduleDeleteEvent,
    "cache.purge.requested": cachePurgeRequestedEvent,
    "seo.stations.bulk_generate": bulkStationSeoRequestedEvent,
    "viewing.scheduled": viewingScheduledEvent,
    "property.price_dropped": propertyPriceDroppedEvent,
    "social.meta.post_requested": metaPostRequestedEvent,
    "social.tiktok.post_requested": tiktokPostRequestedEvent,
    "backup.r2.requested": backupR2RequestedEvent,
    "feeds.xml.sync_requested": feedsXmlSyncRequestedEvent,
  }
});
