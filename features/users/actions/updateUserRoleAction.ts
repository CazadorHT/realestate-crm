"use server";

import { revalidatePath } from "next/cache";
import { requireAuthContext } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { type UserRole } from "@/lib/auth-shared";
import { logAudit } from "@/lib/audit";
import { validateRoleUpdate } from "../utils";

export type UpdateUserRoleResult = {
  success: boolean;
  message?: string;
};


/**
 * อัปเดตบทบาทของผู้ใช้ (ADMIN <-> AGENT)
 */
export async function updateUserRoleAction(
  userId: string,
  newRole: UserRole
): Promise<UpdateUserRoleResult> {
  try {
    const ctx = await requireAuthContext();

    const validation = validateRoleUpdate(ctx.user.id, userId, ctx.role);
    if (!validation.success) return validation;

    // 3) Update role using Admin Client (authorized above via requireAuthContext + validateRoleUpdate)
    //    because `profiles` UPDATE RLS only allows updating own row (`id = auth.uid()`),
    //    which otherwise silently updates 0 rows with error=null.
    const adminClient = createAdminClient();
    const { data: updatedProfile, error } = await adminClient
      .from("profiles")
      .update({ role: newRole })
      .eq("id", userId)
      .select("id, role")
      .single();

    if (error || !updatedProfile) {
      console.error("Update role error:", error);
      return { success: false, message: "เกิดข้อผิดพลาดในการอัปเดตบทบาท" };
    }

    await logAudit(ctx, {
      action: "user.role.update",
      entity: "profiles",
      entityId: userId,
      metadata: { newRole },
    });

    // 🔔 Notify Admins about the role change
    try {
      const { notifyAdminsAction } = await import("@/lib/actions/notifications");
      await notifyAdminsAction({
        type: "SYSTEM",
        title: "มีการเปลี่ยนสิทธิ์ผู้ใช้งาน 🛡️",
        message: `ผู้ใช้ ID: ${userId} ถูกเปลี่ยนบทบาทเป็น ${newRole}`,
        link: "/protected/settings/users",
      });
    } catch (notifyErr) {
      console.error("Failed to notify admins of role change:", notifyErr);
    }

    revalidatePath("/protected/settings/users");
    return { success: true };
  } catch (err) {
    return { success: false, message: "Unauthorized" };
  }
}
