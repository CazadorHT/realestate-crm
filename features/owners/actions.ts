"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  requireAuthContext,
  assertAuthenticated,
  assertStaff,
  authzFail,
} from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { mapDbError } from "@/lib/db-error";
import { getSystemConfig } from "@/lib/actions/system-config";
import { z } from "zod";
import { encrypt, decrypt, generateBlindIndex } from "@/lib/crypto";
import { redis } from "@/lib/redis";

function invalidateExtensionOwnerCaches() {
  if (!redis) return;
  redis.del("vcc_ext_owner_lookup_v1", "vcc_ext_owner_lookup_v2", "vcc_ext_dedupe_index_v1").catch(() => {});
}

const ownerSchema = z.object({
  full_name: z.string().min(1, "กรุณากรอกชื่อเจ้าของ"),
  phone: z
    .string()
    .refine(
      (val) => !val || /^0[0-9]{8,9}$/.test(val.replace(/[- ]/g, "")),
      "เบอร์โทรศัพท์ไม่ถูกต้อง (ต้องขึ้นต้นด้วย 0 และมี 9-10 หลัก)",
    )
    .nullable()
    .optional(),
  line_id: z.string().nullable().optional(),
  facebook_url: z.string().nullable().optional(),
  other_contact: z.string().nullable().optional(),
  company_name: z.string().nullable().optional(),
  owner_type: z.string().nullable().optional(),
});

const updateOwnerSchema = ownerSchema.partial().extend({
  id: z.string().uuid(),
});

export type CreateOwnerInput = z.infer<typeof ownerSchema>;
export type UpdateOwnerInput = z.infer<typeof updateOwnerSchema>;

import { calculatePropertyCounts } from "./logic";

function mapIdentityRowToOwner(o: any) {
  const social = (o.social_links as Record<string, any>) || {};
  return {
    id: o.id,
    full_name: decrypt(o.display_name) || o.display_name || "Unknown",
    phone: decrypt(o.phone) || o.phone,
    line_id: decrypt(o.line_id) || o.line_id,
    facebook_url: decrypt(social.facebook_url) || social.facebook_url,
    other_contact: decrypt(social.other_contact) || social.other_contact,
    company_name: social.company_name,
    owner_type: social.owner_type,
    created_at: o.created_at,
    updated_at: o.updated_at,
    tenant_id: o.tenant_id,
    created_by: social.created_by,
  };
}

export async function getOwnersAction(
  allBranches = false,
  includeOwnerId?: string | null,
) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    let query = ctx.supabase
      .from("identities_v3")
      .select("id, display_name, phone, line_id, social_links, created_at, updated_at, tenant_id")
      .eq("category", 2)
      .eq("role", "OWNER")
      .order("created_at", { ascending: false })
      .limit(1000);

    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;

    if (!isMultiTenant) {
      // Single-tenant: show all
    } else if (allBranches && ctx.role === "ADMIN") {
      // Admin + allBranches: show all
    } else if (ctx.tenantId && ctx.tenantId !== "ALL") {
      query = query.or(`tenant_id.eq.${ctx.tenantId},tenant_id.is.null`);
    } else if (isMultiTenant && !allBranches) {
      if (config.default_tenant_id) {
        query = query.or(`tenant_id.eq.${config.default_tenant_id},tenant_id.is.null`);
      } else {
        query = query.is("tenant_id", null);
      }
    }

    const { data: owners, error } = await query;

    if (error) {
      console.error("Error fetching owners:", error);
      return [];
    }

    const mapped = (owners ?? []).map(mapIdentityRowToOwner);

    // Ensure a specifically selected/matched owner (e.g. older than limit or from duplicate check) is always included
    if (includeOwnerId && !mapped.some((o) => o.id === includeOwnerId)) {
      const { data: specificOwner } = await ctx.supabase
        .from("identities_v3")
        .select("id, display_name, phone, line_id, social_links, created_at, updated_at, tenant_id")
        .eq("id", includeOwnerId)
        .eq("category", 2)
        .eq("role", "OWNER")
        .maybeSingle();

      if (specificOwner) {
        mapped.unshift(mapIdentityRowToOwner(specificOwner));
      }
    }

    return mapped;
  } catch (err) {
    console.error("getOwnersAction auth error:", err);
    return [];
  }
}

