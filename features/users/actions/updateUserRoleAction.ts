"use server";

import { revalidatePath } from "next/cache";
import { requireAuthContext } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { ROLE_LABELS, type UserRole } from "@/lib/auth-shared";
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

    // Fetch current target profile + actor display name for clear audit & Telegram alerts
    const [{ data: beforeTarget }, { data: actorProfile }] = await Promise.all([
      adminClient.from("profiles").select("full_name, nickname, role").eq("id", userId).maybeSingle(),
      adminClient.from("profiles").select("full_name, nickname").eq("id", ctx.user.id).maybeSingle(),
    ]);
    const oldRole = (beforeTarget?.role as UserRole | undefined) || null;

    const { data: updatedProfile, error } = await adminClient
      .from("profiles")
      .update({ role: newRole })
      .eq("id", userId)
      .select("id, full_name, nickname, role")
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
    let targetEmail: string | null = null;
    try {
      const { data: existingAuthUser } = await adminClient.auth.admin.getUserById(userId);
      targetEmail = existingAuthUser?.user?.email || null;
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
      metadata: { oldRole, newRole },
    });

    // 🔔 Notify Admins about the role change (human-readable name + old->new role + actor)
    try {
      const { notifyAdminsAction } = await import("@/lib/actions/notifications");
      const formatPerson = (
        fullName?: string | null,
        nickname?: string | null,
        fallback?: string
      ) => {
        const name = fullName?.trim();
        const nick = nickname?.trim();
        if (name && nick && nick.toLowerCase() !== name.toLowerCase()) {
          return `${name} (${nick})`;
        }
        return name || nick || fallback || "Unknown";
      };

      const targetName = formatPerson(
        updatedProfile.full_name,
        updatedProfile.nickname,
        targetEmail || `User #${userId.slice(0, 8)}`
      );
      const emailSuffix =
        targetEmail && targetEmail !== targetName ? ` · ${targetEmail}` : "";
      const actorName = formatPerson(
        actorProfile?.full_name,
        actorProfile?.nickname,
        ctx.user.email || "Admin"
      );
      const oldRoleLabel = oldRole ? `${ROLE_LABELS[oldRole] || oldRole} (${oldRole})` : null;
      const newRoleLabel = `${ROLE_LABELS[newRole] || newRole} (${newRole})`;
      const roleTransition = oldRoleLabel
        ? `${oldRoleLabel} → ${newRoleLabel}`
        : newRoleLabel;

      await notifyAdminsAction({
        type: "SYSTEM",
        title: "เปลี่ยนบทบาทผู้ใช้งาน 🛡️",
        message: `👤 สมาชิก: ${targetName}${emailSuffix}\n🔄 สิทธิ์: ${roleTransition}\n✍️ โดย: ${actorName}`,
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
