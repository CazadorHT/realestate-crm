import { revalidatePath } from "next/cache";
import { inngest } from "../client";
import { createAdminClient } from "../../supabase/admin";
import { postToMetaPage } from "../../meta";
import { sendAdminNotification } from "../../telegram";
import { logger } from "../../logger";
import { refreshTikTokTokenIfNeeded, publishTikTokPhotoPost } from "../../tiktok";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import {
  renderPropertySocialTemplate,
  populateAgentProfiles,
  type SocialProperty,
} from "@/features/properties/actions/social";

async function executeQueuedMetaPost(
  eventData: {
    propertyId: string;
    platform: "FACEBOOK" | "INSTAGRAM";
    finalContent: string;
    images: string[];
    targetAccountId?: string;
    actorUserId?: string;
    tempCoverPath?: string | null;
  },
  step: any
) {
  const {
    propertyId,
    platform,
    finalContent,
    images,
    targetAccountId,
    actorUserId,
    tempCoverPath,
  } = eventData;

  const postResult = await step.run("publish-to-meta-page", async () => {
    const result = await postToMetaPage(
      finalContent,
      images,
      platform,
      targetAccountId ? { accountId: targetAccountId } : undefined
    );

    if (!result.success) {
      const errMsg = result.error || `Meta ${platform} post failed`;
      await sendAdminNotification(
        `❌ <b>${platform} Post ล้มเหลว</b>\n🆔 Property: <code>${propertyId}</code>\n⚠️ ${errMsg}`
      ).catch(() => {});
      throw new Error(errMsg);
    }

    const supabase = createAdminClient();
    const nowIso = new Date().toISOString();

    await supabase
      .from("properties_core")
      .update(
        platform === "FACEBOOK"
          ? { posted_to_facebook_at: nowIso }
          : { posted_to_instagram_at: nowIso }
      )
      .eq("id", propertyId);

    const postId = result.data?.id || null;
    const postUrl =
      platform === "FACEBOOK" && postId
        ? `https://www.facebook.com/${postId}`
        : null;

    try {
      await supabase.from("system_audit_logs_v3").insert({
        action: "property.social_post",
        entity_table: "properties",
        entity_id: propertyId,
        actor_id: actorUserId || null,
        new_data: {
          platform,
          post_id: postId,
          post_url: postUrl,
          target_account_id: targetAccountId || null,
          source: "inngest_social_queue",
        },
      });
    } catch {
      // Best-effort audit log
    }

    try {
      revalidatePath("/protected/properties");
    } catch {
      // Ignore outside request context
    }

    return { postId, postUrl };
  });

  if (tempCoverPath) {
    await step.sleep("wait-meta-fetch-cover", "15m");
    await step.run("cleanup-meta-temp-cover", async () => {
      const supabase = createAdminClient();
      await supabase.storage.from("property-images").remove([tempCoverPath]);
    });
  }

  return {
    status: "completed",
    platform,
    propertyId,
    postId: postResult.postId,
  };
}

/**
 * 1a. Fast Background Facebook Post Worker (No 5m delay — posts continuously without blocking UI)
 */
export const queuedFacebookPostWorker = inngest.createFunction(
  {
    id: "queued-facebook-social-post",
    name: "Queued Facebook Post (Fast Background)",
    concurrency: {
      limit: 2,
      key: 'has(event.data.targetAccountId) ? event.data.targetAccountId : "default"',
    },
    retries: 2,
    triggers: [{ event: "social.meta.post_requested", if: 'event.data.platform == "FACEBOOK"' }],
  },
  async ({ event, step }) =>
    executeQueuedMetaPost(event.data as Parameters<typeof executeQueuedMetaPost>[0], step)
);

/**
 * 1b. Paced Instagram Post Worker (Throttled 1 post / 5 minutes per IG account to avoid IG spam bans)
 */
export const queuedInstagramPostWorker = inngest.createFunction(
  {
    id: "queued-instagram-social-post",
    name: "Queued Instagram Post (1 per 5m)",
    throttle: {
      limit: 1,
      period: "5m",
      key: 'has(event.data.targetAccountId) ? event.data.targetAccountId : "default"',
    },
    concurrency: {
      limit: 1,
      key: 'has(event.data.targetAccountId) ? event.data.targetAccountId : "default"',
    },
    retries: 2,
    triggers: [{ event: "social.meta.post_requested", if: 'event.data.platform == "INSTAGRAM"' }],
  },
  async ({ event, step }) =>
    executeQueuedMetaPost(event.data as Parameters<typeof executeQueuedMetaPost>[0], step)
);

/**
 * 2. Fast Background TikTok Draft Worker (No 5m throttle — drafts can be queued freely)
 * Offloads heavy Sharp WebP->JPEG conversion + Storage upload + TikTok Inbox API from the UI.
 */