export async function getOwnerByIdAction(id: string) {
  const ctx = await requireAuthContext();
  assertStaff(ctx.role);
  const { data: owner, error } = await ctx.supabase
    .from("identities_v3")
    .select("id, display_name, phone, line_id, social_links, created_at, updated_at, tenant_id")
    .eq("id", id)
    .eq("category", 2)
    .eq("role", "OWNER")
    .single();

  if (error || !owner) {
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";
    throw new Error(mapDbError(error) || (isEn ? "Requested owner not found" : "ไม่พบข้อมูลเจ้าของทรัพย์ที่ต้องการ"));
  }

  const social = (owner.social_links as Record<string, any>) || {};

  return {
    id: owner.id,
    full_name: decrypt(owner.display_name) || owner.display_name || "Unknown",
    phone: decrypt(owner.phone) || owner.phone,
    line_id: decrypt(owner.line_id) || owner.line_id,
    facebook_url: decrypt(social.facebook_url) || social.facebook_url,
    other_contact: decrypt(social.other_contact) || social.other_contact,
    company_name: social.company_name,
    owner_type: social.owner_type,
    created_at: owner.created_at,
    updated_at: owner.updated_at,
    tenant_id: owner.tenant_id,
    created_by: social.created_by,
  };
}

export type OwnerFormValues = {
  full_name: string;
  phone?: string | null;
  line_id?: string | null;
  facebook_url?: string | null;
  other_contact?: string | null;
  created_by?: string | null;
  updated_at?: string | null;
  company_name?: string | null;
  owner_type?: string | null;
};

