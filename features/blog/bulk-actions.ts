"use server";

import { requireAuthContext, assertStaff } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { revalidatePath, revalidateTag } from "next/cache";

export type BulkDeleteResult = {
  success: boolean;
  deletedCount: number;
  message?: string;
};

/**
 * Bulk delete blog posts
 */
export async function bulkDeleteBlogsAction(
  ids: string[]
): Promise<BulkDeleteResult> {
  try {
    const { supabase, user, role } = await requireAuthContext();
    assertStaff(role);

    if (!ids || ids.length === 0) {
      return {
        success: false,
        deletedCount: 0,
        message: "ไม่มีรายการที่เลือก",
      };
    }

    // Use safe user client to respect RLS
    const { error, count } = await supabase
      .from("cms_content_v3")
      .delete({ count: "exact" })
      .eq("content_type", "BLOG")
      .in("id", ids);

    if (error) throw error;

    await logAudit(
      { supabase, user, role },
      {
        action: "blog.bulk_delete",
        entity: "cms_content_v3",
        entityId: ids.join(","),
        metadata: { deletedCount: count },
      }
    );

    revalidateTag("blog", "seconds");
    revalidatePath("/protected/blogs");
    revalidatePath("/blog");
    revalidatePath("/en/blog");
    revalidatePath("/zh/blog");
    revalidatePath("/ru/blog");

    return {
      success: true,
      deletedCount: count ?? ids.length,
      message: `ลบบทความสำเร็จ ${count ?? ids.length} รายการ`,
    };
  } catch (error) {
    console.error("bulkDeleteBlogsAction error:", error);
    return {
      success: false,
      deletedCount: 0,
      message: error instanceof Error ? error.message : "เกิดข้อผิดพลาด",
    };
  }
}