export const queuedTikTokPostWorker = inngest.createFunction(
  {
    id: "queued-tiktok-draft-post",
    name: "Queued TikTok Draft Post (Fast Background)",
    concurrency: { limit: 3 },
    retries: 2,
    triggers: [{ event: "social.tiktok.post_requested" }],
  },
  async ({ event, step }) => {
    const {
      propertyId,
      caption,
      lang,
      customCoverUrl,
      targetListingType,
      actorUserId,
      tempCoverPath,
    } = event.data;

    const uploadedTempPaths = await step.run("convert-and-send-tiktok-draft", async () => {
      const accessToken = await refreshTikTokTokenIfNeeded(actorUserId);
      if (!accessToken) {
        const msg = "ไม่พบการเชื่อมต่อ TikTok หรือ Token หมดอายุ";
        await sendAdminNotification(
          `❌ <b>TikTok Draft ล้มเหลว</b>\n🆔 Property: <code>${propertyId}</code>\n⚠️ ${msg}`
        ).catch(() => {});
        throw new Error(msg);
      }

      const supabase = createAdminClient();
      const { data: propData, error: propError } = await supabase
        .from("properties")
        .select(
          `*, property_images(image_url, storage_path, is_cover, sort_order), property_agents(agent_id, profiles:identities_v3(full_name:display_name, phone, line_id)), property_features(features(name, name_en, name_cn, name_ru, icon_key))`
        )
        .eq("id", propertyId)
        .single();

      if (propError || !propData) {
        throw new Error("ไม่พบข้อมูลทรัพย์");
      }

      const property = propData as any;
      if (property.project_id) {
        const { data: projData } = await supabase
          .from("projects")
          .select("name, name_en, name_cn, name_ru")
          .eq("id", property.project_id)
          .maybeSingle();
        if (projData) property.project = projData;
      }

      await populateAgentProfiles(supabase, property);

      let finalCaption = caption
        ? await renderPropertySocialTemplate(
            caption,
            property as SocialProperty,
            lang,
            targetListingType
          )
        : ((property.title || "Real Estate Property") as string);

      if (finalCaption.length > 4000) {
        finalCaption = finalCaption.substring(0, 3997) + "...";
      }

      const sortedImages = [...(property.property_images || [])].sort((a: any, b: any) => {
        if (a.is_cover && !b.is_cover) return -1;
        if (!a.is_cover && b.is_cover) return 1;
        return (a.sort_order ?? 999) - (b.sort_order ?? 999);
      });

      let rawImages = sortedImages
        .map((img: any) => getPublicImageUrl(img.storage_path || img.image_url))
        .filter((u: string) => Boolean(u) && !u.includes("social-covers/")) as string[];

      if (customCoverUrl && /^https?:\/\//i.test(customCoverUrl)) {
        rawImages = [customCoverUrl, ...rawImages.filter((u) => u !== customCoverUrl)];
      }

      rawImages = rawImages.slice(0, 10);
      const sharp = (await import("sharp")).default;
      const tempPaths: string[] = tempCoverPath ? [tempCoverPath] : [];

      const converted = await Promise.all(
        rawImages.map(async (srcUrl, idx) => {
          try {
            if (!/\.webp(\?|$)/i.test(srcUrl)) return srcUrl;
            const fetchRes = await fetch(srcUrl);
            if (!fetchRes.ok) return null;
            const webpBuf = await fetchRes.arrayBuffer();
            const jpegBuf = await sharp(Buffer.from(webpBuf))
              .resize(1080, 1350, {
                fit: "contain",
                background: { r: 255, g: 255, b: 255, alpha: 1 },
              })
              .flatten({ background: { r: 255, g: 255, b: 255 } })
              .jpeg({ quality: 85 })
              .toBuffer();

            const tempPath = `tiktok-cache/${propertyId}/img_${Date.now()}_${idx + 1}.jpg`;
            const { error: uploadError } = await supabase.storage
              .from("property-images")
              .upload(tempPath, jpegBuf, {
                contentType: "image/jpeg",
                cacheControl: "31536000",
                upsert: true,
              });

            if (uploadError) {
              logger.error("[Inngest TikTok] Image upload error", uploadError);
              return null;
            }
            tempPaths.push(tempPath);
            return `https://cdn.vccasset.com/storage/v1/object/public/property-images/${tempPath}`;
          } catch (err) {
            logger.error("[Inngest TikTok] Image convert error", err);
            return null;
          }
        })
      );

      const imagesToPost = converted.filter(Boolean) as string[];
      if (imagesToPost.length === 0) {
        throw new Error("ไม่พบรูปภาพที่รองรับสำหรับ TikTok");
      }

      const tiktokTitle = String(property.title || "Real Estate Property").substring(0, 80);
      const publishResult = await publishTikTokPhotoPost(accessToken, {
        title: tiktokTitle,
        description: finalCaption,
        images: imagesToPost,
        postMode: "MEDIA_UPLOAD",
      });

      if (!publishResult.success || !publishResult.publish_id) {
        const msg = publishResult.error || "ไม่สามารถส่งแบบร่างไปยัง TikTok ได้";
        await sendAdminNotification(
          `❌ <b>TikTok Draft ล้มเหลว</b>\n🏠 ${tiktokTitle}\n⚠️ ${msg}`
        ).catch(() => {});
        throw new Error(msg);
      }

      await supabase
        .from("properties_core")
        .update({ posted_to_tiktok_at: new Date().toISOString() })
        .eq("id", propertyId);

      try {
        await supabase.from("system_audit_logs_v3").insert({
          action: "property.social_post",
          entity_table: "properties",
          entity_id: propertyId,
          actor_id: actorUserId || null,
          new_data: {
            platform: "TIKTOK",
            publish_id: publishResult.publish_id,
            post_mode: "MEDIA_UPLOAD",
            source: "inngest_social_queue",
          },
        });
      } catch {
        // Best-effort audit log
      }

      try {
        revalidatePath("/protected/properties");
      } catch {
        // Ignore outside request context
      }

      return tempPaths;
    });

    if (uploadedTempPaths.length > 0) {
      await step.sleep("wait-tiktok-fetch-media", "15m");
      await step.run("cleanup-tiktok-temp-media", async () => {
        const supabase = createAdminClient();
        await supabase.storage.from("property-images").remove(uploadedTempPaths);
      });
    }

    return {
      status: "completed",
      propertyId,
      cleanedFiles: uploadedTempPaths.length,
    };
  }
);
