"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

/**
 * On-demand cache invalidation for 1-year ISR + unstable_cache blog routes across all 4 locales.
 */
function revalidateBlogCaches(slug?: string | null) {
  revalidateTag("blog", "seconds");
  revalidatePath("/protected/blogs");
  revalidatePath("/blog");
  revalidatePath("/en/blog");
  revalidatePath("/zh/blog");
  revalidatePath("/ru/blog");
  revalidatePath("/sitemap.xml");
  revalidatePath("/blog/rss.xml");
  revalidatePath("/blog/feed.xml");

  if (slug) {
    revalidatePath(`/blog/${slug}`);
    revalidatePath(`/en/blog/${slug}`);
    revalidatePath(`/zh/blog/${slug}`);
    revalidatePath(`/ru/blog/${slug}`);
  }
}
import { BlogPostInput, InventoryBlogIdea, BlogOutlineSection, BlogEmbedProperty, BlogContentGap, BlogVideoScript, BlogLeadAttributionStats } from "./types";
import { getCurrentProfile } from "@/lib/supabase/getCurrentProfile";
import { getServerTranslations } from "@/lib/i18n";
import { mapDbError } from "@/lib/db-error";
import { blogPostSchema, blogCategorySchema } from "./schema";
import { z } from "zod";

import { generateBlogPost, refineBlogContent } from "./services/ai-service";
import { uploadBlogImage } from "./services/storage-service";
import { generateBlogSlug, ensureUniqueSlug, generateBlogJsonLd } from "./blog-utils";
import { Database } from "@/lib/database.types.generated";
import { v4 as uuidv4 } from "uuid";
import { createBackgroundTaskAction } from "@/lib/background-tasks/actions";
import { inngest } from "@/lib/inngest/client";
import { requireAuthContext } from "@/lib/authz";
import {
  getPublicAvatarUrl,
  getPublicImageUrl,
  rewriteSupabaseStorageUrls,
} from "@/features/properties/image-utils";

/**
 * Standardized Action Response Interface
 */
export type ActionResponse<T = unknown> = {
  success: boolean;
  message: string;
  data?: T;
  errors?: Record<string, string[]>;
};

/**
 * Creates a new blog post.
 */