export async function createOwnerAction(input: CreateOwnerInput) {
  try {
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";

    const validated = ownerSchema.parse(input);
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;
    const isAdminUser = ctx.role === "ADMIN";

    let targetTenantId: string | null = null;
    if (isMultiTenant) {
      if (!isAdminUser && !ctx.tenantId) {
        throw new Error("Tenant context required");
      }
      targetTenantId = ctx.tenantId || null;
    }

    const inputPhoneNormalized = validated.phone?.trim().replace(/[- ]/g, "") || null;
    const inputLineNormalized = validated.line_id?.trim().toLowerCase() || null;
    const inputFbNormalized = validated.facebook_url?.trim().split("?")[0]?.replace(/\/+$/, "").toLowerCase() || null;
    const phoneHash = inputPhoneNormalized ? generateBlindIndex(inputPhoneNormalized) : null;
    const nameHash = validated.full_name?.trim() ? generateBlindIndex(validated.full_name.trim()) : null;

    // 🛡️ O(1) Fast Duplicate Check via Blind Index (Phone)
    if (phoneHash) {
      let dupQuery = ctx.supabase
        .from("identities_v3")
        .select("id, display_name")
        .eq("category", 2)
        .eq("role", "OWNER")
        .eq("social_links->>phone_hash", phoneHash);

      if (targetTenantId) {
        dupQuery = dupQuery.or(`tenant_id.eq.${targetTenantId},tenant_id.is.null`);
      } else {
        dupQuery = dupQuery.is("tenant_id", null);
      }

      const { data: dupOwner } = await dupQuery.maybeSingle();

      const targetDup = Array.isArray(dupOwner)
        ? (dupOwner.length > 0 ? dupOwner[0] : null)
        : dupOwner;

      if (targetDup) {
        const ownerName = decrypt(targetDup.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
        return {
          success: false,
          code: "DUPLICATE",
          message: isEn
            ? `This phone number is already registered in the system (Owner: K. ${ownerName})`
            : `เบอร์โทรศัพท์นี้มีในระบบแล้ว (เจ้าของชื่อ: K. ${ownerName})`,
          duplicateId: targetDup.id,
          duplicateName: ownerName,
        };
      }
    }

    // Secondary check for Phone, LINE ID, and Facebook URL across existing owners
    if (inputPhoneNormalized || inputLineNormalized || inputFbNormalized) {
      let legacyQuery = ctx.supabase
        .from("identities_v3")
        .select("id, display_name, phone, line_id, social_links")
        .eq("category", 2)
        .eq("role", "OWNER")
        .limit(300);

      if (targetTenantId) {
        legacyQuery = legacyQuery.or(`tenant_id.eq.${targetTenantId},tenant_id.is.null`);
      } else {
        legacyQuery = legacyQuery.is("tenant_id", null);
      }

      const { data: legacyOwners } = await legacyQuery;

      if (Array.isArray(legacyOwners)) {
        for (const row of legacyOwners) {
          const decryptedPhone = decrypt(row.phone);
          const decryptedLine = decrypt(row.line_id);
          const socialObj = (row.social_links || {}) as { facebook_url?: string | null };
          const decryptedFb = decrypt(socialObj.facebook_url);

          if (inputPhoneNormalized && decryptedPhone) {
            const dbPhoneNormalized = decryptedPhone.trim().replace(/[- ]/g, "");
            if (dbPhoneNormalized === inputPhoneNormalized) {
              const ownerName = decrypt(row.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
              return {
                success: false,
                code: "DUPLICATE",
                message: isEn
                  ? `This phone number is already registered in the system (Owner: K. ${ownerName})`
                  : `เบอร์โทรศัพท์นี้มีในระบบแล้ว (เจ้าของชื่อ: K. ${ownerName})`,
                duplicateId: row.id,
                duplicateName: ownerName,
              };
            }
          }

          if (inputLineNormalized && decryptedLine) {
            const dbLineNormalized = decryptedLine.trim().toLowerCase();
            if (dbLineNormalized === inputLineNormalized) {
              const ownerName = decrypt(row.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
              return {
                success: false,
                code: "DUPLICATE",
                message: isEn
                  ? `This Line ID is already registered in the system (Owner: K. ${ownerName})`
                  : `Line ID นี้มีในระบบแล้ว (เจ้าของชื่อ: K. ${ownerName})`,
                duplicateId: row.id,
                duplicateName: ownerName,
              };
            }
          }

          if (inputFbNormalized && decryptedFb) {
            const dbFbNormalized = decryptedFb.trim().split("?")[0]?.replace(/\/+$/, "").toLowerCase();
            if (dbFbNormalized && dbFbNormalized === inputFbNormalized) {
              const ownerName = decrypt(row.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
              return {
                success: false,
                code: "DUPLICATE",
                message: isEn
                  ? `This Facebook profile is already registered in the system (Owner: K. ${ownerName})`
                  : `ลิงก์ Facebook นี้มีในระบบแล้ว (เจ้าของชื่อ: K. ${ownerName})`,
                duplicateId: row.id,
                duplicateName: ownerName,
              };
            }
          }
        }
      }
    }

    // 🛡️ Fallback Blind Index check by exact full name when owner has no phone & no LINE ID
    if (!inputPhoneNormalized && !inputLineNormalized && nameHash) {
      let nameDupQuery = ctx.supabase
        .from("identities_v3")
        .select("id, display_name")
        .eq("category", 2)
        .eq("role", "OWNER")
        .eq("social_links->>full_name_hash", nameHash);

      if (targetTenantId) {
        nameDupQuery = nameDupQuery.or(`tenant_id.eq.${targetTenantId},tenant_id.is.null`);
      } else {
        nameDupQuery = nameDupQuery.is("tenant_id", null);
      }

      const { data: nameDupOwner } = await nameDupQuery.maybeSingle();
      const targetNameDup = Array.isArray(nameDupOwner)
        ? (nameDupOwner.length > 0 ? nameDupOwner[0] : null)
        : nameDupOwner;

      if (targetNameDup) {
        const ownerName = decrypt(targetNameDup.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
        return {
          success: false,
          code: "DUPLICATE",
          message: isEn
            ? `This owner name is already registered in the system (Owner: K. ${ownerName})`
            : `ชื่อเจ้าของนี้มีในระบบแล้ว (เจ้าของชื่อ: K. ${ownerName})`,
          duplicateId: targetNameDup.id,
          duplicateName: ownerName,
        };
      }
    }

    const socialLinks = {
      facebook_url: encrypt(validated.facebook_url),
      other_contact: encrypt(validated.other_contact),
      company_name: validated.company_name,
      owner_type: validated.owner_type,
      created_by: ctx.user.id,
      full_name_hash: generateBlindIndex(validated.full_name),
      phone_hash: phoneHash || generateBlindIndex(validated.phone),
    };

    const { data: owner, error } = await ctx.supabase
      .from("identities_v3")
      .insert({
        display_name: encrypt(validated.full_name) || "Unknown",
        phone: encrypt(validated.phone),
        line_id: encrypt(validated.line_id),
        category: 2,
        role: "OWNER",
        social_links: socialLinks,
        tenant_id: targetTenantId,
        updated_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (error || !owner) throw error;

    await logAudit(ctx, {
      action: "owner.create",
      entity: "identities_v3",
      entityId: owner.id,
      metadata: {},
    });

    invalidateExtensionOwnerCaches();
    revalidatePath("/protected/owners");
    return {
      success: true,
      message: isEn ? "Owner added successfully" : "เพิ่มเจ้าของสำเร็จ",
      id: owner.id,
    };
  } catch (err: unknown) {
    if ((err as any)?.name === "AuthzError" || (err as any)?.code === "AUTHZ_ERROR") return authzFail(err);
    console.error("createOwnerAction error:", err);
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";
    return {
      success: false,
      message: err instanceof z.ZodError 
        ? err.issues[0].message 
        : mapDbError(err) || (isEn ? "Failed to create owner" : "ไม่สามารถสร้างข้อมูลเจ้าของทรัพย์ได้"),
    };
  }
}

export async function updateOwnerAction(id: string, input: CreateOwnerInput) {
  try {
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";

    const validated = ownerSchema.parse(input);
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;
    const isAdminUser = ctx.role === "ADMIN";

    // Non-admins must have a valid tenantId in multi-tenant mode
    if (!isAdminUser && isMultiTenant && !ctx.tenantId) {
      throw new Error("Tenant context required");
    }

    const { data: existing, error: findError } = await ctx.supabase
      .from("identities_v3")
      .select("id, tenant_id, social_links")
      .eq("id", id)
      .eq("category", 2)
      .eq("role", "OWNER")
      .single();

    if (findError || !existing) {
      return { success: false, message: isEn ? "Requested owner not found" : "ไม่พบข้อมูลเจ้าของทรัพย์ที่ต้องการ" };
    }

    if (isMultiTenant && existing.tenant_id && ctx.tenantId && existing.tenant_id !== ctx.tenantId && !isAdminUser) {
      return { success: false, message: isEn ? "You do not have permission to edit records from other branches" : "คุณไม่มีสิทธิ์แก้ไขข้อมูลของสาขาอื่น" };
    }

    const existingSocial = (existing.social_links as Record<string, any>) || {};
    const canBypassOwnership = ctx.role === "ADMIN" || ctx.role === "MANAGER";
    const isOwner = existingSocial.created_by === ctx.user.id;

    if (!isOwner && !canBypassOwnership) {
      let creatorName = isEn ? "Unknown creator" : "ไม่ทราบชื่อผู้สร้าง";
      if (existingSocial.created_by) {
        const { data: creator } = await ctx.supabase
          .from("identities_v3")
          .select("display_name")
          .eq("id", existingSocial.created_by)
          .maybeSingle();
        if (creator?.display_name) {
          creatorName = decrypt(creator.display_name) || creator.display_name;
        }
      }
      return {
        success: false,
        message: isEn
          ? `You do not have permission to edit another user's owner (Managed by ${creatorName})`
          : `คุณไม่มีสิทธิ์แก้ไขข้อมูลเจ้าของทรัพย์สินของผู้อื่น (สิทธิ์การจัดการเป็นของ ${creatorName})`,
      };
    }
    const socialLinks = {
      ...existingSocial,
      facebook_url: encrypt(validated.facebook_url),
      other_contact: encrypt(validated.other_contact),
      company_name: validated.company_name,
      owner_type: validated.owner_type,
      full_name_hash: generateBlindIndex(validated.full_name),
      phone_hash: generateBlindIndex(validated.phone),
    };

    let updateQuery = ctx.supabase
      .from("identities_v3")
      .update({
        display_name: encrypt(validated.full_name) || "Unknown",
        phone: encrypt(validated.phone),
        line_id: encrypt(validated.line_id),
        social_links: socialLinks,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (isMultiTenant && !isAdminUser && ctx.tenantId) {
      updateQuery = updateQuery.eq("tenant_id", ctx.tenantId);
    }

    const { error } = await updateQuery;

    if (error) throw error;

    await logAudit(ctx, {
      action: "owner.update",
      entity: "identities_v3",
      entityId: id,
      metadata: {},
    });

    invalidateExtensionOwnerCaches();
    revalidatePath("/protected/owners");
    revalidatePath("/protected/properties");
    return { success: true, message: isEn ? "Owner updated successfully" : "บันทึกข้อมูลสำเร็จ" };
  } catch (err: unknown) {
    if ((err as any)?.name === "AuthzError" || (err as any)?.code === "AUTHZ_ERROR") return authzFail(err);
    console.error("updateOwnerAction error:", err);
    return { 
      success: false, 
      message: err instanceof z.ZodError 
        ? err.issues[0].message 
        : mapDbError(err) 
    };
  }
}

export async function deleteOwnerAction(id: string) {
  try {
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";

    const ctx = await requireAuthContext();
    assertStaff(ctx.role);
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;
    const isAdminUser = ctx.role === "ADMIN";

    // Non-admins must have a valid tenantId in multi-tenant mode
    if (!isAdminUser && isMultiTenant && !ctx.tenantId) {
      throw new Error("Tenant context required");
    }

    const { data: existing, error: findError } = await ctx.supabase
      .from("identities_v3")
      .select("id, tenant_id, social_links")
      .eq("id", id)
      .eq("category", 2)
      .eq("role", "OWNER")
      .single();

    if (findError || !existing) {
      return { success: false, message: isEn ? "Requested owner not found" : "ไม่พบข้อมูลเจ้าของทรัพย์ที่ต้องการ" };
    }

    if (isMultiTenant && existing.tenant_id && ctx.tenantId && existing.tenant_id !== ctx.tenantId && !isAdminUser) {
      return { success: false, message: isEn ? "You do not have permission to delete records from other branches" : "คุณไม่มีสิทธิ์ลบข้อมูลของสาขาอื่น" };
    }

    const existingSocial = (existing.social_links as Record<string, any>) || {};
    const canBypassOwnership = ctx.role === "ADMIN" || ctx.role === "MANAGER";
    const isOwner = existingSocial.created_by === ctx.user.id;

    if (!isOwner && !canBypassOwnership) {
      let creatorName = isEn ? "Unknown creator" : "ไม่ทราบชื่อผู้สร้าง";
      if (existingSocial.created_by) {
        const { data: creator } = await ctx.supabase
          .from("identities_v3")
          .select("display_name")
          .eq("id", existingSocial.created_by)
          .maybeSingle();
        if (creator?.display_name) {
          creatorName = decrypt(creator.display_name) || creator.display_name;
        }
      }
      return {
        success: false,
        message: isEn
          ? `You do not have permission to delete another user's owner (Managed by ${creatorName})`
          : `คุณไม่มีสิทธิ์ลบข้อมูลเจ้าของทรัพย์สินของผู้อื่น (สิทธิ์การจัดการเป็นของ ${creatorName})`,
      };
    }

    const { count, error: countErr } = await ctx.supabase
      .from("properties_core")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", id);

    if (countErr) throw countErr;
    if (count && count > 0) {
      return { 
        success: false, 
        message: isEn
          ? `Cannot delete this owner because there are ${count} properties attached. Please reassign or delete the properties first.`
          : `ไม่สามารถลบเจ้าของท่านนี้ได้ เนื่องจากยังมีทรัพย์สินอีก ${count} รายการที่ผูกพันอยู่ กรุณาลบหรือย้ายเจ้าของทรัพย์สินก่อนดำเนินการ` 
      };
    }

    const adminClient = createAdminClient();

    // 1. Delete tenant memberships first to avoid foreign key violation
    const { error: memberDeleteError } = await adminClient
      .from("tenant_members_v3")
      .delete()
      .eq("identity_id", id);

    if (memberDeleteError) throw memberDeleteError;

    // 2. Delete the owner identity
    let deleteQuery = adminClient
      .from("identities_v3")
      .delete()
      .eq("id", id);

    if (isMultiTenant && !isAdminUser && ctx.tenantId) {
      deleteQuery = deleteQuery.eq("tenant_id", ctx.tenantId);
    }

    const { error } = await deleteQuery;

    if (error) throw error;

    await logAudit(ctx, {
      action: "owner.delete",
      entity: "identities_v3",
      entityId: id,
      metadata: {},
    });

    invalidateExtensionOwnerCaches();
    revalidatePath("/protected/owners");
    revalidatePath("/protected/properties");
    return { success: true, message: isEn ? "Owner deleted successfully" : "ลบเจ้าของสำเร็จ" };
  } catch (err: unknown) {
    if ((err as any)?.name === "AuthzError" || (err as any)?.code === "AUTHZ_ERROR") return authzFail(err);
    return { success: false, message: mapDbError(err) };
  }
}


export async function getOwnersWithPropertyCountAction() {
  const ctx = await requireAuthContext();
  assertStaff(ctx.role);

  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  let query = ctx.supabase
    .from("identities_v3")
    .select("id, display_name, phone, line_id, social_links, created_at, updated_at, tenant_id")
    .eq("category", 2)
    .eq("role", "OWNER")
    .order("created_at", { ascending: false });
    
  if (isMultiTenant && ctx.tenantId && ctx.tenantId !== "ALL") {
    query = query.or(`tenant_id.eq.${ctx.tenantId},tenant_id.is.null`);
  }

  const { data: ownersRaw, error: ownersError } = await query;

  if (ownersError || !ownersRaw) {
    console.error("Error fetching owners:", ownersError);
    return [];
  }

  let countsQuery = ctx.supabase
    .from("properties_core")
    .select("owner_id");

  if (isMultiTenant && ctx.tenantId && ctx.tenantId !== "ALL") {
    countsQuery = countsQuery.eq("tenant_id", ctx.tenantId);
  }

  const { data: propertyCounts, error: countsError } = await countsQuery;

  const decryptedOwners = ownersRaw.map((o: any) => {
    const social = (o.social_links as Record<string, any>) || {};
    return {
      id: o.id,
      full_name: decrypt(o.display_name) || o.display_name || "Unknown",
      phone: decrypt(o.phone) || o.phone,
      line_id: decrypt(o.line_id) || o.line_id,
      facebook_url: decrypt(social.facebook_url) || social.facebook_url,
      other_contact: decrypt(social.other_contact) || social.other_contact,
      company_name: social.company_name,
      owner_type: social.owner_type,
      created_at: o.created_at,
      updated_at: o.updated_at,
      tenant_id: o.tenant_id,
      created_by: social.created_by,
    };
  });

  if (countsError) {
    console.error("Error fetching property counts:", countsError);
    return decryptedOwners.map((o) => ({
      ...o,
      property_count: 0,
    }));
  }

  return calculatePropertyCounts(decryptedOwners, propertyCounts ?? []);
}

export async function checkOwnerDuplicateAction(phone?: string | null, lineId?: string | null) {
  try {
    const ctx = await requireAuthContext();
    assertStaff(ctx.role);

    const inputPhoneNormalized = phone ? phone.trim().replace(/[- ]/g, "") : null;
    const inputLineNormalized = lineId ? lineId.trim().toLowerCase() : null;

    if (!inputPhoneNormalized && !inputLineNormalized) {
      return { success: true, isDuplicate: false };
    }

    let targetTenantId = ctx.tenantId;
    if (!targetTenantId) {
      const config = await getSystemConfig();
      targetTenantId = config.default_tenant_id ?? undefined;
    }

    let query = ctx.supabase
      .from("identities_v3")
      .select("id, display_name, phone, line_id")
      .eq("category", 2)
      .eq("role", "OWNER");

    if (targetTenantId) {
      query = query.or(`tenant_id.eq.${targetTenantId},tenant_id.is.null`);
    } else {
      query = query.is("tenant_id", null);
    }

    const { data: existingOwners } = await query;

    if (existingOwners) {
      for (const row of existingOwners) {
        const decryptedPhone = decrypt(row.phone);
        const decryptedLine = decrypt(row.line_id);

        if (inputPhoneNormalized && decryptedPhone) {
          const dbPhoneNormalized = decryptedPhone.trim().replace(/[- ]/g, "");
          if (dbPhoneNormalized === inputPhoneNormalized) {
            const cookieStore = await cookies();
            const isEn = (cookieStore.get("language")?.value || "th") === "en";
            const ownerName = decrypt(row.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
            return {
              success: true,
              isDuplicate: true,
              type: "phone",
              ownerName,
              ownerId: row.id,
            };
          }
        }

        if (inputLineNormalized && decryptedLine) {
          const dbLineNormalized = decryptedLine.trim().toLowerCase();
          if (dbLineNormalized === inputLineNormalized) {
            const cookieStore = await cookies();
            const isEn = (cookieStore.get("language")?.value || "th") === "en";
            const ownerName = decrypt(row.display_name) || (isEn ? "Unknown" : "ไม่ทราบชื่อ");
            return {
              success: true,
              isDuplicate: true,
              type: "line",
              ownerName,
              ownerId: row.id,
            };
          }
        }
      }
    }

    return { success: true, isDuplicate: false };
  } catch (err) {
    console.error("checkOwnerDuplicateAction error:", err);
    const cookieStore = await cookies();
    const isEn = (cookieStore.get("language")?.value || "th") === "en";
    return { success: false, error: isEn ? "Error checking duplicates" : "เกิดข้อผิดพลาดในการตรวจสอบข้อมูลซ้ำ" };
  }
}

