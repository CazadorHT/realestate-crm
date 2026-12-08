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

    // 3) Sync role across all 3 sources of truth using Admin Client
    //    (authorized above via requireAuthContext + validateRoleUpdate):
    //    (a) `profiles.role` (settings/users UI)
    //    (b) `identities_v3.role` (V3 DB source of truth)
    //    (c) Supabase Auth `app_metadata.role` (stateless JWT claim read first by lib/authz.ts)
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

    // Sync identities_v3.role (ignore if row doesn't exist yet)
    const { error: identityErr } = await adminClient
      .from("identities_v3")
      .update({ role: newRole })
      .eq("id", userId);
    if (identityErr) {
      console.error("Update identities_v3 role error:", identityErr);
    }

    // Sync Supabase Auth app_metadata.role so stateless JWT claim reflects the new role
    try {
      const { data: existingAuthUser } = await adminClient.auth.admin.getUserById(userId);
      const mergedAppMeta = {
        ...(existingAuthUser?.user?.app_metadata || {}),
        role: newRole,
      };
      const { error: authErr } = await adminClient.auth.admin.updateUserById(userId, {
        app_metadata: mergedAppMeta,
      });
      if (authErr) {
        console.error("Update auth app_metadata.role error:", authErr);
      }
    } catch (authSyncErr) {
      console.error("Sync auth app_metadata.role failed:", authSyncErr);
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