export async function createBlogPostAction(
  input: BlogPostInput,
): Promise<ActionResponse> {
  try {
    const validated = blogPostSchema.parse(input);
    const supabase = await createClient();
    const user = await getCurrentProfile();
    const { t } = await getServerTranslations();

    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    // Resolve tenant ID for the blog post
    let resolvedTenantId = user.tenantId && user.tenantId !== "ALL" ? user.tenantId : null;
    if (!resolvedTenantId && user.role !== "ADMIN") {
      const { data: member } = await supabase
        .from("tenant_members_v3")
        .select("tenant_id")
        .eq("identity_id", user.id)
        .limit(1)
        .maybeSingle();
      if (member?.tenant_id) {
        resolvedTenantId = member.tenant_id;
      }
    }

    // 🏗️ RELATIONAL: Assign actual author_id
    const author_id = user.id;

    // 🖋️ INTELLIGENCE: Handle Slugs (Auto-gen if empty, then ensure uniqueness)
    const effectiveTitle = validated.title || validated.title_en || validated.title_cn || validated.title_ru || "";
    let finalSlug = validated.slug;
    if (!finalSlug || finalSlug.trim() === "") {
      finalSlug = generateBlogSlug(effectiveTitle);
    }
    finalSlug = await ensureUniqueSlug(supabase, finalSlug);

    // ⚡ AUTOMATION: Handle Structured Data (Auto-gen if empty)
    let structuredData = null;
    if (validated.structured_data) {
      if (typeof validated.structured_data === "string") {
        try {
          structuredData = JSON.parse(validated.structured_data);
        } catch (e: unknown) {
          console.warn("Invalid manual structured data, will fallback to auto-gen", e);
        }
      } else {
        structuredData = validated.structured_data;
      }
    }
    
    if (!structuredData) {
      structuredData = generateBlogJsonLd({
        title: effectiveTitle,
        excerpt: validated.excerpt,
        cover_image: validated.cover_image,
        published_at: validated.published_at,
        author_name: user.full_name || "Admin",
        faqs: validated.faqs
      });
    }

    const tagsArray = validated.tags
      ? validated.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10) // Limit to 10 tags
      : [];

    // 🛡️ HARDENING: AI Draft Enforcement
    const isPublishedFinal = !!validated.is_published;

    const { error, data } = await supabase.from("cms_content_v3").insert({
      content_type: "BLOG",
      title: { th: validated.title, en: validated.title_en || null, cn: validated.title_cn || null, ru: validated.title_ru || null },
      slug: finalSlug,
      content: { th: validated.content || "", en: validated.content_en || null, cn: validated.content_cn || null, ru: validated.content_ru || null },
      cover_image: validated.cover_image || null,
      status: isPublishedFinal ? "PUBLISHED" : "DRAFT",
      published_at: validated.published_at || (isPublishedFinal ? new Date().toISOString() : null),
      author_id, // 🏗️ RELATIONAL
      tenant_id: resolvedTenantId,
      seo_score: validated.seo_score || null,
      meta_data: {
        excerpt: validated.excerpt || "",
        excerpt_en: validated.excerpt_en || null,
        excerpt_cn: validated.excerpt_cn || null,
        excerpt_ru: validated.excerpt_ru || null,
        category: validated.category,
        tags: tagsArray,
        faqs: (validated.faqs || []).filter((f) => f.question?.trim() && f.answer?.trim()),
        structured_data: structuredData, // ⚡ AUTOMATED
        requires_ai_review: validated.requires_ai_review,
        seo_feedback: validated.seo_feedback || null,
        social_snippets: validated.social_snippets || null,
        view_count: 0
      }
    }).select("id, slug").single();

    if (error) throw error;

    // Full Revalidation Strategy (Instant On-Demand Purge for 1-Year ISR + unstable_cache)
    revalidateBlogCaches(finalSlug);
    
    return {
      success: true,
      message: t("blog.action_success_create") || "สร้างบทความสำเร็จ",
      data
    };
  } catch (error: unknown) {
    console.error("Create blog error:", error);
    
    if (error instanceof z.ZodError) {
      return {
        success: false,
        message: error.issues[0].message,
        errors: error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Updates an existing blog post.
 */
export async function updateBlogPostAction(
  id: string,
  input: BlogPostInput,
): Promise<ActionResponse> {
  try {
    const validated = blogPostSchema.parse(input);
    const supabase = await createClient();
    const user = await getCurrentProfile();
    const { t } = await getServerTranslations();

    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { data: existingPost, error: findError } = await supabase
      .from("cms_content_v3")
      .select("author_id, tenant_id")
      .eq("content_type", "BLOG")
      .eq("id", id)
      .single();

    if (findError || !existingPost) {
      return { success: false, message: "ไม่พบข้อมูลบทความที่ต้องการ" };
    }

    const isMultiTenant = user.tenantId && user.tenantId !== "ALL";
    if (isMultiTenant && existingPost.tenant_id && existingPost.tenant_id !== user.tenantId && user.role !== "ADMIN") {
      return { success: false, message: "คุณไม่มีสิทธิ์แก้ไขบทความของสาขาอื่น" };
    }

    const canBypassOwnership = user.role === "ADMIN" || user.role === "MANAGER";
    const isAuthor = existingPost.author_id === user.id;

    if (!isAuthor && !canBypassOwnership) {
      return { success: false, message: "คุณไม่มีสิทธิ์แก้ไขบทความของผู้อื่น" };
    }

    // 🖋️ INTELLIGENCE: Handle Slugs (Uniqueness check only if changed)
    const effectiveTitle = validated.title || validated.title_en || validated.title_cn || validated.title_ru || "";
    let finalSlug = validated.slug;
    if (!finalSlug || finalSlug.trim() === "") {
      finalSlug = generateBlogSlug(effectiveTitle);
    }
    finalSlug = await ensureUniqueSlug(supabase, finalSlug, id);

    // ⚡ AUTOMATION: Structured Data (Update auto-gen if needed)
    let structuredData = null;
    if (validated.structured_data) {
      if (typeof validated.structured_data === "string") {
        try {
          structuredData = JSON.parse(validated.structured_data);
        } catch (e) {}
      } else {
        structuredData = validated.structured_data;
      }
    }

    if (!structuredData) {
      structuredData = generateBlogJsonLd({
        title: effectiveTitle,
        excerpt: validated.excerpt,
        cover_image: validated.cover_image,
        published_at: validated.published_at,
        author_name: user.full_name || "Admin",
        faqs: validated.faqs
      });
    }

    const tagsArray = validated.tags
      ? validated.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10)
      : [];

    // 🛡️ HARDENING: AI Draft Enforcement
    const isPublishedFinal = !!validated.is_published;

    const { error } = await supabase
      .from("cms_content_v3")
      .update({
        title: { th: validated.title, en: validated.title_en || null, cn: validated.title_cn || null, ru: validated.title_ru || null },
        slug: finalSlug,
        content: { th: validated.content || "", en: validated.content_en || null, cn: validated.content_cn || null, ru: validated.content_ru || null },
        cover_image: validated.cover_image || null,
        status: isPublishedFinal ? "PUBLISHED" : "DRAFT",
        published_at: validated.published_at || (isPublishedFinal ? new Date().toISOString() : validated.published_at),
        seo_score: validated.seo_score || null,
        updated_at: new Date().toISOString(),
        meta_data: {
          excerpt: validated.excerpt || "",
          excerpt_en: validated.excerpt_en || null,
          excerpt_cn: validated.excerpt_cn || null,
          excerpt_ru: validated.excerpt_ru || null,
          category: validated.category,
          tags: tagsArray,
          faqs: (validated.faqs || []).filter((f) => f.question?.trim() && f.answer?.trim()),
          structured_data: structuredData,
          requires_ai_review: validated.requires_ai_review,
          seo_feedback: validated.seo_feedback || null,
          social_snippets: validated.social_snippets || null
        }
      })
      .eq("content_type", "BLOG")
      .eq("id", id);

    if (error) throw error;

    // Comprehensive Path & Tag Revalidation (All 4 locales + unstable_cache)
    revalidateBlogCaches(finalSlug);
    
    return {
      success: true,
      message: t("blog.action_success_update") || "อัปเดตบทความสำเร็จ",
    };
  } catch (error: unknown) {
    console.error("Update blog error:", error);
    
    if (error instanceof z.ZodError) {
      return {
        success: false,
        message: error.issues[0].message,
        errors: error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Deletes a blog post (Soft Delete / Move to Trash).
 */
export async function deleteBlogPostAction(id: string): Promise<ActionResponse> {
  try {
    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "MANAGER", "AGENT"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { data: existingPost, error: findError } = await supabase
      .from("cms_content_v3")
      .select("author_id, tenant_id")
      .eq("content_type", "BLOG")
      .eq("id", id)
      .single();

    if (findError || !existingPost) {
      return { success: false, message: "ไม่พบข้อมูลบทความที่ต้องการ" };
    }

    const isMultiTenant = user.tenantId && user.tenantId !== "ALL";
    if (isMultiTenant && existingPost.tenant_id && existingPost.tenant_id !== user.tenantId && user.role !== "ADMIN") {
      return { success: false, message: "คุณไม่มีสิทธิ์ลบบทความของสาขาอื่น" };
    }

    const canBypassOwnership = user.role === "ADMIN" || user.role === "MANAGER";
    const isAuthor = existingPost.author_id === user.id;

    if (!isAuthor && !canBypassOwnership) {
      return { success: false, message: "คุณไม่มีสิทธิ์ลบบทความของผู้อื่น" };
    }

    const { error } = await supabase
      .from("cms_content_v3")
      .update({ 
        status: "TRASH",
        updated_at: new Date().toISOString()
      })
      .eq("content_type", "BLOG")
      .eq("id", id);

    if (error) throw error;

    revalidatePath("/protected/blogs");
    revalidatePath("/blog");
    
    return {
      success: true,
      message: "ย้ายบทความลงถังขยะเรียบร้อยแล้ว",
    };
  } catch (error: unknown) {
    console.error("Delete blog error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

import { BlogPost } from "./types";  // ✅

/**
 * Fetches deleted blog posts (Trash).
 */
export async function getDeletedBlogPostsAction(): Promise<ActionResponse<BlogPost[]>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("cms_content_v3")
      .select("id, slug, title, content, cover_image, status, published_at, author_id, created_at, updated_at, meta_data")
      .eq("content_type", "BLOG")
      .eq("status", "TRASH")
      .order("updated_at", { ascending: false });

    if (error) throw error;

    // 🏗️ Map to legacy BlogPost shape for UI compatibility
    const authorIds = Array.from(new Set((data || []).map((r: any) => r.author_id).filter(Boolean))) as string[];
    let profilesMap: Record<string, { full_name: string | null; avatar_url: string | null }> = {};
    if (authorIds.length > 0) {
      const sortedIds = [...authorIds].sort();
      profilesMap = await unstable_cache(
        async () => {
          const { createAdminClient } = await import("@/lib/supabase/admin");
          const adminClient = await createAdminClient();
          const { data: profs } = await adminClient
            .from("profiles")
            .select("id, full_name, avatar_url")
            .in("id", sortedIds);

          const map: Record<string, { full_name: string | null; avatar_url: string | null }> = {};
          (profs || []).forEach((p: any) => {
            map[p.id] = {
              full_name: p.full_name,
              avatar_url: getPublicAvatarUrl(p.avatar_url),
            };
          });
          return map;
        },
        [`deleted-blog-authors-v2-${sortedIds.join("-")}`],
        { revalidate: 31536000, tags: ["profiles", "blog"] }
      )();
    }

    const mappedData = (data || []).map((row: any) => {
      const titleObj = (row.title || {}) as Record<string, any>;
      const contentObj = (row.content || {}) as Record<string, any>;
      const metaObj = (row.meta_data || {}) as Record<string, any>;

      return {
        id: row.id,
        slug: row.slug,
        title: titleObj.th || "",
        title_en: titleObj.en || null,
        title_cn: titleObj.cn || null,
        title_ru: titleObj.ru || null,
        content: rewriteSupabaseStorageUrls(contentObj.th || ""),
        content_en: contentObj.en ? rewriteSupabaseStorageUrls(contentObj.en) : null,
        content_cn: contentObj.cn ? rewriteSupabaseStorageUrls(contentObj.cn) : null,
        content_ru: contentObj.ru ? rewriteSupabaseStorageUrls(contentObj.ru) : null,
        excerpt: metaObj.excerpt || "",
        excerpt_en: metaObj.excerpt_en || null,
        excerpt_cn: metaObj.excerpt_cn || null,
        excerpt_ru: metaObj.excerpt_ru || null,
        category: metaObj.category || null,
        cover_image: row.cover_image ? getPublicImageUrl(row.cover_image, "blog-images") : null,
        is_published: row.status === "PUBLISHED",
        published_at: row.published_at || null,
        tags: metaObj.tags || [],
        author_id: row.author_id,
        view_count: metaObj.view_count ?? metaObj.views ?? 0,
        created_at: row.created_at || null,
        updated_at: row.updated_at || null,
        deleted_at: row.status === "TRASH" ? row.updated_at : null,
        requires_ai_review: !!metaObj.requires_ai_review,
        seo_score: row.seo_score || null,
        seo_feedback: metaObj.seo_feedback || null,
        social_snippets: metaObj.social_snippets || null,
        structured_data: metaObj.structured_data || null,
        profiles: row.author_id ? (profilesMap[row.author_id] || null) : null
      } as BlogPost;
    });

    return {
      success: true,
      message: "ดึงข้อมูลถังขยะสำเร็จ",
      data: mappedData
    };
  } catch (error: unknown) {
    return {
      success: false,
      message: mapDbError(error)
    };
  }
}

/**
 * Restores a blog post from the trash.
 */
export async function restoreBlogPostAction(id: string): Promise<ActionResponse> {
  try {
    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { error } = await supabase
      .from("cms_content_v3")
      .update({ 
        status: "DRAFT",
        updated_at: new Date().toISOString()
      })
      .eq("content_type", "BLOG")
      .eq("id", id);

    if (error) throw error;

    revalidatePath("/protected/blogs");
    
    return {
      success: true,
      message: "กู้คืนบทความเรียบร้อยแล้ว",
    };
  } catch (error: unknown) {
    console.error("Restore blog error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Permanently deletes a blog post from the database.
 */
export async function permanentDeleteBlogPostAction(id: string): Promise<ActionResponse> {
  try {
    const supabase = await createClient();
    const user = await getCurrentProfile();
    
    // 🛡️ SECURITY: Only ADMIN or MANAGER can permanently delete
    if (!user || !["ADMIN", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized: คุณไม่มีสิทธิ์ลบข้อมูลถาวร" };
    }

    // 🛡️ Step 1: Delete associated data first (to avoid foreign key errors)
    await supabase.from("blog_post_views_log").delete().eq("post_id", id);
    
    // 🛡️ Step 2: Delete the actual blog post
    const { error, count } = await supabase
      .from("cms_content_v3")
      .delete({ count: 'exact' }) // 👈 ขอเช็คจำนวนแถวที่ลบได้
      .eq("content_type", "BLOG")
      .eq("id", id);

    if (error) throw error;
    
    // 🚩 If no rows deleted, it might be due to RLS policies
    if (count === 0) {
      return { 
        success: false, 
        message: "ไม่สามารถลบได้: คุณอาจไม่มีสิทธิ์ในระดับฐานข้อมูล (RLS) หรือบทความนี้ถูกลบไปแล้ว" 
      };
    }

    // Comprehensive Path Revalidation
    revalidateBlogCaches();
    revalidatePath("/protected/blogs/trash"); // 👈 มั่นใจว่าหน้าถังขยะจะอัปเดต
    
    return {
      success: true,
      message: "ลบบทความถาวรเรียบร้อยแล้ว",
    };
  } catch (error: unknown) {
    console.error("Permanent delete blog error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Bulk permanently deletes multiple blog posts.
 */
export async function bulkPermanentDeleteBlogAction(ids: string[]): Promise<ActionResponse> {
  try {
    if (!ids || ids.length === 0) {
      return { success: false, message: "กรุณาเลือกบทความที่ต้องการลบ" };
    }

    const supabase = await createClient();
    const user = await getCurrentProfile();

    // 🛡️ SECURITY: Only ADMIN or MANAGER
    if (!user || !["ADMIN", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized: คุณไม่มีสิทธิ์ลบข้อมูลถาวร" };
    }

    // 🛡️ Step 1: Delete associated data for all IDs
    await supabase.from("blog_post_views_log").delete().in("post_id", ids);
    
    // 🛡️ Step 2: Delete the actual blog posts
    const { error, count } = await supabase
      .from("cms_content_v3")
      .delete({ count: 'exact' })
      .eq("content_type", "BLOG")
      .in("id", ids);

    if (error) throw error;

    revalidateBlogCaches();
    revalidatePath("/protected/blogs/trash");
    
    return {
      success: true,
      message: `ลบถาวรจำนวน ${count || ids.length} บทความเรียบร้อยแล้ว`,
    };
  } catch (error: unknown) {
    console.error("Bulk permanent delete error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Bulk restores multiple blog posts from trash.
 */
export async function bulkRestoreBlogAction(ids: string[]): Promise<ActionResponse> {
  try {
    if (!ids || ids.length === 0) {
      return { success: false, message: "กรุณาเลือกบทความที่ต้องการกู้คืน" };
    }

    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { error, count } = await supabase
      .from("cms_content_v3")
      .update({ 
        status: "DRAFT",
        updated_at: new Date().toISOString()
      })
      .eq("content_type", "BLOG")
      .in("id", ids);

    if (error) throw error;

    revalidatePath("/protected/blogs");
    revalidatePath("/blog");
    revalidatePath("/sitemap.xml");
    
    return {
      success: true,
      message: `กู้คืนจำนวน ${count || ids.length} บทความเรียบร้อยแล้ว`,
    };
  } catch (error: unknown) {
    console.error("Bulk restore blog error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}


/**
 * Bulk updates the publication status of multiple blog posts.
 */
export async function bulkUpdateBlogStatusAction(
  ids: string[],
  isPublished: boolean
): Promise<ActionResponse> {
  try {
    if (!ids || ids.length === 0) {
      return { success: false, message: "กรุณาเลือกบทความ" };
    }

    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const updateData: { status: string; updated_at: string; published_at?: string } = {
      status: isPublished ? "PUBLISHED" : "DRAFT",
      updated_at: new Date().toISOString(),
    };

    if (isPublished) {
      updateData.published_at = new Date().toISOString();
    }

    const { error } = await supabase
      .from("cms_content_v3")
      .update(updateData)
      .eq("content_type", "BLOG")
      .in("id", ids)
      .neq("status", "TRASH");

    if (error) throw error;

    revalidatePath("/protected/blogs");
    revalidatePath("/blog");
    
    return {
      success: true,
      message: `อัปเดตสถานะ ${ids.length} บทความเป็น ${isPublished ? "เผยแพร่แล้ว" : "ฉบับร่าง"} เรียบร้อยแล้ว`,
    };
  } catch (error: unknown) {
    console.error("Bulk status update error:", error);
    return {
      success: false,
      message: mapDbError(error),
    };
  }
}

/**
 * Increments the view count of a blog post using a secure Database RPC.
 * This is more secure and performs better than manual updates.
 */
export async function incrementBlogViewCount(id: string): Promise<void> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc('increment_blog_post_view', { post_id: id });
    if (error) {
      const { data } = await supabase.from("cms_content_v3").select("meta_data").eq("id", id).single();
      if (data) {
        const meta = (data.meta_data as Record<string, any>) || {};
        const currentViews = typeof meta.views === "number" ? meta.views : 0;
        await supabase.from("cms_content_v3").update({
          meta_data: { ...meta, views: currentViews + 1 }
        }).eq("id", id);
      }
    }
  } catch (error: unknown) {
    console.error("Error incrementing view count:", error);
  }
}

/**
 * Fetches analytics data for a specific blog post.
 * Returns views grouped by day for the last 30 days.
 */
export async function getBlogAnalyticsAction(postId: string) {
  try {
    const supabase = await createClient();
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const { data: views, error } = await supabase
      .from("blog_post_views_log")
      .select("created_at")
      .eq("post_id", postId)
      .gte("created_at", thirtyDaysAgo.toISOString());

    if (error) throw error;

    // Grouping by date for chart (simple logic for now)
    const stats = (views || []).reduce((acc: Record<string, number>, view: { created_at: string }) => {
      const date = view.created_at.split('T')[0];
      acc[date] = (acc[date] || 0) + 1;
      return acc;
    }, {});

    return { 
      success: true, 
      data: Object.entries(stats).map(([date, count]) => ({ date, count }))
    };
  } catch (error: unknown) {
    console.error("Error fetching blog analytics:", error);
    return { success: false, message: (error as Error).message || "Unknown error" };
  }
}

/**
 * Entry point for uploading blog images.
 */
export async function uploadBlogImageAction(
  formData: FormData,
): Promise<ActionResponse<{ publicUrl: string }>> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const file = formData.get("file") as File | null;
    if (!file) return { success: false, message: "No file provided" };

    const result = await uploadBlogImage(file, file.name, file.type);
    return {
      success: result.success,
      message: result.message,
      data: result.data
    };
  } catch (error: unknown) {
    console.error("Upload image error:", error);
    return {
      success: false,
      message: "อัปโหลดรูปภาพไม่สำเร็จ",
    };
  }
}

/**
 * Fetches all blog categories.
 */
export async function getCategoriesAction(): Promise<ActionResponse<any[]>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("cms_content_v3")
      .select("id, slug, title, created_at")
      .eq("content_type", "CATEGORY")
      .order("created_at", { ascending: true });

    if (error) throw error;

    const mappedData = (data || []).map((row: any) => {
      const titleObj = (row.title || {}) as Record<string, any>;
      return {
        id: row.id,
        name: titleObj.th || "",
        name_en: titleObj.en || null,
        name_cn: titleObj.cn || null,
        name_ru: titleObj.ru || null,
        slug: row.slug,
        created_at: row.created_at || new Date().toISOString()
      };
    });

    return { 
      success: true, 
      message: "ดึงข้อมูลหมวดหมู่สำเร็จ",
      data: mappedData 
    };
  } catch (error: unknown) {
    console.error("Get categories error:", error);
    return { 
      success: false, 
      message: mapDbError(error) 
    };
  }
}

/**
 * Creates a new blog category.
 */
export async function createCategoryAction(
  name: string,
  name_en?: string,
  name_cn?: string,
  name_ru?: string,
): Promise<ActionResponse> {
  try {
    // 🛡️ Zod Validation for Category
    const validated = blogCategorySchema.parse({ name, name_en, name_cn, name_ru });
    
    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    // Resolve tenant ID for the blog category
    let resolvedTenantId = user.tenantId && user.tenantId !== "ALL" ? user.tenantId : null;
    if (!resolvedTenantId && user.role !== "ADMIN") {
      const { data: member } = await supabase
        .from("tenant_members_v3")
        .select("tenant_id")
        .eq("identity_id", user.id)
        .limit(1)
        .maybeSingle();
      if (member?.tenant_id) {
        resolvedTenantId = member.tenant_id;
      }
    }

    const categoryName = validated.name?.trim() || validated.name_en?.trim() || validated.name_cn?.trim() || validated.name_ru?.trim() || "category";
    const slug = categoryName
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-");

    const { data, error } = await supabase
      .from("cms_content_v3")
      .insert({ 
        content_type: "CATEGORY",
        title: { th: validated.name || validated.name_en || "", en: validated.name_en || null, cn: validated.name_cn || null, ru: validated.name_ru || null },
        slug,
        status: "PUBLISHED",
        tenant_id: resolvedTenantId
      })
      .select("id, slug, title")
      .single();

    if (error) throw error;

    revalidatePath("/protected/blogs");
    
    return { 
      success: true, 
      message: "สร้างหมวดหมู่สำเร็จ",
      data: {
        id: data.id,
        name: ((data.title || {}) as Record<string, any>).th || "",
        slug: data.slug
      }
    };
  } catch (error: unknown) {
    console.error("Create category error:", error);
    
    if (error instanceof z.ZodError) {
      return {
        success: false,
        message: error.issues[0].message,
        errors: error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    return { 
      success: false, 
      message: mapDbError(error) 
    };
  }
}

/**
 * Deletes a blog category.
 */
export async function deleteCategoryAction(id: string): Promise<ActionResponse> {
  try {
    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { error } = await supabase
      .from("cms_content_v3")
      .delete()
      .eq("content_type", "CATEGORY")
      .eq("id", id);

    if (error) throw error;

    revalidatePath("/protected/blogs");
    
    return { 
      success: true, 
      message: "ลบหมวดหมู่สำเร็จ" 
    };
  } catch (error: unknown) {
    console.error("Delete category error:", error);
    return { 
      success: false, 
      message: mapDbError(error) 
    };
  }
}

/**
 * AI: Generates a blog post.
 */
export async function generateBlogPostAction(
  keyword: string,
  targetAudience: string,
  tone: string,
  length: string = "Medium",
  imageStyle: string = "Realistic",
  taskId?: string,
) {
  let finalTaskId = taskId;
  try {
    const { user, tenantId } = await requireAuthContext();
    const { t } = await getServerTranslations();
    if (!user) return { success: false, message: "Unauthorized" };

    // 🏗️ Step 1: Use provided taskId or create a unique one
    if (!finalTaskId) {
      finalTaskId = uuidv4();
    }

    // 🛡️ SEO Safety Guardrail 1: Prevent Programmatic Spam penalty by checking 24h creation volume
    let quotaWarning = "";
    let cannibalizationNotice = "";
    try {
      const supabase = await createClient();
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: dailyCount } = await supabase
        .from("cms_content_v3")
        .select("id", { count: "exact", head: true })
        .eq("content_type", "BLOG")
        .gte("created_at", oneDayAgo);

      if (dailyCount && dailyCount >= 8) {
        quotaWarning = ` (💡 คำแนะนำ SEO: มีการสร้างบทความไปแล้ว ${dailyCount} บทความในรอบ 24 ชม. แนะนำทยอยเผยแพร่วันละ 3-5 บทความ เพื่อรักษาความน่าเชื่อถือกับ Google)`;
      }

      // 🛡️ SEO Safety Guardrail 2: Keyword Cannibalization Pre-check
      const rawKeywords = keyword.trim().split(/\s+/).filter(w => w.length >= 3);
      if (rawKeywords.length > 0) {
        const firstToken = rawKeywords[0];
        const { data: existingSimilars } = await supabase
          .from("cms_content_v3")
          .select("title, slug")
          .eq("content_type", "BLOG")
          .or(`title->>th.ilike.%${firstToken}%,slug.ilike.%${firstToken}%`)
          .limit(1);

        if (existingSimilars && existingSimilars.length > 0) {
          const sim = existingSimilars[0];
          const simTitle = typeof sim.title === "object" && sim.title ? (sim.title as any).th || (sim.title as any).en : sim.title;
          cannibalizationNotice = ` (⚠️ ตรวจพบหัวข้อใกล้เคียง: "${simTitle}" แนะนำให้อัปเดตบทความเดิมแทน เพื่อเลี่ยง Keyword Cannibalization)`;
        }
      }
    } catch {
      // Non-blocking guardrail check
    }

    // 🚀 Step 2: Trigger Inngest Background Worker (TRUE Non-blocking)
    // We don't await this if we want it to be super fast, 
    // but for stability we'll try to send it and catch immediate network errors
    try {
      // Use a timeout for the inngest.send to avoid hanging the server action
      const sendPromise = inngest.send({
        name: "blog.generate.requested",
        data: {
          taskId: finalTaskId,
          keyword,
          targetAudience,
          tone,
          length,
          imageStyle,
          authorId: user.id,
          tenantId: tenantId || null,
          metadata: {
            userAgent: (await (await import("next/headers")).headers()).get("user-agent") || "unknown",
            referer: (await (await import("next/headers")).headers()).get("referer") || "unknown",
          }
        }
      });

      // Wait maximum 3 seconds for inngest to respond, otherwise fallback
      const result = await Promise.race([
        sendPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("Inngest Timeout")), 3000))
      ]);
      
      return { 
        success: true, 
        message: `ระบบกำลังสร้างบทความในพื้นหลัง คุณสามารถปิดหน้าต่างนี้ได้เลยครับ${quotaWarning}${cannibalizationNotice}`,
        taskId: finalTaskId 
      };
    } catch (inngestError: any) {
      console.warn("⚠️ Inngest failed/timeout, falling back to SYNC:", inngestError.message);
      
      try {
        const result = await generateBlogPost(
          keyword,
          targetAudience,
          tone,
          length as any,
          [], 
          imageStyle,
          user.id
        );

        const dbResult = await createBlogPostAction({
          ...result,
          author_id: user.id,
          is_published: false,
          requires_ai_review: true
        } as any);

        if (!dbResult.success) throw new Error(dbResult.message);
        
        // ✅ CRITICAL: Finalize the task in DB so the Monitor knows it's DONE
        const createdDraftId = (dbResult.data as any)?.id;
        const createdDraftSlug = (dbResult.data as any)?.slug || result.slug;
        const resultWithDraftId = {
          ...result,
          id: createdDraftId,
          slug: createdDraftSlug,
        };

        if (finalTaskId) {
          const { updateBackgroundTaskAction } = await import("@/lib/background-tasks/actions");
          await updateBackgroundTaskAction({
            id: finalTaskId,
            status: "SUCCESS",
            message: "สร้างบทความสำเร็จ (Sync Fallback)",
            result_link: `/protected/blogs/${createdDraftSlug}`,
            result: resultWithDraftId
          });
        }

        return {
          success: true,
          message: "เจนบทความสำเร็จ (รันแบบ Synchronous เนื่องจากระบบพื้นหลังไม่พร้อม)",
          data: resultWithDraftId
        };
      } catch (syncError: any) {
        console.error("❌ Both Inngest and Sync generation failed:", syncError);
        
        if (finalTaskId) {
          try {
            const { updateBackgroundTaskAction } = await import("@/lib/background-tasks/actions");
            await updateBackgroundTaskAction({
              id: finalTaskId,
              status: "ERROR",
              message: `สร้างบทความล้มเหลว: ${syncError.message || "ข้อผิดพลาดระบบ"}`,
              error_details: syncError.message || "Unknown error during sync fallback"
            });
          } catch (dbErr) {
            console.error("Failed to update background task state to ERROR in sync fallback:", dbErr);
          }
        }

        return {
          success: false,
          message: `ไม่สามารถเชื่อมต่อกับ AI ได้ (${syncError.message || "Network Error"}). กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตของคุณครับ`,
        };
      }
    }
  } catch (error: unknown) {
    console.error("AI Generate blog error:", error);
    const errMessage = error instanceof Error ? error.message : "AI ประมวลผลล้มเหลว กรุณาลองใหม่อีกครั้ง";
    
    if (finalTaskId) {
      try {
        const { updateBackgroundTaskAction } = await import("@/lib/background-tasks/actions");
        await updateBackgroundTaskAction({
          id: finalTaskId,
          status: "ERROR",
          message: `สร้างบทความล้มเหลว: ${errMessage}`,
          error_details: errMessage
        });
      } catch (dbErr) {
        console.error("Failed to update background task state to ERROR in outer catch:", dbErr);
      }
    }

    return {
      success: false,
      message: errMessage,
    };
  }
}

/**
 * AI: Refines blog content.
 */
export async function refineBlogPostAction(
  content: string,
  instruction: string,
  type: string,
) {
  try {
    const user = await getCurrentProfile();
    if (!user) return { success: false, message: "Unauthorized" };

    const refinedContent = await refineBlogContent(content, instruction, type);
    return { success: true, refinedContent };
  } catch (error: unknown) {
    console.error("AI Refine error:", error);
    return { 
      success: false, 
      message: error instanceof Error ? error.message : "AI ประมวลผลล้มเหลว" 
    };
  }
}

/**
 * Server Action: Fetches cached public blog posts for front-facing components
 */
export async function fetchPublicBlogPostsAction(limit = 4): Promise<BlogPost[]> {
  try {
    const { getBlogPosts } = await import("@/lib/services/blog");
    return await getBlogPosts(undefined, limit);
  } catch (error) {
    console.error("[fetchPublicBlogPostsAction] Error:", error);
    return [];
  }
}

/**
 * Server Action: Fetches cached public FAQs for front-facing components
 */
export async function fetchPublicFaqsAction() {
  try {
    const { getServerFAQs } = await import("@/lib/services/faqs");
    return await getServerFAQs();
  } catch (error) {
    console.error("[fetchPublicFaqsAction] Error:", error);
    return [];
  }
}

/**
 * AI: Generates 4 tailored SEO blog ideas based on active properties in the CRM inventory.
 */
export async function suggestBlogIdeasFromInventoryAction(
  language: "th" | "en" = "th",
  excludeTitles: string[] = [],
): Promise<ActionResponse<{ ideas: InventoryBlogIdea[]; inventoryCount: number }>> {
  try {
    const { user, tenantId } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const supabase = await createClient();

    let propQuery = supabase
      .from("properties")
      .select("id, title, property_type, listing_type, popular_area, district, price, rental_price, is_pet_friendly")
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(60);

    if (tenantId && tenantId !== "ALL") {
      propQuery = propQuery.eq("tenant_id", tenantId);
    }

    const [{ data: properties }, { data: recentBlogs }] = await Promise.all([
      propQuery,
      supabase
        .from("cms_content_v3")
        .select("title")
        .eq("content_type", "BLOG")
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

    const activeProps = properties || [];
    if (activeProps.length === 0) {
      return {
        success: false,
        message: language === "en"
          ? "No active properties found in inventory to base ideas on."
          : "ยังไม่มีทรัพย์สถานะ Active ในระบบสำหรับใช้วิเคราะห์ไอเดีย",
      };
    }

    // Summarize inventory stats
    const areaCounts = new Map<string, number>();
    const typeCounts = new Map<string, number>();
    let rentCount = 0;
    let saleCount = 0;
    let petFriendlyCount = 0;
    const rentPrices: number[] = [];
    const salePrices: number[] = [];

    for (const p of activeProps) {
      const area = (p.popular_area || p.district || "").trim();
      if (area) areaCounts.set(area, (areaCounts.get(area) || 0) + 1);

      const pType = (p.property_type || "CONDO").trim();
      typeCounts.set(pType, (typeCounts.get(pType) || 0) + 1);

      const lType = (p.listing_type || "").toUpperCase();
      if (lType.includes("RENT") || (p.rental_price && p.rental_price > 0)) rentCount++;
      if (lType.includes("SALE") || (p.price && p.price > 0)) saleCount++;
      if (p.is_pet_friendly) petFriendlyCount++;
      if (typeof p.rental_price === "number" && p.rental_price > 0) rentPrices.push(p.rental_price);
      if (typeof p.price === "number" && p.price > 0) salePrices.push(p.price);
    }

    const topAreas = Array.from(areaCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => `${name} (${count})`);

    const topTypes = Array.from(typeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => `${name} (${count})`);

    const existingTitles: string[] = (recentBlogs || [])
      .map((b: { title: unknown }) => (typeof b.title === "object" && b.title ? (b.title as any).th || (b.title as any).en : b.title))
      .filter((t: unknown): t is string => typeof t === "string" && t.length > 0)
      .slice(0, 10);

    const minRent = rentPrices.length ? Math.min(...rentPrices) : null;
    const maxRent = rentPrices.length ? Math.max(...rentPrices) : null;
    const minSale = salePrices.length ? Math.min(...salePrices) : null;
    const maxSale = salePrices.length ? Math.max(...salePrices) : null;

    const topAreaName = Array.from(areaCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "กรุงเทพฯ";
    const secondAreaName = Array.from(areaCounts.entries()).sort((a, b) => b[1] - a[1])[1]?.[0] || topAreaName;

    // Deterministic fallback ideas based on real inventory stats
    const fallbackIdeas: InventoryBlogIdea[] = language === "en"
      ? [
          {
            title: `Top ${topAreaName} Rentals Guide`,
            keyword: `Condo for rent in ${topAreaName} 2026 guide`,
            targetAudience: `Professionals and expats looking to rent in ${topAreaName}`,
            tone: "Conversational",
            length: "Medium",
            intent: "LeadGen",
            reason: `Matches ${rentCount} active rental listings & top area ${topAreaName}`,
          },
          {
            title: `Investing in ${secondAreaName}`,
            keyword: `Property investment in ${secondAreaName} yield & resale`,
            targetAudience: `Real estate investors evaluating ${secondAreaName} properties`,
            tone: "Professional",
            length: "Long",
            intent: "Informational",
            reason: `Highlights high-supply area ${secondAreaName} (${saleCount} sale listings)`,
          },
          {
            title: `Rent vs Buy in ${topAreaName}`,
            keyword: `Rent vs buy property in ${topAreaName} cost breakdown`,
            targetAudience: `Home seekers comparing monthly rent vs mortgage in ${topAreaName}`,
            tone: "Educational",
            length: "Medium",
            intent: "Comparison",
            reason: `Bridges your ${rentCount} rental and ${saleCount} sale listings`,
          },
          {
            title: petFriendlyCount > 0 ? `Pet-Friendly Living Guide` : `Landlord Rental Pricing Tips`,
            keyword: petFriendlyCount > 0 ? `Pet-friendly condos for rent Bangkok checklist` : `How to price your Bangkok condo for fast rental`,
            targetAudience: petFriendlyCount > 0 ? `Pet owners searching for pet-friendly rentals` : `Landlords wanting faster tenant placement`,
            tone: "Persuasive",
            length: "Medium",
            intent: "LeadGen",
            reason: petFriendlyCount > 0 ? `Showcases ${petFriendlyCount} pet-friendly units in stock` : `Drives landlord & tenant leads for ${rentCount} rentals`,
          },
        ]
      : [
          {
            title: `เช่าคอนโดย่าน${topAreaName} งบไหนคุ้มสุด`,
            keyword: `เช่าคอนโด ${topAreaName} ราคาคุ้มค่า ใกล้รถไฟฟ้า 2026`,
            targetAudience: `วัยทำงานและชาวต่างชาติที่กำลังมองหาคอนโดเช่าย่าน${topAreaName}`,
            tone: "Conversational",
            length: "Medium",
            intent: "LeadGen",
            reason: `อิงจากทรัพย์ปล่อยเช่า ${rentCount} รายการ และทำเลยอดนิยม ${topAreaName}`,
          },
          {
            title: `เจาะทำเลลงทุน ${secondAreaName}`,
            keyword: `ลงทุนอสังหา ${secondAreaName} ปล่อยเช่าและเก็งกำไร 2026`,
            targetAudience: `นักลงทุนที่กำลังมองหาทรัพย์ขายต่อและปล่อยเช่าในย่าน${secondAreaName}`,
            tone: "Professional",
            length: "Long",
            intent: "Informational",
            reason: `ตรงกับสต็อกทรัพย์ขาย ${saleCount} รายการในย่าน${secondAreaName}`,
          },
          {
            title: `เช่า vs ซื้อ ย่าน${topAreaName}`,
            keyword: `เช่าคอนโด vs ซื้อผ่อน ย่าน${topAreaName} แบบไหนคุ้มกว่า`,
            targetAudience: `ผู้ที่กำลังตัดสินใจระหว่างเช่าอยู่กับกู้ซื้อทรัพย์ย่าน${topAreaName}`,
            tone: "Educational",
            length: "Medium",
            intent: "Comparison",
            reason: `เชื่อมโยงทั้งทรัพย์เช่า (${rentCount}) และทรัพย์ขาย (${saleCount}) ในระบบ`,
          },
          {
            title: petFriendlyCount > 0 ? `รวมคอนโดเลี้ยงสัตว์ได้ (Pet-Friendly)` : `เทคนิคปล่อยเช่าให้ได้ผู้เช่าไว`,
            keyword: petFriendlyCount > 0 ? `คอนโดเลี้ยงสัตว์ได้ เช่าที่ไหนดี เช็กลิสต์ก่อนย้ายเข้า` : `เทคนิคปล่อยเช่าคอนโด ${topAreaName} ให้ได้ราคาดีและปิดไว`,
            targetAudience: petFriendlyCount > 0 ? `คนรักสัตว์ที่กำลังหาคอนโดเช่าหรือซื้อที่เลี้ยงสัตว์ได้` : `เจ้าของห้องชุดย่าน${topAreaName} ที่ต้องการปล่อยเช่าไว`,
            tone: "Persuasive",
            length: "Medium",
            intent: "LeadGen",
            reason: petFriendlyCount > 0 ? `มีทรัพย์ Pet-Friendly พร้อมอยู่ ${petFriendlyCount} รายการ` : `ช่วยดึง Lead ทั้งผู้เช่าและเจ้าของทรัพย์ในย่าน${topAreaName}`,
          },
        ];

    try {
      const { generateText } = await import("@/lib/ai/gemini");
      const prompt = `You are an elite Real Estate SEO Strategist for VCC Asset.
Analyze the current ACTIVE property inventory in the CRM and generate 4 diverse, high-converting SEO blog ideas that directly help market and convert leads for these properties.

CURRENT INVENTORY SUMMARY (${activeProps.length} sampled active listings):
- Top Areas: ${topAreas.join(", ") || "Bangkok"}
- Property Types: ${topTypes.join(", ")}
- Listing Mix: ${rentCount} For Rent, ${saleCount} For Sale
- Pet-Friendly Units: ${petFriendlyCount}
- Rental Price Range: ${minRent ? `${minRent.toLocaleString()} - ${maxRent?.toLocaleString()} THB/mo` : "N/A"}
- Sale Price Range: ${minSale ? `${minSale.toLocaleString()} - ${maxSale?.toLocaleString()} THB` : "N/A"}

RECENT BLOG TITLES (avoid duplicating these):
${existingTitles.map((t: string) => `- ${t}`).join("\n") || "- None"}

PREVIOUSLY SUGGESTED IDEAS IN THIS SESSION (MUST generate completely different angles/areas/topics from these):
${excludeTitles.length > 0 ? excludeTitles.map((t) => `- ${t}`).join("\n") : "- None"}

REQUIREMENTS:
1. Return strictly a JSON object: { "ideas": [ ...4 items ] }
2. Mix angles: at least 1 Rental-focused, 1 Investment/Sale-focused, 1 Comparison/Decision, and 1 Area/Niche feature.
3. Language for title, keyword, targetAudience, reason: ${language === "en" ? "English" : "Thai (ภาษาไทย)"}.
4. Each item must have:
   - "title": short punchy label (max 45 chars)
   - "keyword": specific SEO Focus Keyword
   - "targetAudience": clear target audience description
   - "tone": one of "Professional" | "Conversational" | "Persuasive" | "Educational" | "Luxury"
   - "length": one of "Short" | "Medium" | "Long"
   - "intent": one of "Informational" | "Comparison" | "LeadGen"
   - "reason": 1 concise sentence explaining how this matches the inventory counts/areas above.`;

      const aiRes = await generateText(prompt, undefined, 0, {
        responseMimeType: "application/json",
        temperature: 0.7,
        maxOutputTokens: 1500,
      });

      const parsed = JSON.parse(aiRes.text);
      const validTones = new Set(["Professional", "Conversational", "Persuasive", "Educational", "Luxury"]);
      const validLengths = new Set(["Short", "Medium", "Long"]);
      const validIntents = new Set(["Informational", "Comparison", "LeadGen"]);

      if (Array.isArray(parsed?.ideas) && parsed.ideas.length > 0) {
        const sanitized: InventoryBlogIdea[] = parsed.ideas.slice(0, 4).map((item: any) => ({
          title: String(item.title || "").slice(0, 80),
          keyword: String(item.keyword || ""),
          targetAudience: String(item.targetAudience || ""),
          tone: validTones.has(item.tone) ? item.tone : "Professional",
          length: validLengths.has(item.length) ? item.length : "Medium",
          intent: validIntents.has(item.intent) ? item.intent : "Informational",
          reason: String(item.reason || ""),
        })).filter((i: InventoryBlogIdea) => i.keyword && i.title);

        if (sanitized.length > 0) {
          return {
            success: true,
            message: "Generated ideas from inventory",
            data: { ideas: sanitized, inventoryCount: activeProps.length },
          };
        }
      }
    } catch (aiErr) {
      console.warn("[suggestBlogIdeasFromInventoryAction] AI fallback used:", aiErr);
    }

    return {
      success: true,
      message: "Generated ideas from inventory stats",
      data: { ideas: fallbackIdeas, inventoryCount: activeProps.length },
    };
  } catch (error) {
    console.error("[suggestBlogIdeasFromInventoryAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to analyze inventory",
    };
  }
}

/**
 * SEO: Real-time Keyword Cannibalization Check for Focus Keyword input.
 */
export async function checkKeywordCannibalizationAction(
  keyword: string,
): Promise<ActionResponse<{ matches: Array<{ title: string; slug: string; status: string }> }>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const cleaned = keyword.trim();
    if (cleaned.length < 3) {
      return { success: true, message: "Too short", data: { matches: [] } };
    }

    const tokens = cleaned
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .slice(0, 2);

    if (tokens.length === 0) {
      return { success: true, message: "No tokens", data: { matches: [] } };
    }

    const primaryToken = tokens[0].replace(/[%_,()]/g, "");
    const supabase = await createClient();
    const { data } = await supabase
      .from("cms_content_v3")
      .select("title, slug, status")
      .eq("content_type", "BLOG")
      .or(`title->>th.ilike.%${primaryToken}%,title->>en.ilike.%${primaryToken}%,slug.ilike.%${primaryToken}%`)
      .limit(3);

    const matches = (data || []).map((row: { title: unknown; slug: string; status: string | null }) => {
      const titleObj = row.title && typeof row.title === "object" ? (row.title as Record<string, unknown>) : {};
      const titleStr = String(titleObj.th || titleObj.en || row.slug || "");
      return {
        title: titleStr,
        slug: row.slug,
        status: row.status || "DRAFT",
      };
    });

    return {
      success: true,
      message: "Checked",
      data: { matches },
    };
  } catch (error) {
    console.error("[checkKeywordCannibalizationAction] Error:", error);
    return { success: true, message: "Skipped", data: { matches: [] } };
  }
}

/**
 * AI: Generates a quick H2/H3 outline preview before running the full 1-2 minute blog generation.
 */
export async function generateBlogOutlineAction(params: {
  keyword: string;
  targetAudience?: string;
  tone?: string;
  searchIntent?: string;
  language?: "th" | "en";
}): Promise<ActionResponse<{ sections: BlogOutlineSection[] }>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const isEn = params.language === "en";
    const fallbackSections: BlogOutlineSection[] = isEn
      ? [
          { id: "s1", heading: `Why ${params.keyword} Matters in 2026`, summary: "Key market context and buyer/renter pain points", enabled: true },
          { id: "s2", heading: "Pricing, Costs & Yield Breakdown", summary: "Real market numbers, hidden fees, and ROI comparison", enabled: true },
          { id: "s3", heading: "Location & Transit Advantages", summary: "Access, neighborhood lifestyle, and future growth", enabled: true },
          { id: "s4", heading: "Field Agent Insider Tips", summary: "Traffic hours, parking ratio, juristic management, and contract checks", enabled: true },
          { id: "s5", heading: "Decision Checklist & FAQ", summary: "Actionable steps before booking a viewing or signing", enabled: true },
        ]
      : [
          { id: "s1", heading: `เจาะลึกภาพรวม: ${params.keyword}`, summary: "สรุปสถานการณ์ตลาดและ Pain Point สำคัญของผู้ซื้อ/ผู้เช่า", enabled: true },
          { id: "s2", heading: "เปรียบเทียบราคา ค่าใช้จ่ายแฝง และความคุ้มค่า", summary: "ตัวเลขราคาต่อ ตร.ม. ค่าส่วนกลาง ค่าโอน/มัดจำ หรือ Yield", enabled: true },
          { id: "s3", heading: "วิเคราะห์ทำเล การเดินทาง และสิ่งอำนวยความสะดวก", summary: "จุดเด่นของย่าน รถไฟฟ้า และศักยภาพการเติบโต", enabled: true },
          { id: "s4", heading: "ข้อมูลวงในจากนายหน้าภาคสนาม (Insider Tips)", summary: "สภาพจราจร น้ำรอระบาย อัตราส่วนที่จอดรถ และข้อควรระวังก่อนทำสัญญา", enabled: true },
          { id: "s5", heading: "เช็กลิสต์ตัดสินใจ & คำถามที่พบบ่อย (FAQ)", summary: "สรุปขั้นตอนเตรียมตัวและคำแนะนำก่อนนัดชมทรัพย์", enabled: true },
        ];

    try {
      const { generateText } = await import("@/lib/ai/gemini");
      const prompt = `Create a concise, high-converting SEO blog outline (5 H2 sections) for:
- Topic/Keyword: "${params.keyword}"
- Target Audience: ${params.targetAudience || "Real estate buyers, renters, and investors"}
- Tone: ${params.tone || "Professional"}
- Search Intent: ${params.searchIntent || "Informational"}
- Output Language: ${isEn ? "English" : "Thai (ภาษาไทย)"}

Return strictly JSON: { "sections": [ { "heading": "...", "summary": "..." } ] }
Keep each heading punchy and each summary 1 short sentence.`;

      const res = await generateText(prompt, undefined, 0, {
        responseMimeType: "application/json",
        temperature: 0.6,
        maxOutputTokens: 800,
      });

      const parsed = JSON.parse(res.text);
      if (Array.isArray(parsed?.sections) && parsed.sections.length > 0) {
        const sections: BlogOutlineSection[] = parsed.sections
          .slice(0, 6)
          .map((item: any, idx: number) => ({
            id: `outline-${idx + 1}`,
            heading: String(item.heading || "").trim(),
            summary: String(item.summary || "").trim(),
            enabled: true,
          }))
          .filter((s: BlogOutlineSection) => s.heading.length > 0);

        if (sections.length > 0) {
          return { success: true, message: "Outline generated", data: { sections } };
        }
      }
    } catch (aiErr) {
      console.warn("[generateBlogOutlineAction] AI fallback used:", aiErr);
    }

    return { success: true, message: "Outline generated (fallback)", data: { sections: fallbackSections } };
  } catch (error) {
    console.error("[generateBlogOutlineAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to generate outline",
    };
  }
}

/**
 * AI: Regenerates ONLY the blog cover image using pure-visual English prompts (no text in image).
 */
export async function regenerateBlogCoverImageAction(params: {
  title: string;
  customPrompt?: string;
  imageStyle?: string;
}): Promise<ActionResponse<{ publicUrl: string }>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const { generateAndUploadAiImage, sanitizeVisualImagePrompt } = await import("./services/ai-service");
    let visualBase = (params.customPrompt || "").trim();

    if (!visualBase) {
      const sourceText = (params.title || "").trim() || "Modern luxury Bangkok condominium";
      const hasThai = /[ก-๙]/.test(sourceText);

      if (hasThai) {
        try {
          const { generateText } = await import("@/lib/ai/gemini");
          const sceneRes = await generateText(
            `Convert this Thai real estate blog title into a 1-sentence English architectural/lifestyle photography scene description (no text, no words, no signs in the scene): "${sourceText}"`,
            undefined,
            0,
            { temperature: 0.7, maxOutputTokens: 120 },
          );
          visualBase = sceneRes.text.trim();
        } catch {
          visualBase = "Modern luxury Bangkok real estate architecture and bright contemporary living space";
        }
      } else {
        visualBase = sourceText;
      }
    }

    const finalPrompt = await sanitizeVisualImagePrompt(visualBase, params.imageStyle || "Realistic");
    const publicUrl = await generateAndUploadAiImage(finalPrompt);

    if (!publicUrl) {
      return {
        success: false,
        message: "ไม่สามารถเจนภาพปกใหม่ได้ในขณะนี้ กรุณาลองอีกครั้ง",
      };
    }

    return {
      success: true,
      message: "เจนภาพปกใหม่สำเร็จ",
      data: { publicUrl },
    };
  } catch (error) {
    console.error("[regenerateBlogCoverImageAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to regenerate cover image",
    };
  }
}

/**
 * Queries active properties for embedding inside blog articles.
 */
export async function searchPropertiesForBlogEmbedAction(
  query: string = "",
): Promise<ActionResponse<{ properties: BlogEmbedProperty[] }>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const { getPublicProperties } = await import("@/lib/services/properties");
    const { getCoverImage } = await import("@/lib/property-hardened-utils");

    const res = await getPublicProperties({
      q: query.trim() || undefined,
      limit: 8,
      sort: "NEWEST",
    });

    const items: BlogEmbedProperty[] = (res?.properties || []).map((p: any) => ({
      id: p.id,
      slug: p.slug || p.id,
      title: p.title || p.title_en || "Property",
      title_en: p.title_en || null,
      property_type: p.property_type || null,
      listing_type: p.listing_type || null,
      popular_area: p.popular_area || null,
      district: p.district || null,
      price: typeof p.price === "number" ? p.price : null,
      rental_price: typeof p.rental_price === "number" ? p.rental_price : null,
      bedrooms: typeof p.bedrooms === "number" ? p.bedrooms : null,
      bathrooms: typeof p.bathrooms === "number" ? p.bathrooms : null,
      size_sqm: typeof p.size_sqm === "number" ? p.size_sqm : null,
      coverImage: getCoverImage(p) || "",
    }));

    return {
      success: true,
      message: "Fetched properties",
      data: { properties: items },
    };
  } catch (error) {
    console.error("[searchPropertiesForBlogEmbedAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to search properties",
    };
  }
}

/**
 * Seeds missing standard real estate blog categories (including Rental, Finance, Commercial, Location Reviews)
 * with 4-language titles (TH, EN, CN, RU).
 */
export async function seedDefaultBlogCategoriesAction(): Promise<
  ActionResponse<{ addedCount: number; addedCategories: Array<{ id: string; name: string; name_en?: string | null; name_cn?: string | null; name_ru?: string | null; slug: string; created_at: string }> }>
> {
  try {
    const supabase = await createClient();
    const user = await getCurrentProfile();

    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    let resolvedTenantId = user.tenantId && user.tenantId !== "ALL" ? user.tenantId : null;
    if (!resolvedTenantId && user.role !== "ADMIN") {
      const { data: member } = await supabase
        .from("tenant_members_v3")
        .select("tenant_id")
        .eq("identity_id", user.id)
        .limit(1)
        .maybeSingle();
      if (member?.tenant_id) {
        resolvedTenantId = member.tenant_id;
      }
    }

    const DEFAULT_CATEGORIES = [
      { th: "คู่มือซื้อขายบ้าน", en: "Home Buying & Selling Guide", cn: "房屋买卖指南", ru: "Руководство по покупке и продаже", slug: "home-buying-selling-guide" },
      { th: "คู่มือเช่าอสังหาฯ", en: "Rental Guide", cn: "租房指南", ru: "Руководство по аренде", slug: "rental-guide" },
      { th: "การลงทุนอสังหาฯ", en: "Real Estate Investment", cn: "房地产投资", ru: "Инвестиции в недвижимость", slug: "real-estate-investment" },
      { th: "รีวิวทำเลและโครงการ", en: "Location & Project Reviews", cn: "地段与楼盘评测", ru: "Обзоры районов и проектов", slug: "location-project-reviews" },
      { th: "เทรนด์และสถิติตลาด", en: "Market Trends & Insights", cn: "市场趋势与数据", ru: "Тренды и аналитика рынка", slug: "market-trends-insights" },
      { th: "สินเชื่อและการเงิน", en: "Mortgage & Finance", cn: "房贷与金融", ru: "Ипотека и финансы", slug: "mortgage-finance" },
      { th: "กฎหมายและภาษี", en: "Legal & Tax", cn: "法律与税务", ru: "Законы и налоги", slug: "legal-tax" },
      { th: "ออฟฟิศและเชิงพาณิชย์", en: "Office & Commercial", cn: "写字楼与商业地产", ru: "Офисы и коммерция", slug: "office-commercial" },
      { th: "ตกแต่งบ้าน", en: "Home Decor & Design", cn: "家居装修", ru: "Дизайн и декор", slug: "home-decor-design" },
      { th: "ไลฟ์สไตล์", en: "Lifestyle", cn: "生活方式", ru: "Образ жизни", slug: "lifestyle" },
    ];

    const { data: existingRows } = await supabase
      .from("cms_content_v3")
      .select("title")
      .eq("content_type", "CATEGORY");

    const existingNames = new Set(
      (existingRows || [])
        .map((r: { title: unknown }) => {
          const obj = r.title && typeof r.title === "object" ? (r.title as Record<string, unknown>) : {};
          return String(obj.th || obj.en || "").trim();
        })
        .filter(Boolean),
    );

    const missing = DEFAULT_CATEGORIES.filter((cat) => !existingNames.has(cat.th));
    if (missing.length === 0) {
      return {
        success: true,
        message: "หมวดหมู่มาตรฐานมีครบแล้วครับ",
        data: { addedCount: 0, addedCategories: [] },
      };
    }

    const rowsToInsert = missing.map((cat) => ({
      content_type: "CATEGORY",
      title: { th: cat.th, en: cat.en, cn: cat.cn, ru: cat.ru },
      slug: cat.slug,
      status: "PUBLISHED",
      tenant_id: resolvedTenantId,
    }));

    const { data: inserted, error } = await supabase
      .from("cms_content_v3")
      .insert(rowsToInsert)
      .select("id, title, slug, created_at");

    if (error) throw error;

    const addedCategories = (inserted || []).map((row: any) => ({
      id: row.id,
      name: row.title?.th || row.title?.en || "",
      name_en: row.title?.en || null,
      name_cn: row.title?.cn || null,
      name_ru: row.title?.ru || null,
      slug: row.slug,
      created_at: row.created_at,
    }));

    revalidatePath("/protected/blogs");
    revalidatePath("/protected/blogs/new");
    revalidatePath("/blog");

    return {
      success: true,
      message: `เพิ่มหมวดหมู่มาตรฐาน ${addedCategories.length} หมวดหมู่สำเร็จ`,
      data: { addedCount: addedCategories.length, addedCategories },
    };
  } catch (error) {
    console.error("[seedDefaultBlogCategoriesAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to seed default categories",
    };
  }
}

/**
 * SEO: Scans active properties by area & listing type and finds high-inventory areas
 * that currently have 0 matching blog articles (Content Gaps).
 */
export async function getBlogContentGapsAction(
  language: "th" | "en" = "th",
): Promise<ActionResponse<{ gaps: BlogContentGap[] }>> {
  try {
    const { user, tenantId } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const supabase = await createClient();
    let propQuery = supabase
      .from("properties")
      .select("popular_area, district, listing_type, price, rental_price")
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .limit(200);

    if (tenantId && tenantId !== "ALL") {
      propQuery = propQuery.eq("tenant_id", tenantId);
    }

    const [{ data: properties }, { data: blogs }] = await Promise.all([
      propQuery,
      supabase
        .from("cms_content_v3")
        .select("title, slug, meta_data")
        .eq("content_type", "BLOG")
        .is("deleted_at", null)
        .limit(200),
    ]);

    const areaMap = new Map<string, { total: number; rent: number; sale: number }>();
    for (const p of properties || []) {
      const area = (p.popular_area || p.district || "").trim();
      if (!area) continue;
      const entry = areaMap.get(area) || { total: 0, rent: 0, sale: 0 };
      entry.total += 1;
      const lType = (p.listing_type || "").toUpperCase();
      if (lType.includes("RENT") || (p.rental_price && p.rental_price > 0)) entry.rent += 1;
      if (lType.includes("SALE") || (p.price && p.price > 0)) entry.sale += 1;
      areaMap.set(area, entry);
    }

    const blogCorpus = (blogs || [])
      .map((b: { title: unknown; slug: string; meta_data: unknown }) => {
        const t = b.title && typeof b.title === "object" ? (b.title as Record<string, unknown>) : {};
        const m = b.meta_data && typeof b.meta_data === "object" ? (b.meta_data as Record<string, unknown>) : {};
        const tags = Array.isArray(m.tags) ? m.tags.join(" ") : "";
        return `${t.th || ""} ${t.en || ""} ${b.slug || ""} ${tags}`.toLowerCase();
      })
      .join(" | ");

    const gaps: BlogContentGap[] = [];
    const sortedAreas = Array.from(areaMap.entries()).sort((a, b) => b[1].total - a[1].total);

    for (const [area, stats] of sortedAreas) {
      if (stats.total < 1) continue;
      const areaLower = area.toLowerCase();
      const shortArea = areaLower.replace(/(ภิเษก|นคร|district|area)/gi, "").trim();
      const hasBlog =
        blogCorpus.includes(areaLower) ||
        (shortArea.length >= 3 && blogCorpus.includes(shortArea));

      if (!hasBlog) {
        const listingFocus: "RENT" | "SALE" | "MIX" =
          stats.rent > stats.sale * 1.3 ? "RENT" : stats.sale > stats.rent * 1.3 ? "SALE" : "MIX";
        const isEn = language === "en";

        let suggestedKeyword = "";
        let suggestedAudience = "";
        let suggestedTitle = "";
        let intent: "Informational" | "Comparison" | "LeadGen" = "LeadGen";

        if (listingFocus === "RENT") {
          suggestedTitle = isEn ? `Renting in ${area} (${stats.rent} units)` : `เช่าย่าน${area} (${stats.rent} ทรัพย์)`;
          suggestedKeyword = isEn
            ? `Condo and property for rent in ${area} 2026 guide`
            : `เช่าคอนโด บ้าน ย่าน${area} อัปเดตราคาและทำเล 2026`;
          suggestedAudience = isEn
            ? `Professionals and expats looking to rent near ${area}`
            : `คนทำงานและผู้เช่าที่กำลังมองหาที่พักให้เช่าย่าน${area}`;
          intent = "LeadGen";
        } else if (listingFocus === "SALE") {
          suggestedTitle = isEn ? `Buying & Investing in ${area} (${stats.sale} units)` : `ซื้อ-ลงทุนย่าน${area} (${stats.sale} ทรัพย์)`;
          suggestedKeyword = isEn
            ? `Buying property and real estate investment in ${area} 2026`
            : `ซื้อบ้าน คอนโด และลงทุนอสังหา ย่าน${area} 2026`;
          suggestedAudience = isEn
            ? `Homebuyers and investors comparing prices in ${area}`
            : `ผู้ซื้ออยู่เองและนักลงทุนที่กำลังเปรียบเทียบราคาทรัพย์ย่าน${area}`;
          intent = "Informational";
        } else {
          suggestedTitle = isEn ? `${area} Rent & Buy Guide (${stats.total} units)` : `รีวิวทำเล${area} เช่า/ซื้อ (${stats.total} ทรัพย์)`;
          suggestedKeyword = isEn
            ? `${area} neighborhood guide: rent vs buy property 2026`
            : `รีวิวทำเล${area} เช่า vs ซื้อ แบบไหนคุ้มกว่า 2026`;
          suggestedAudience = isEn
            ? `Renters and buyers evaluating ${area} lifestyle and property values`
            : `ผู้ที่สนใจเช่าหรือซื้ออสังหาฯ ในทำเล${area}`;
          intent = "Comparison";
        }

        gaps.push({
          area,
          listingFocus,
          propertyCount: stats.total,
          rentCount: stats.rent,
          saleCount: stats.sale,
          suggestedKeyword,
          suggestedAudience,
          suggestedTitle,
          intent,
        });
      }

      if (gaps.length >= 4) break;
    }

    return {
      success: true,
      message: "Analyzed content gaps",
      data: { gaps },
    };
  } catch (error) {
    console.error("[getBlogContentGapsAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to analyze content gaps",
    };
  }
}

/**
 * AI: Refreshes an older blog post with current year (2026) and live DB pricing insights.
 */
export async function refreshBlogContentAction(
  postId: string,
): Promise<ActionResponse<{ updatedTitle: string }>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const supabase = await createClient();
    const { data: post, error: fetchError } = await supabase
      .from("cms_content_v3")
      .select("id, title, content, slug, meta_data")
      .eq("id", postId)
      .single();

    if (fetchError || !post) {
      return { success: false, message: "ไม่พบบทความที่ต้องการอัปเดต" };
    }

    const titleObj = (post.title && typeof post.title === "object" ? post.title : {}) as Record<string, string | null>;
    const contentObj = (post.content && typeof post.content === "object" ? post.content : {}) as Record<string, string | null>;
    const currentTitleTh = titleObj.th || titleObj.en || "";
    const currentContentTh = contentObj.th || "";

    if (!currentContentTh.trim()) {
      return { success: false, message: "บทความนี้ยังไม่มีเนื้อหาภาษาไทยสำหรับอัปเดต" };
    }

    const { resolveRelevantInternalLinksAndInsights } = await import("./services/internal-link-resolver");
    const { marketInsightsText } = await resolveRelevantInternalLinksAndInsights(currentTitleTh);

    const updatedTitleTh = currentTitleTh.replace(/\b(2022|2023|2024|2025)\b/g, "2026");

    let refreshedHtml = currentContentTh.replace(/\b(2022|2023|2024|2025)\b/g, "2026");
    try {
      const { generateText } = await import("@/lib/ai/gemini");
      const prompt = `You are a Real Estate SEO Editor.
Refresh the following Thai HTML blog article for the year 2026 without removing existing images, property cards, or links.
1. Update outdated year mentions (2022-2025) to 2026 where appropriate for current market context.
2. Add or update a concise "<div class='my-6 p-4 rounded-xl bg-blue-50 border border-blue-200'><strong>อัปเดตตลาดล่าสุด 2026:</strong> ...</div>" summary box near the top using these live database figures (if relevant):
${marketInsightsText || "อัปเดตข้อมูลตลาดอสังหาริมทรัพย์ล่าสุดปี 2026"}
3. Return ONLY the updated HTML string (no markdown code fences).

ORIGINAL HTML:
${currentContentTh.slice(0, 14000)}`;

      const aiRes = await generateText(prompt, undefined, 0, {
        temperature: 0.4,
        maxOutputTokens: 8192,
      });
      const candidate = aiRes.text
        .replace(/^```html\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

      if (candidate.length > 200) {
        refreshedHtml = candidate;
      }
    } catch (aiErr) {
      console.warn("[refreshBlogContentAction] AI refresh fallback to year + snapshot injection:", aiErr);
    }

    const updatedAt = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("cms_content_v3")
      .update({
        title: { ...titleObj, th: updatedTitleTh },
        content: { ...contentObj, th: refreshedHtml },
        updated_at: updatedAt,
      })
      .eq("id", postId);

    if (updateError) throw updateError;

    revalidateBlogCaches(post.slug);
    revalidatePath(`/protected/blogs/${postId}`);

    return {
      success: true,
      message: `อัปเดตบทความ "${updatedTitleTh}" เป็นข้อมูลล่าสุด 2026 เรียบร้อย`,
      data: { updatedTitle: updatedTitleTh },
    };
  } catch (error) {
    console.error("[refreshBlogContentAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถอัปเดตบทความได้",
    };
  }
}

/**
 * Analytics: Computes total leads and per-slug lead counts attributed to blog articles (utm_data->>utm_source = 'blog:<slug>...').
 */
export async function getBlogLeadAttributionStatsAction(): Promise<ActionResponse<BlogLeadAttributionStats>> {
  try {
    const { user, tenantId } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const supabase = await createClient();
    let query = supabase
      .from("crm_leads_v3")
      .select("utm_data")
      .filter("utm_data->>utm_source", "ilike", "blog:%")
      .limit(1000);

    if (tenantId && tenantId !== "ALL") {
      query = query.eq("tenant_id", tenantId);
    }

    const { data, error } = await query;
    if (error) {
      console.warn("[getBlogLeadAttributionStatsAction] Query warning:", error.message);
      return { success: true, message: "No data", data: { totalBlogLeads: 0, leadsBySlug: {} } };
    }

    const leadsBySlug: Record<string, number> = {};
    let totalBlogLeads = 0;

    for (const row of data || []) {
      const utmData = row.utm_data && typeof row.utm_data === "object" ? (row.utm_data as Record<string, unknown>) : {};
      const utmSource = String(utmData.utm_source || "");
      const match = utmSource.match(/^blog:([^:]+)/i);
      if (match && match[1]) {
        const slug = match[1];
        leadsBySlug[slug] = (leadsBySlug[slug] || 0) + 1;
        totalBlogLeads += 1;
      }
    }

    return {
      success: true,
      message: "Fetched blog lead attribution stats",
      data: { totalBlogLeads, leadsBySlug },
    };
  } catch (error) {
    console.error("[getBlogLeadAttributionStatsAction] Error:", error);
    return { success: true, message: "Fallback", data: { totalBlogLeads: 0, leadsBySlug: {} } };
  }
}

/**
 * AI: Repurposes a blog post into a 30-45s TikTok / Reels / YouTube Shorts video script.
 */
export async function generateVideoScriptFromBlogAction(
  postId: string,
  language: "th" | "en" = "th",
): Promise<ActionResponse<BlogVideoScript>> {
  try {
    const { user } = await requireAuthContext();
    if (!user) return { success: false, message: "Unauthorized" };

    const supabase = await createClient();
    const { data: post, error } = await supabase
      .from("cms_content_v3")
      .select("id, title, content, meta_data")
      .eq("id", postId)
      .single();

    if (error || !post) {
      return { success: false, message: "ไม่พบบทความที่ต้องการแปลงเป็นสคริปต์" };
    }

    const titleObj = (post.title && typeof post.title === "object" ? post.title : {}) as Record<string, string | null>;
    const contentObj = (post.content && typeof post.content === "object" ? post.content : {}) as Record<string, string | null>;
    const isEn = language === "en";
    const title = (isEn ? titleObj.en || titleObj.th : titleObj.th || titleObj.en) || "Real Estate Tips";
    const rawHtml = (isEn ? contentObj.en || contentObj.th : contentObj.th || contentObj.en) || "";
    const plainText = rawHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000);

    const fallbackScript: BlogVideoScript = isEn
      ? {
          title,
          duration: "35-45s",
          hook: `Stop scrolling! Here's what most people miss about ${title}.`,
          keyPoints: [
            "Check real market pricing and hidden costs before committing.",
            "Compare transit access, neighborhood lifestyle, and rental demand.",
            "Use a verified agent checklist to protect your deposit or down payment.",
          ],
          cta: "Comment 'GUIDE' or click the link in bio to get matching listings from VCC Asset!",
          visualCues: "Start with a dynamic skyline/condo walk-in shot, use bold on-screen captions, and end with a property tour clip.",
          hashtags: "#RealEstateTips #BangkokCondo #PropertyInvestment #VCCAsset",
        }
      : {
          title,
          duration: "35-45 วินาที",
          hook: `รู้เรื่องนี้ก่อนตัดสินใจ! สรุปจุดสำคัญของ "${title}" ใน 40 วินาที`,
          keyPoints: [
            "เช็กราคาตลาดจริงและค่าใช้จ่ายแฝงก่อนวางเงินมัดจำหรือจอง",
            "เทียบทำเล การเดินทาง และความต้องการเช่า/ซื้อในย่านนั้น",
            "ใช้เช็กลิสต์ตรวจสอบสัญญาและสภาพห้องจริงก่อนเซ็น",
          ],
          cta: "ทักแชทหรือคลิกลิงก์หน้าโปรไฟล์เพื่อรับลิสต์ทรัพย์คัดพิเศษจาก VCC Asset ได้เลยครับ!",
          visualCues: "เปิดคลิปด้วยภาพห้อง/วิวเมืองสวยๆ ขึ้นซับไตเติ้ลตัวใหญ่ 4-5 คำต่อจังหวะ ปิดท้ายด้วยภาพพาชมห้องจริง",
          hashtags: "#อสังหาริมทรัพย์ #เช่าคอนโด #ซื้อบ้านหลังแรก #ลงทุนอสังหา #VCCAsset",
        };

    try {
      const { generateText } = await import("@/lib/ai/gemini");
      const prompt = `Repurpose this real estate blog article into a high-retention 30-45 second TikTok / Instagram Reels / YouTube Shorts video script.
Article Title: "${title}"
Article Summary/Content: "${plainText}"
Output Language: ${isEn ? "English" : "Thai (ภาษาไทย)"}

Return strictly JSON:
{
  "title": "Video title",
  "duration": "35-45s",
  "hook": "Attention-grabbing 0-3s opening line",
  "keyPoints": ["Point 1", "Point 2", "Point 3"],
  "cta": "Clear call-to-action directing viewers to link/DM VCC Asset",
  "visualCues": "Concise B-roll & editing direction",
  "hashtags": "#tag1 #tag2 #tag3 #tag4"
}`;

      const aiRes = await generateText(prompt, undefined, 0, {
        responseMimeType: "application/json",
        temperature: 0.7,
        maxOutputTokens: 1000,
      });

      const parsed = JSON.parse(aiRes.text);
      if (parsed?.hook && Array.isArray(parsed?.keyPoints) && parsed.keyPoints.length > 0) {
        return {
          success: true,
          message: "Video script generated",
          data: {
            title: String(parsed.title || title),
            duration: String(parsed.duration || "35-45s"),
            hook: String(parsed.hook),
            keyPoints: parsed.keyPoints.map((k: unknown) => String(k)).slice(0, 4),
            cta: String(parsed.cta || fallbackScript.cta),
            visualCues: String(parsed.visualCues || fallbackScript.visualCues),
            hashtags: String(parsed.hashtags || fallbackScript.hashtags),
          },
        };
      }
    } catch (aiErr) {
      console.warn("[generateVideoScriptFromBlogAction] AI fallback used:", aiErr);
    }

    return {
      success: true,
      message: "Video script generated (template)",
      data: fallbackScript,
    };
  } catch (error) {
    console.error("[generateVideoScriptFromBlogAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถสร้างสคริปต์วิดีโอได้",
    };
  }
}

/**
 * 1. Real Portfolio Photo Picker: Fetches real active listing photos matching
 * the article's area/title so editors can use authentic portfolio images as Cover or Inline photos.
 */
export async function fetchPortfolioPhotosForBlogAction(query: string = ""): Promise<
  ActionResponse<
    Array<{
      id: string;
      url: string;
      title: string;
      projectName: string;
      area: string;
      slug: string;
    }>
  >
> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const { getPublicProperties } = await import("@/lib/services/properties");
    const { slimPropertyForCard } = await import("@/lib/utils/slim-property-card");

    const trimmed = query.trim();
    let res = await getPublicProperties({
      q: trimmed || undefined,
      limit: 12,
      sort: "NEWEST",
      includeFacets: false,
    });

    if ((!res.properties || res.properties.length === 0) && trimmed) {
      res = await getPublicProperties({
        limit: 12,
        sort: "NEWEST",
        includeFacets: false,
      });
    }

    const photos = (res.properties || [])
      .map(slimPropertyForCard)
      .map((p: any) => {
        const firstImg = Array.isArray(p.images) ? p.images[0] : p.image_url;
        const url =
          typeof firstImg === "string"
            ? firstImg
            : firstImg && typeof firstImg === "object"
            ? firstImg.url
            : "";
        return {
          id: String(p.id),
          url: url || "",
          title: String(p.title || ""),
          projectName: String(
            p.project_name_en ||
              p.projects?.name_en ||
              p.project_name_th ||
              p.projects?.name_th ||
              p.project_name ||
              "",
          ),
          area: String(p.popular_area || p.location || ""),
          slug: String(p.slug || p.id),
        };
      })
      .filter((item) => item.url.startsWith("http") || item.url.startsWith("/"));

    return {
      success: true,
      message: `พบภาพทรัพย์จริง ${photos.length} รายการ`,
      data: photos,
    };
  } catch (error) {
    console.error("[fetchPortfolioPhotosForBlogAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถดึงรูปทรัพย์ได้",
    };
  }
}

/**
 * 2a. Fetch active popular areas & top projects for the VS Comparison mode.
 */
export async function fetchVsComparisonOptionsAction(): Promise<
  ActionResponse<{
    areas: string[];
    projects: string[];
    areaPairs: Array<{ a: string; b: string; countA: number; countB: number }>;
    projectPairs: Array<{ a: string; b: string; countA: number; countB: number }>;
  }>
> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const supabase = await createClient();
    const { queryPublicPropertiesView } = await import("@/lib/supabase/public-list-view");

    const [{ data: areaRows }, { data: projectRows }, slimActiveRes] = await Promise.all([
      supabase
        .from("popular_areas_v3")
        .select("name, name_en")
        .eq("is_active", true)
        .limit(40),
      supabase
        .from("projects_v3")
        .select("id, name_en, name_th")
        .limit(80),
      queryPublicPropertiesView<Array<{ popular_area?: string | null; project_id?: string | null }>>(
        (viewName) =>
          (supabase.from(viewName) as any)
            .select("popular_area, project_id")
            .order("updated_at", { ascending: false, nullsFirst: false })
            .limit(100),
      ).catch(() => ({ data: [] as Array<{ popular_area?: string | null; project_id?: string | null }> })),
    ]);

    const areas = (areaRows || [])
      .map((r: any) => {
        if (typeof r.name === "string" && r.name.trim()) return r.name.trim();
        if (r.name && typeof r.name === "object" && r.name.th) return String(r.name.th).trim();
        return String(r.name_en || "").trim();
      })
      .filter(Boolean);

    const projectNameById = new Map<string, string>();
    const projects = (projectRows || [])
      .map((p: any) => {
        const label = String(p.name_en || p.name_th || "").trim();
        if (p.id && label) projectNameById.set(String(p.id), label);
        return label;
      })
      .filter(Boolean);

    // Count latest 100 active listings per area & project (ultra-lightweight 2-column payload)
    const areaCounts = new Map<string, number>();
    const projectCounts = new Map<string, number>();

    for (const p of slimActiveRes.data || []) {
      const areaName = String(p.popular_area || "").trim();
      if (areaName) {
        areaCounts.set(areaName, (areaCounts.get(areaName) || 0) + 1);
      }
      const projName = p.project_id ? projectNameById.get(String(p.project_id)) || "" : "";
      if (projName) {
        projectCounts.set(projName, (projectCounts.get(projName) || 0) + 1);
      }
    }

    const buildSmartPairs = (countsMap: Map<string, number>) => {
      const top = Array.from(countsMap.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 8);
      const pairs: Array<{ a: string; b: string; countA: number; countB: number }> = [];
      for (let i = 0; i < top.length; i++) {
        for (let j = i + 1; j < top.length; j++) {
          pairs.push({
            a: top[i][0],
            b: top[j][0],
            countA: top[i][1],
            countB: top[j][1],
          });
          if (pairs.length >= 10) return pairs;
        }
      }
      return pairs;
    };

    const areaPairs = buildSmartPairs(areaCounts);
    const projectPairs = buildSmartPairs(projectCounts);

    return {
      success: true,
      message: "Loaded comparison options",
      data: {
        areas: Array.from(new Set([...areaCounts.keys(), ...areas])),
        projects: Array.from(new Set([...projectCounts.keys(), ...projects])),
        areaPairs,
        projectPairs,
      },
    };
  } catch (error) {
    console.error("[fetchVsComparisonOptionsAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถโหลดข้อมูลเปรียบเทียบได้",
    };
  }
}

/**
 * 2b. Computes live side-by-side DB stats for Area A vs Area B or Project A vs Project B
 * and returns a ready-to-generate VS keyword & real market brief.
 */
export async function buildVsComparisonBriefAction(
  mode: "area" | "project",
  itemA: string,
  itemB: string,
): Promise<
  ActionResponse<{
    keyword: string;
    audience: string;
    summaryText: string;
  }>
> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    const a = itemA.trim();
    const b = itemB.trim();
    if (!a || !b) {
      return { success: false, message: "กรุณาระบุชื่อทั้ง 2 ฝั่งที่ต้องการเปรียบเทียบ" };
    }

    const { getPublicProperties } = await import("@/lib/services/properties");

    const fetchSideStats = async (label: string) => {
      const res = await getPublicProperties({
        ...(mode === "area" ? { area: label } : { q: label }),
        limit: 50,
        includeFacets: false,
      });
      const props = res.properties || [];
      const sales = props
        .map((p: any) => Number(p.price || p.original_price || 0))
        .filter((n: number) => Number.isFinite(n) && n > 0);
      const rents = props
        .map((p: any) => Number(p.rental_price || p.original_rental_price || 0))
        .filter((n: number) => Number.isFinite(n) && n > 0);

      const minSale = sales.length ? Math.min(...sales) : 0;
      const maxSale = sales.length ? Math.max(...sales) : 0;
      const minRent = rents.length ? Math.min(...rents) : 0;
      const maxRent = rents.length ? Math.max(...rents) : 0;

      const fmtM = (v: number) =>
        v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2).replace(/\.?0+$/, "")} ล้านบาท` : `${Math.round(v).toLocaleString()} บาท`;

      const saleText = sales.length
        ? `ราคาขายจริง ${fmtM(minSale)} - ${fmtM(maxSale)} (${sales.length} ยูนิต)`
        : "ยังไม่มีประกาศขายในระบบ";
      const rentText = rents.length
        ? `ค่าเช่าจริง ${Math.round(minRent).toLocaleString()} - ${Math.round(maxRent).toLocaleString()} บาท/เดือน (${rents.length} ยูนิต)`
        : "ยังไม่มีประกาศเช่าในระบบ";

      return `${label}: พบ ${props.length} ยูนิต Active | ${saleText} | ${rentText}`;
    };

    const [statsA, statsB] = await Promise.all([fetchSideStats(a), fetchSideStats(b)]);
    const keyword =
      mode === "area"
        ? `เปรียบเทียบทำเล ${a} vs ${b} 2026: ราคา ค่าเช่า การเดินทาง และความคุ้มค่าในการอยู่อาศัย/ลงทุน`
        : `เปรียบเทียบโครงการ ${a} vs ${b} 2026: เจาะลึกทำเล สเปกห้อง ราคาซื้อ-เช่า และผลตอบแทน`;

    const summaryText = `ข้อมูลเปรียบเทียบจริงจากฐานข้อมูลระบบ:\n- ${statsA}\n- ${statsB}`;
    const audience = `ผู้ซื้อ ผู้เช่า และนักลงทุนที่กำลังลังเลระหว่าง ${a} กับ ${b} | ${summaryText}`;

    return {
      success: true,
      message: "ดึงข้อมูลเปรียบเทียบจริงจากฐานข้อมูลสำเร็จ",
      data: { keyword, audience, summaryText },
    };
  } catch (error) {
    console.error("[buildVsComparisonBriefAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถสร้างข้อมูลเปรียบเทียบได้",
    };
  }
}

/**
 * 3a. 1-Click AI Auto-Fix: Generates 5 high-intent FAQs from existing article title & content.
 */
export async function generateMissingFaqsAction(
  title: string,
  content: string,
  count: number = 5,
): Promise<ActionResponse<Array<{ question: string; answer: string }>>> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    if (!title.trim() && !content.trim()) {
      return { success: false, message: "กรุณากรอกหัวข้อหรือเนื้อหาบทความก่อน" };
    }

    const { generateText } = await import("@/lib/ai/gemini");
    const plainContent = content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 4000);

    const prompt = `คุณคือผู้เชี่ยวชาญ SEO อสังหาริมทรัพย์ไทย
จากบทความเรื่อง: "${title}"
เนื้อหาโดยย่อ: "${plainContent}"

จงสร้างคำถามที่พบบ่อย (FAQ) จำนวน ${count} ข้อ ที่ผู้ซื้อ/ผู้เช่า/นักลงทุนค้นหาจริงบน Google เพื่อติด FAQPage Rich Snippets
- คำถามต้องกระชับ ตรงประเด็น ภาษาไทยธรรมชาติ
- คำตอบชัดเจน 2-3 ประโยค ใช้ข้อมูลจริงจากบทความ (ห้ามแต่งตัวเลขมั่ว)

ตอบกลับเป็น JSON เท่านั้น:
{
  "faqs": [
    { "question": "...", "answer": "..." }
  ]
}`;

    const aiRes = await generateText(prompt, undefined, 0, {
      responseMimeType: "application/json",
      temperature: 0.5,
      maxOutputTokens: 2048,
    });

    const parsed = JSON.parse(aiRes.text);
    const faqs = Array.isArray(parsed?.faqs)
      ? parsed.faqs
          .filter((f: any) => f?.question && f?.answer)
          .map((f: any) => ({
            question: String(f.question).trim(),
            answer: String(f.answer).trim(),
          }))
      : [];

    if (faqs.length === 0) {
      return { success: false, message: "AI ไม่สามารถสร้าง FAQ ได้ กรุณาลองใหม่อีกครั้ง" };
    }

    return {
      success: true,
      message: `สร้าง FAQ สำเร็จ ${faqs.length} ข้อแล้ว!`,
      data: faqs,
    };
  } catch (error) {
    console.error("[generateMissingFaqsAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถสร้าง FAQ ได้",
    };
  }
}

/**
 * 3b. 1-Click AI Auto-Fix: Expands and upgrades an existing article to SEO Rank S
 * (adds missing sections, comparison table, callouts, and deeper insights while preserving existing content).
 */
export async function expandBlogContentToRankSAction(
  title: string,
  content: string,
  missingItems: string[] = [],
): Promise<ActionResponse<string>> {
  try {
    const user = await getCurrentProfile();
    if (!user || !["ADMIN", "AGENT", "MANAGER"].includes(user.role)) {
      return { success: false, message: "Unauthorized" };
    }

    if (!content.trim()) {
      return { success: false, message: "ยังไม่มีเนื้อหาบทความให้ขยาย" };
    }

    const { generateText } = await import("@/lib/ai/gemini");
    const missingStr =
      missingItems.length > 0
        ? `สิ่งที่บทความนี้ยังขาดและต้องเติมให้ครบ:\n- ${missingItems.join("\n- ")}`
        : "เติมเนื้อหาเจาะลึกให้ครบระดับ SEO Rank S";

    const prompt = `คุณคือบรรณาธิการอสังหาริมทรัพย์ระดับ SEO Rank S
บทความเรื่อง: "${title}"
${missingStr}

กฎการอัปเกรดเนื้อหา HTML:
1. คงโครงสร้างรูปภาพ (<img ...>, <figure ...>) และลิงก์เดิม (<a ...>) ไว้ทั้งหมด ห้ามลบทิ้ง
2. ขยายเนื้อหาให้เข้มข้นระดับ 1,800+ คำ แบ่งเป็น 6-7 หัวข้อ <h2> ชัดเจน (ไม่ต้องใส่เลขนำหน้า H2)
3. ต้องมีกล่องสรุปก่อนอ่าน <blockquote class="blog-tldr"><ul>...</ul></blockquote> ไว้บนสุด (3-4 ข้อ)
4. ต้องมีอย่างน้อย 1-2 ตารางเปรียบเทียบ HTML (<table><thead>...</thead><tbody>...</tbody></table>)
5. แทรกกล่อง Callout อย่างน้อย 2 กล่อง: <blockquote class="blog-callout-tip"> และ <blockquote class="blog-callout-warning">
6. ตอบกลับเป็น HTML สะอาดเท่านั้น (ห้ามครอบด้วย \`\`\`html)

เนื้อหาเดิม:
${content}`;

    const aiRes = await generateText(prompt, undefined, 0, {
      temperature: 0.6,
      maxOutputTokens: 10000,
    });

    const cleanedHtml = (aiRes.text || "")
      .replace(/^```html\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    if (!cleanedHtml) {
      return { success: false, message: "AI ไม่สามารถขยายเนื้อหาได้" };
    }

    return {
      success: true,
      message: "อัปเกรดเนื้อหาสู่ระดับ SEO Rank S เรียบร้อยแล้ว!",
      data: cleanedHtml,
    };
  } catch (error) {
    console.error("[expandBlogContentToRankSAction] Error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "ไม่สามารถขยายเนื้อหาได้",
    };
  }
}
