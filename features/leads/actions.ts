// actions leads
"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { invalidateDashboardMetricsCache } from "@/features/dashboard/queries/stats";
import { invalidateExecutiveAISummaryCache } from "@/features/dashboard/queries/executive-ai-summary-action";
import { createSafeAction } from "@/lib/actions/safe-action";
import { leadFormSchema, leadActivitySchema } from "./types";
import type {
  LeadInsert,
  LeadUpdate,
  LeadActivityInsert,
} from "./types";
import { generateLeadSummary } from "./services/ai-lead-service";
import { z } from "zod";
import { getCoverImage } from "@/lib/property-hardened-utils";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import type { PropertyAddressV3, PropertyPricingV3 } from "@/features/properties/types/v3";
import { logAudit } from "@/lib/audit";
import { UserRole, requireAuthContext, assertAdminOrManager } from "@/lib/authz";
import { mapDbError } from "@/lib/db-error";
import { 
  LISTING_TYPE_DB_VALUE, 
  PROPERTY_TYPE_DB_VALUE, 
  PROPERTY_STATUS_DB_VALUE,
  ListingType as ListingTypeLegacy,
  PropertyType as PropertyTypeLegacy,
  PropertyStatus as PropertyStatusLegacy,
  getStatusFromDb,
  getPropertyTypeFromDb,
  getListingTypeFromDb
} from "@/features/properties/labels";
import { encrypt, decrypt } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const createLeadAction = createSafeAction(
  leadFormSchema,
  async (data, { supabase, userId, tenantId }) => {
    const adminClient = createAdminClient();

    // Resolve target tenant ID for the lead in case we are in the "ALL" (null) context
    let targetTenantId = tenantId;
    if (!targetTenantId) {
      const { data: firstMember } = await supabase
        .from("tenant_members_v3")
        .select("tenant_id")
        .eq("identity_id", userId)
        .limit(1)
        .maybeSingle();
      
      if (firstMember?.tenant_id) {
        targetTenantId = firstMember.tenant_id;
      } else {
        const { default_tenant_id } = await (await import("@/lib/actions/system-config")).getSystemConfig();
        if (default_tenant_id) {
          targetTenantId = default_tenant_id;
        } else {
          // Ultimate fallback: get the first tenant in the system using Admin Client to bypass RLS limits
          const { data: firstTenant } = await adminClient
            .from("tenants_v3")
            .select("id")
            .limit(1)
            .maybeSingle();
          if (firstTenant?.id) {
            targetTenantId = firstTenant.id;
          }
        }
      }
    }

    // 1. Create Identity for the Lead
    const { data: identity, error: identityErr } = await supabase
      .from("identities_v3")
      .insert({
        display_name: encrypt(data.full_name) || "Unknown Lead",
        email: data.email ? encrypt(data.email) : null,
        phone: data.phone ? encrypt(data.phone) : null,
        line_id: data.line_id ? encrypt(data.line_id) : null,
        social_links: {
          wechat_id: data.wechat_id ? encrypt(data.wechat_id) : null,
          whatsapp: data.whatsapp ? encrypt(data.whatsapp) : null,
        },
        role: "LEAD",
        tenant_id: targetTenantId,
        updated_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (identityErr || !identity) {
      console.error("Create identity error:", identityErr);
      throw new Error(mapDbError(identityErr));
    }

    // 2. Store encrypted full name in secrets using Admin Client to bypass RLS
    const { error: secretErr } = await adminClient
      .from("identity_secrets_v3")
      .insert({
        identity_id: identity.id,
        full_name_encrypted: encrypt(data.full_name),
        updated_at: new Date().toISOString(),
      });

    if (secretErr) {
      console.error("Create identity secret error:", secretErr);
      // Non-blocking but should be logged
    }

    const prefs = {
      note: data.note || null,
      lead_type: data.lead_type || null,
      nationality: data.nationality || null,
      is_foreigner: !!data.is_foreigner,
      id_card: data.id_card || null,
      passport: data.passport || null,
      property_types: data.preferred_property_types || null,
      min_bathrooms: data.min_bathrooms !== null && data.min_bathrooms !== undefined ? Number(data.min_bathrooms) : null,
      min_size: data.min_size_sqm !== null && data.min_size_sqm !== undefined ? Number(data.min_size_sqm) : null,
      max_size: data.max_size_sqm !== null && data.max_size_sqm !== undefined ? Number(data.max_size_sqm) : null,
      occupants: data.num_occupants !== null && data.num_occupants !== undefined ? Number(data.num_occupants) : null,
      lease_months: data.lease_months !== null && data.lease_months !== undefined && Number(data.lease_months) > 0 ? Number(data.lease_months) : null,
      has_pets: !!data.has_pets,
      need_company: !!data.need_company_registration,
      allow_airbnb: !!data.allow_airbnb,
      property_id: data.property_id || null,
      locations: data.preferred_locations || null,
      budget_min: data.budget_min !== null && data.budget_min !== undefined ? Number(data.budget_min) : null,
      budget_max: data.budget_max !== null && data.budget_max !== undefined ? Number(data.budget_max) : null,
      min_bedrooms: data.min_bedrooms !== null && data.min_bedrooms !== undefined ? Number(data.min_bedrooms) : null,
    };

    // 4. Create the Lead record
    const payload: LeadInsert = {
      identity_id: identity.id,
      tenant_id: targetTenantId,
      source: data.source || "DIRECT",
      stage: data.stage || "NEW",
      status: "ACTIVE",
      assigned_to: data.assigned_to || userId,
      budget_min: data.budget_min !== null && data.budget_min !== undefined ? Number(data.budget_min) : null,
      budget_max: data.budget_max !== null && data.budget_max !== undefined ? Number(data.budget_max) : null,
      min_bedrooms: data.min_bedrooms !== null && data.min_bedrooms !== undefined ? Number(data.min_bedrooms) : null,
      preferred_locations: data.preferred_locations ?? null,
      utm_data: {
        preferences: prefs
      },
      updated_at: new Date().toISOString(),
    };

    const { data: lead, error } = await supabase
      .from("crm_leads_v3")
      .insert(payload)
      .select("id")
      .single();

    if (error) {
      console.error("Create lead error:", error);
      throw new Error(mapDbError(error));
    }

    revalidatePath("/protected/leads");
    revalidateTag("dashboard-stats", "seconds");
    invalidateDashboardMetricsCache();
    invalidateExecutiveAISummaryCache();
    const { invalidateActiveLeadsMatchCache, notifyMatchingPropertiesForNewLead } = await import("@/lib/services/property-lead-alert");
    await invalidateActiveLeadsMatchCache(targetTenantId);
    try {
      after(async () => {
        await notifyMatchingPropertiesForNewLead({
          leadId: lead.id,
          tenantId: targetTenantId,
        }).catch((e) => console.warn("New-Lead TG match skip:", e?.message || e));
      });
    } catch {
      // Safely ignored outside a Next.js HTTP request scope (e.g. unit tests)
    }
    revalidateTag("dashboard-charts", "seconds");
    revalidateTag("dashboard-performance", "seconds");

    // 🤖 Trigger AI Smart Match Infrastructure
    const { inngest } = await import("@/lib/inngest/client");
    await inngest.send({
      name: "lead.created",
      data: { leadId: lead.id, tenantId: targetTenantId },
    }).catch(e => console.warn("Inngest lead.created skip:", e.message));

    // 🔔 Notify Admins about the new lead
    try {
      const { notifyAdminsAction } = await import("@/lib/actions/notifications");
      await notifyAdminsAction({
        type: "SYSTEM",
        title: "มีลีดใหม่สนใจทรัพย์! 🆕",
        message: `ลีดใหม่: ${data.full_name} สนใจโครงการในพื้นที่ ${data.preferred_locations || "ทั่วไป"}`,
        link: `/protected/leads/${lead.id}`,
      });
    } catch (notifyErr) {
      console.error("Failed to notify admins of new lead:", notifyErr);
    }

    return { leadId: lead.id };
  },
);

export const updateLeadAction = createSafeAction(
  leadFormSchema.extend({ id: z.string().uuid() }),
  async (data, { supabase, userId, tenantId, role }) => {
    const { id, ...updateData } = data;

    // 1. Get current identity ID, tenant ID, and utm_data from the lead
    const { data: leadRef, error: leadRefErr } = await supabase
      .from("crm_leads_v3")
      .select("identity_id, tenant_id, utm_data, assigned_to")
      .eq("id", id)
      .single();

    if (leadRefErr || !leadRef) throw new Error("ไม่พบข้อมูลลีด");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = leadRef.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์แก้ไขลีดของผู้อื่น");
    }

    // Security check: Verify tenant membership if not admin
    if (role !== "ADMIN" && leadRef.tenant_id) {
      if (tenantId !== leadRef.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", leadRef.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
        }
      }
    }

    // 2. Update Identity info
    const { error: identityErr } = await supabase
      .from("identities_v3")
      .update({
        display_name: encrypt(updateData.full_name) || "Unknown Lead",
        email: updateData.email ? encrypt(updateData.email) : null,
        phone: updateData.phone ? encrypt(updateData.phone) : null,
        line_id: updateData.line_id ? encrypt(updateData.line_id) : null,
        social_links: {
          wechat_id: updateData.wechat_id ? encrypt(updateData.wechat_id) : null,
          whatsapp: updateData.whatsapp ? encrypt(updateData.whatsapp) : null,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", leadRef.identity_id);

    if (identityErr) throw new Error(mapDbError(identityErr));

    // Update secret name using Admin Client
    const adminClient = createAdminClient();
    const { error: secretErr } = await adminClient
      .from("identity_secrets_v3")
      .upsert({
        identity_id: leadRef.identity_id,
        full_name_encrypted: encrypt(updateData.full_name),
        updated_at: new Date().toISOString(),
      }, { onConflict: "identity_id" });

    if (secretErr) {
      console.error("Update identity secret error:", secretErr);
    }

    const currentUtmData = (leadRef.utm_data as Record<string, any>) || {};
    const newPrefs = {
      note: updateData.note || null,
      lead_type: updateData.lead_type || null,
      nationality: updateData.nationality || null,
      is_foreigner: !!updateData.is_foreigner,
      id_card: updateData.id_card || null,
      passport: updateData.passport || null,
      property_types: updateData.preferred_property_types || null,
      min_bathrooms: updateData.min_bathrooms !== null && updateData.min_bathrooms !== undefined ? Number(updateData.min_bathrooms) : null,
      min_size: updateData.min_size_sqm !== null && updateData.min_size_sqm !== undefined ? Number(updateData.min_size_sqm) : null,
      max_size: updateData.max_size_sqm !== null && updateData.max_size_sqm !== undefined ? Number(updateData.max_size_sqm) : null,
      occupants: updateData.num_occupants !== null && updateData.num_occupants !== undefined ? Number(updateData.num_occupants) : null,
      lease_months: updateData.lease_months !== null && updateData.lease_months !== undefined && Number(updateData.lease_months) > 0 ? Number(updateData.lease_months) : null,
      has_pets: !!updateData.has_pets,
      need_company: !!updateData.need_company_registration,
      allow_airbnb: !!updateData.allow_airbnb,
      property_id: updateData.property_id || null,
      locations: updateData.preferred_locations || null,
      budget_min: updateData.budget_min !== null && updateData.budget_min !== undefined ? Number(updateData.budget_min) : null,
      budget_max: updateData.budget_max !== null && updateData.budget_max !== undefined ? Number(updateData.budget_max) : null,
      min_bedrooms: updateData.min_bedrooms !== null && updateData.min_bedrooms !== undefined ? Number(updateData.min_bedrooms) : null,
    };

    // 3. Update Lead business info
    const payload: LeadUpdate = {
      source: updateData.source || undefined,
      stage: updateData.stage || undefined,
      assigned_to: updateData.assigned_to || null,
      budget_min: updateData.budget_min !== null && updateData.budget_min !== undefined ? Number(updateData.budget_min) : null,
      budget_max: updateData.budget_max !== null && updateData.budget_max !== undefined ? Number(updateData.budget_max) : null,
      min_bedrooms: updateData.min_bedrooms !== null && updateData.min_bedrooms !== undefined ? Number(updateData.min_bedrooms) : null,
      preferred_locations: updateData.preferred_locations ?? null,
      utm_data: {
        ...currentUtmData,
        preferences: newPrefs
      },
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from("crm_leads_v3")
      .update(payload)
      .eq("id", id);

    if (error) {
      console.error("Update lead error:", error);
      throw new Error(mapDbError(error));
    }

    revalidatePath("/protected/leads");
    revalidatePath(`/protected/leads/${id}`);
    revalidateTag("dashboard-stats", "seconds");
    invalidateDashboardMetricsCache();
    invalidateExecutiveAISummaryCache();
    const { invalidateActiveLeadsMatchCache } = await import("@/lib/services/property-lead-alert");
    await invalidateActiveLeadsMatchCache(leadRef.tenant_id || tenantId);
    return { id };
  },
);

export const deleteLeadAction = createSafeAction(
  z.object({ id: z.string().uuid() }),
  async ({ id }, { supabase, tenantId, userId, role }) => {
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("tenant_id, assigned_to")
      .eq("id", id)
      .single();

    if (leadErr || !lead) throw new Error("ไม่พบข้อมูลลีด");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์ลบลีดของผู้อื่น");
    }

    if (role !== "ADMIN" && lead.tenant_id) {
      if (tenantId !== lead.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", lead.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์ลบข้อมูลของสาขานี้");
        }
      }
    }

    const { error } = await supabase
      .from("crm_leads_v3")
      .delete()
      .eq("id", id);

    if (error) throw new Error(mapDbError(error));

    revalidatePath("/protected/leads");
    revalidateTag("dashboard-stats", "seconds");
    invalidateDashboardMetricsCache();
    invalidateExecutiveAISummaryCache();
    const { invalidateActiveLeadsMatchCache } = await import("@/lib/services/property-lead-alert");
    await invalidateActiveLeadsMatchCache(lead.tenant_id || tenantId);
    revalidateTag("dashboard-charts", "seconds");
    revalidateTag("dashboard-performance", "seconds");
    return { success: true };
  },
);

export const createLeadActivityAction = createSafeAction(
  z.object({
    leadId: z.string().uuid(),
    values: leadActivitySchema,
  }),
  async ({ leadId, values }, { supabase, userId, tenantId, role }) => {
    // Verify lead exists and user has access
    // Verify lead exists and check ownership
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("tenant_id, assigned_to")
      .eq("id", leadId)
      .single();

    if (leadErr || !lead)
      throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์จัดการกิจกรรมของลีดผู้อื่น");
    }

    const leadTenantId = lead.tenant_id;
    if (role !== "ADMIN" && leadTenantId) {
      if (tenantId !== leadTenantId) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", leadTenantId)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงข้อมูลของสาขานี้");
        }
      }
    }

    const payload: LeadActivityInsert = {
      target_id: leadId,
      target_entity: "leads",
      activity_type: values.activity_type,
      description: values.note.trim(),
      actor_id: userId,
      tenant_id: leadTenantId || tenantId,
      metadata: values.property_id ? { property_id: values.property_id } : null,
      created_at: new Date().toISOString(),
    };

    const { error } = await supabase.from("activity_timeline_v3").insert(payload);
    if (error) throw new Error(mapDbError(error));

    revalidatePath(`/protected/leads/${leadId}`);
    return { success: true };
  },
);

export const updateLeadActivityAction = createSafeAction(
  z.object({
    activityId: z.string().uuid(),
    leadId: z.string().uuid(),
    values: leadActivitySchema,
  }),
  async ({ activityId, leadId, values }, { supabase, tenantId, userId, role }) => {
    // Security check for lead ownership
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("tenant_id, assigned_to")
      .eq("id", leadId)
      .single();

    if (leadErr || !lead)
      throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์จัดการกิจกรรมของลีดผู้อื่น");
    }

    if (role !== "ADMIN" && lead.tenant_id) {
      if (tenantId !== lead.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", lead.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
        }
      }
    }

    const { error } = await supabase
      .from("activity_timeline_v3")
      .update({
        activity_type: values.activity_type,
        description: values.note.trim(),
        metadata: values.property_id ? { property_id: values.property_id } : null,
      })
      .eq("id", activityId)
      .eq("target_id", leadId);

    if (error) throw new Error(mapDbError(error));

    revalidatePath(`/protected/leads/${leadId}`);
    return { success: true };
  },
);

export const deleteLeadActivityAction = createSafeAction(
  z.object({
    activityId: z.string().uuid(),
    leadId: z.string().uuid(),
  }),
  async ({ activityId, leadId }, { supabase, tenantId, userId, role }) => {
    // Security check for lead ownership
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("tenant_id, assigned_to")
      .eq("id", leadId)
      .single();

    if (leadErr || !lead)
      throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์จัดการกิจกรรมของลีดผู้อื่น");
    }

    if (role !== "ADMIN" && lead.tenant_id) {
      if (tenantId !== lead.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", lead.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
        }
      }
    }

    const { error } = await supabase
      .from("activity_timeline_v3")
      .delete()
      .eq("id", activityId)
      .eq("target_id", leadId);

    if (error) throw new Error(mapDbError(error));

    revalidatePath(`/protected/leads/${leadId}`);
    return { success: true };
  },
);

export const updateLeadStageAction = createSafeAction(
  z.object({
    id: z.string().uuid(),
    stage: z.string(),
  }),
  async ({ id, stage }, { supabase, tenantId, userId, role }) => {
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("tenant_id, assigned_to")
      .eq("id", id)
      .single();

    if (leadErr || !lead) throw new Error("ไม่พบข้อมูลลีด");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์แก้ไขลีดของผู้อื่น");
    }

    if (role !== "ADMIN" && lead.tenant_id) {
      if (tenantId !== lead.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", lead.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
        }
      }
    }

    let query = supabase
      .from("crm_leads_v3")
      .update({
        stage: stage,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (role !== "ADMIN" && tenantId) {
      query = query.eq("tenant_id", tenantId);
    }

    const { error } = await query;

    if (error) throw new Error(mapDbError(error));

    revalidatePath("/protected/leads");
    revalidateTag("dashboard-stats", "seconds");
    invalidateDashboardMetricsCache();
    invalidateExecutiveAISummaryCache();
    return { success: true };
  },
);

export const searchPropertiesAction = createSafeAction(
  z.object({
    q: z.string().optional(),
    listing_type: z.string().optional(),
    property_type: z.string().optional(),
    popular_area: z.string().optional(),
    province: z.string().optional(),
    bedrooms: z.string().optional(),
    bathrooms: z.string().optional(),
    unit_layout: z.string().optional(),
    lease_term: z.string().optional(),
    age_days: z.string().optional(),
    min_price: z.number().optional(),
    max_price: z.number().optional(),
    min_size: z.number().optional(),
    max_size: z.number().optional(),
    transit_station: z.string().optional(),
    near_train: z.boolean().optional(),
    pet_friendly: z.boolean().optional(),
    fully_furnished: z.boolean().optional(),
    is_foreigner: z.boolean().optional(),
    is_investment: z.boolean().optional(),
    is_hot_deal: z.boolean().optional(),
    allow_airbnb: z.boolean().optional(),
    is_cbd: z.boolean().optional(),
    is_new: z.boolean().optional(),
    allow_short_term: z.boolean().optional(),
    sort: z.string().optional(),
    page: z.number().optional().default(1),
    pageSize: z.number().optional().default(30),
    status: z.union([z.string(), z.array(z.string())]).optional(),
    tenantId: z.string().uuid().optional(),
  }),
  async (
    {
      q,
      listing_type,
      property_type,
      popular_area,
      province,
      bedrooms,
      bathrooms,
      unit_layout,
      lease_term,
      age_days,
      min_price,
      max_price,
      min_size,
      max_size,
      transit_station,
      near_train,
      pet_friendly,
      fully_furnished,
      is_foreigner,
      is_investment,
      is_hot_deal,
      allow_airbnb,
      is_cbd,
      is_new,
      allow_short_term,
      sort,
      page = 1,
      pageSize = 30,
      status,
      tenantId: inputTenantId,
    },
    { supabase, tenantId: contextTenantId },
  ) => {
    const queryTerm = (q ?? "").trim();
    const effectiveTenantId = inputTenantId || contextTenantId;
    const fromIndex = (page - 1) * pageSize;
    const toIndex = fromIndex + pageSize;

    // 1. Single indexed fetch of candidate properties for this tenant & status
    // Enables 100% accurate cross-filtered facets + full public-grade filtering & fuzzy search
    let sb = supabase
      .from("properties_core")
      .select(
        `
        id,
        listing_type,
        property_type,
        status,
        sale_price,
        rent_price,
        bedrooms,
        bathrooms,
        floor_area,
        land_area,
        is_hot_deal,
        updated_at,
        created_at,
        projects(name),
        properties_details!inner(title, address_info, pricing_details, amenities, transit_info)
      `,
      )
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(2000);

    if (effectiveTenantId) {
      sb = sb.eq("tenant_id", effectiveTenantId);
    }

    if (status) {
      if (Array.isArray(status)) {
        const dbVals = status
          .map((s) => PROPERTY_STATUS_DB_VALUE[s as PropertyStatusLegacy])
          .filter((v) => v !== undefined);
        if (dbVals.length > 0) sb = sb.in("status", dbVals);
      } else {
        const dbVal = PROPERTY_STATUS_DB_VALUE[status as PropertyStatusLegacy];
        if (dbVal !== undefined) sb = sb.eq("status", dbVal);
      }
    }

    const { data: rawRows, error } = await sb;
    if (error) throw new Error(mapDbError(error));

    const norm = (s?: string | null) =>
      (s || "").toLowerCase().replace(/[\s\-_.,/()]+/g, "");

    // Normalize every row once for fast filtering & faceting
    const normalizedRows = (rawRows || []).map((x: any) => {
      const detailsObj = x.properties_details || {};
      const titleObj = typeof detailsObj.title === "object" && detailsObj.title ? detailsObj.title : null;
      const titleTh = titleObj ? titleObj.th || "" : typeof detailsObj.title === "string" ? detailsObj.title : "";
      const titleEn = titleObj?.en || "";
      const titleCn = titleObj?.cn || "";
      const titleRu = titleObj?.ru || "";

      const pricing = detailsObj.pricing_details || {};
      const address = detailsObj.address_info || {};
      const amenities = detailsObj.amenities || {};
      const tInfo = detailsObj.transit_info || {};
      const transits: any[] = Array.isArray(tInfo.transits) ? tInfo.transits : [];

      const pName = x.projects?.name;
      const projectNameTh = typeof pName === "object" ? pName?.th || "" : pName || "";
      const projectNameEn = typeof pName === "object" ? pName?.en || pName?.th || "" : pName || "";
      const projectNameCn = typeof pName === "object" ? pName?.cn || pName?.en || pName?.th || "" : pName || "";
      const projectNameRu = typeof pName === "object" ? pName?.ru || pName?.en || pName?.th || "" : pName || "";

      const provinceTh = typeof address.province === "object" ? address.province?.th || "" : address.province || "";
      const provinceEn = typeof address.province === "object"
        ? address.province?.en || ""
        : address.province_en || (provinceTh === "กรุงเทพมหานคร" ? "Bangkok" : provinceTh);
      const districtTh = typeof address.district === "object" ? address.district?.th || "" : address.district || "";
      const districtEn = typeof address.district === "object"
        ? address.district?.en || ""
        : address.district_en || (districtTh ? districtTh.replace(/^(เขต|อำเภอ)/, "").trim() : "");
      const areaTh = typeof address.popular_area === "object" ? address.popular_area?.th || "" : address.popular_area || "";
      const areaEn = typeof address.popular_area === "object" ? address.popular_area?.en || "" : address.popular_area_en || areaTh;
      const addrLine = typeof address.address_line1 === "string" ? address.address_line1 : "";

      const ltKey = getListingTypeFromDb(x.listing_type);
      const ptKey = getPropertyTypeFromDb(x.property_type);
      const stKey = getStatusFromDb(x.status);

      const salePrice = Number(x.sale_price || pricing.price || pricing.sale_price || 0);
      const rentPrice = Number(x.rent_price || pricing.rental_price || pricing.rent_price || 0);
      const sizeSqm = Number(x.floor_area || 0);
      const unitLayout = String(amenities.unit_layout || "").toUpperCase();
      const minLeaseMonths = Number(
        pricing.min_contract_months ??
          pricing.min_lease_months ??
          amenities.min_contract_months ??
          amenities.min_lease_months ??
          0,
      );
      const isShortTerm = Boolean(
        amenities.allow_short_term ||
          amenities.allow_airbnb ||
          (minLeaseMonths > 0 && minLeaseMonths < 12),
      );

      // Collect station names & types
      const stationEntries: Array<{
        name: string;
        name_en?: string;
        name_cn?: string;
        name_ru?: string;
        type: string;
      }> = [];
      if (tInfo.transit_station_name && tInfo.transit_type) {
        stationEntries.push({
          name: tInfo.transit_station_name,
          name_en: tInfo.transit_station_name_en || tInfo.transit_station_name,
          name_cn: tInfo.transit_station_name_cn,
          name_ru: tInfo.transit_station_name_ru,
          type: tInfo.transit_type,
        });
      }
      for (const t of transits) {
        if (t?.station_name && t?.type) {
          stationEntries.push({
            name: t.station_name,
            name_en: t.station_name_en || t.station_name,
            name_cn: t.station_name_cn,
            name_ru: t.station_name_ru,
            type: t.type,
          });
        }
      }

      const isNearTransit = Boolean(tInfo.near_transit || stationEntries.length > 0);
      const isPetFriendly = Boolean(amenities.is_pet_friendly);
      const isFullyFurnished = Boolean(amenities.is_fully_furnished);
      const isForeignerQuota = Boolean(amenities.is_foreigner_quota);
      const isAllowAirbnb = Boolean(amenities.allow_airbnb);
      const isInvestmentProp = Boolean(amenities.is_tax_registered || amenities.is_grade_a);
      const isCbdProp = Boolean(amenities.is_cbd);
      const isHotDealProp = Boolean(x.is_hot_deal);
      const updatedTs = x.updated_at ? new Date(x.updated_at).getTime() : 0;
      const createdTs = x.created_at ? new Date(x.created_at).getTime() : updatedTs;
      const nowMs = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;
      const isNewProp = Boolean(createdTs && nowMs - createdTs <= 14 * dayMs);

      // Build searchable haystack (raw lower + compact normalized)
      const haystackRaw = [
        x.id,
        x.id?.slice(0, 8),
        titleTh,
        titleEn,
        titleCn,
        titleRu,
        projectNameTh,
        projectNameEn,
        projectNameCn,
        projectNameRu,
        areaTh,
        areaEn,
        districtTh,
        districtEn,
        provinceTh,
        provinceEn,
        addrLine,
        ...stationEntries.flatMap((s) => [s.name, s.name_en, s.name_cn, s.name_ru]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const haystackCompact = norm(haystackRaw);

      return {
        raw: x,
        ltKey,
        ptKey,
        stKey,
        salePrice,
        rentPrice,
        sizeSqm,
        bedrooms: x.bedrooms != null ? Number(x.bedrooms) : null,
        bathrooms: x.bathrooms != null ? Number(x.bathrooms) : null,
        unitLayout,
        minLeaseMonths,
        isShortTerm,
        provinceTh,
        provinceEn,
        districtTh,
        districtEn,
        areaTh,
        areaEn,
        titleTh,
        titleEn,
        titleCn,
        titleRu,
        projectNameTh,
        projectNameEn,
        projectNameCn,
        projectNameRu,
        pricing,
        stationEntries,
        isNearTransit,
        isPetFriendly,
        isFullyFurnished,
        isForeignerQuota,
        isAllowAirbnb,
        isInvestmentProp,
        isCbdProp,
        isHotDealProp,
        isNewProp,
        updatedTs,
        haystackRaw,
        haystackCompact,
      };
    });

    type NormRow = (typeof normalizedRows)[number];

    // Tokenized smart keyword matcher (supports TH/EN/CN/RU + code + fuzzy hyphen/space)
    const searchTokens = queryTerm
      ? queryTerm
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean)
      : [];

    const matchesQuery = (r: NormRow): boolean => {
      if (searchTokens.length === 0) return true;
      return searchTokens.every((tok) => {
        const tokCompact = norm(tok);
        return (
          r.haystackRaw.includes(tok) ||
          (tokCompact.length >= 2 && r.haystackCompact.includes(tokCompact))
        );
      });
    };

    const matchesListing = (r: NormRow): boolean => {
      if (!listing_type || listing_type === "ALL") return true;
      const t = listing_type.toUpperCase();
      if (t === "SALE" || t === "BUY") return r.ltKey === "SALE";
      if (t === "RENT") return r.ltKey === "RENT";
      if (t === "SALE_AND_RENT" || t === "RENT_BUY" || t === "SALE_RENT") {
        return r.ltKey === "SALE_AND_RENT";
      }
      return true;
    };

    const matchesPropertyType = (r: NormRow): boolean => {
      if (!property_type || property_type === "ALL") return true;
      return r.ptKey === property_type.toUpperCase();
    };

    const matchesProvince = (r: NormRow): boolean => {
      if (!province || province === "ALL") return true;
      const pLower = province.toLowerCase();
      return (
        r.provinceTh.toLowerCase().includes(pLower) ||
        r.provinceEn.toLowerCase().includes(pLower)
      );
    };

    const matchesPopularArea = (r: NormRow): boolean => {
      if (!popular_area || popular_area === "ALL") return true;
      const aLower = popular_area.toLowerCase();
      return (
        r.areaTh.toLowerCase().includes(aLower) ||
        r.areaEn.toLowerCase().includes(aLower)
      );
    };

    const matchesBedrooms = (r: NormRow): boolean => {
      if (!bedrooms || bedrooms === "ALL") return true;
      if (bedrooms === "STUDIO" || bedrooms === "0") {
        return r.unitLayout === "STUDIO" || r.bedrooms === 0;
      }
      if (bedrooms === "4+" || bedrooms === "4") {
        return r.bedrooms !== null && r.bedrooms >= 4;
      }
      return r.bedrooms === Number(bedrooms);
    };

    const matchesBathrooms = (r: NormRow): boolean => {
      if (!bathrooms || bathrooms === "ALL") return true;
      if (bathrooms === "4+" || bathrooms === "4") {
        return r.bathrooms !== null && r.bathrooms >= 4;
      }
      return r.bathrooms === Number(bathrooms);
    };

    const matchesUnitLayout = (r: NormRow): boolean => {
      if (!unit_layout || unit_layout === "ALL") return true;
      return r.unitLayout === unit_layout.toUpperCase();
    };

    const matchesLeaseTerm = (r: NormRow): boolean => {
      if (!lease_term || lease_term === "ALL") return true;
      if (lease_term === "SHORT_TERM") return r.isShortTerm;
      const effectiveMin = r.minLeaseMonths > 0 ? r.minLeaseMonths : 12;
      if (lease_term === "1" || lease_term === "1M") return r.minLeaseMonths > 0 && r.minLeaseMonths <= 1;
      if (lease_term === "3" || lease_term === "3M") return r.minLeaseMonths > 0 && r.minLeaseMonths <= 3;
      if (lease_term === "6" || lease_term === "6M") return r.minLeaseMonths > 0 && r.minLeaseMonths <= 6;
      if (lease_term === "12" || lease_term === "1Y") return effectiveMin <= 12;
      if (lease_term === "24" || lease_term === "2Y") return effectiveMin <= 24;
      if (lease_term === "36" || lease_term === "3Y") return effectiveMin <= 36;
      return true;
    };

    const matchesStation = (r: NormRow): boolean => {
      if (!transit_station || transit_station === "ALL") return true;
      const stLower = transit_station.toLowerCase();
      return r.stationEntries.some(
        (s) =>
          s.name.toLowerCase().includes(stLower) ||
          (s.name_en && s.name_en.toLowerCase().includes(stLower)),
      );
    };

    const matchesPrice = (r: NormRow): boolean => {
      if (!(min_price && min_price > 0) && !(max_price && max_price > 0)) return true;
      const lt = listing_type?.toUpperCase();
      const targetPrice =
        lt === "RENT"
          ? r.rentPrice
          : lt === "SALE"
            ? r.salePrice
            : r.rentPrice > 0 && max_price && max_price < 500_000
              ? r.rentPrice
              : r.salePrice || r.rentPrice;
      if (!targetPrice || targetPrice <= 0) return false;
      if (min_price && min_price > 0 && targetPrice < min_price) return false;
      if (max_price && max_price > 0 && targetPrice > max_price) return false;
      return true;
    };

    const matchesSize = (r: NormRow): boolean => {
      if (!(min_size && min_size > 0) && !(max_size && max_size > 0)) return true;
      if (!r.sizeSqm || r.sizeSqm <= 0) return false;
      if (min_size && min_size > 0 && r.sizeSqm < min_size) return false;
      if (max_size && max_size > 0 && r.sizeSqm > max_size) return false;
      return true;
    };

    const matchesAgeDays = (r: NormRow): boolean => {
      if (!age_days || age_days === "ALL") return true;
      if (!r.updatedTs) return false;
      const nowMs = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;
      if (age_days === "90+") return r.updatedTs < nowMs - 90 * dayMs;
      const d = Number(age_days);
      if (![7, 14, 30, 60, 90].includes(d)) return true;
      return r.updatedTs >= nowMs - d * dayMs;
    };

    const matchesQuick = (r: NormRow, exclude?: string): boolean => {
      if (exclude !== "near_train" && near_train && !r.isNearTransit) return false;
      if (exclude !== "pet_friendly" && pet_friendly && !r.isPetFriendly) return false;
      if (exclude !== "fully_furnished" && fully_furnished && !r.isFullyFurnished) return false;
      if (exclude !== "is_foreigner" && is_foreigner && !r.isForeignerQuota) return false;
      if (exclude !== "is_investment" && is_investment && !r.isInvestmentProp) return false;
      if (exclude !== "is_hot_deal" && is_hot_deal && !r.isHotDealProp) return false;
      if (exclude !== "allow_airbnb" && allow_airbnb && !r.isAllowAirbnb) return false;
      if (exclude !== "is_cbd" && is_cbd && !r.isCbdProp) return false;
      if (exclude !== "is_new" && is_new && !r.isNewProp) return false;
      if (exclude !== "allow_short_term" && allow_short_term && !r.isShortTerm) return false;
      return true;
    };

    const matchesAllExcept = (r: NormRow, exclude?: string): boolean => {
      if (exclude !== "q" && !matchesQuery(r)) return false;
      if (exclude !== "listing_type" && !matchesListing(r)) return false;
      if (exclude !== "property_type" && !matchesPropertyType(r)) return false;
      if (exclude !== "province" && !matchesProvince(r)) return false;
      if (exclude !== "popular_area" && !matchesPopularArea(r)) return false;
      if (exclude !== "bedrooms" && !matchesBedrooms(r)) return false;
      if (exclude !== "bathrooms" && !matchesBathrooms(r)) return false;
      if (exclude !== "unit_layout" && !matchesUnitLayout(r)) return false;
      if (exclude !== "lease_term" && !matchesLeaseTerm(r)) return false;
      if (exclude !== "age_days" && !matchesAgeDays(r)) return false;
      if (exclude !== "transit_station" && !matchesStation(r)) return false;
      if (exclude !== "price" && !matchesPrice(r)) return false;
      if (exclude !== "size" && !matchesSize(r)) return false;
      if (!matchesQuick(r, exclude)) return false;
      return true;
    };

    // 2. Compute true cross-filtered facet counts
    const stationsMap = new Map<
      string,
      { name: string; name_en?: string; name_cn?: string; name_ru?: string; type: string; count: number }
    >();

    const counts = {
      total: 0,
      listing_type: {} as Record<string, number>,
      property_type: {} as Record<string, number>,
      status: {} as Record<string, number>,
      bedrooms: {} as Record<string, number>,
      bathrooms: {} as Record<string, number>,
      unit_layouts: {} as Record<string, number>,
      lease_terms: {
        "1": 0,
        "3": 0,
        "6": 0,
        "12": 0,
        "24": 0,
        "36": 0,
        SHORT_TERM: 0,
      } as Record<string, number>,
      age_days: { "7": 0, "14": 0, "30": 0, "60": 0, "90": 0, "90+": 0 } as Record<string, number>,
      provinces: {} as Record<string, number>,
      prices: {} as Record<string, number>,
      sizes: {} as Record<string, number>,
      quick: {
        nearTrain: 0,
        petFriendly: 0,
        fullyFurnished: 0,
        isForeigner: 0,
        isInvestment: 0,
        isHotDeal: 0,
        allowAirbnb: 0,
        isCbd: 0,
        isNew: 0,
        allowShortTerm: 0,
      },
      availableStations: [] as Array<{
        name: string;
        name_en?: string;
        name_cn?: string;
        name_ru?: string;
        type: string;
        count: number;
      }>,
    };

    const filteredRows: NormRow[] = [];

    for (const r of normalizedRows) {
      if (matchesAllExcept(r)) {
        filteredRows.push(r);
      }

      // Cross-filtered facet counts
      if (matchesAllExcept(r, "listing_type")) {
        counts.listing_type[r.ltKey] = (counts.listing_type[r.ltKey] || 0) + 1;
        counts.total++;
      }
      if (matchesAllExcept(r, "property_type")) {
        counts.property_type[r.ptKey] = (counts.property_type[r.ptKey] || 0) + 1;
      }
      if (matchesAllExcept(r, "province") && r.provinceTh) {
        counts.provinces[r.provinceTh] = (counts.provinces[r.provinceTh] || 0) + 1;
      }
      if (matchesAllExcept(r, "bedrooms")) {
        if (r.unitLayout === "STUDIO" || r.bedrooms === 0) {
          counts.bedrooms["STUDIO"] = (counts.bedrooms["STUDIO"] || 0) + 1;
        }
        if (r.bedrooms !== null && r.bedrooms > 0) {
          const bKey = r.bedrooms >= 4 ? "4+" : String(r.bedrooms);
          counts.bedrooms[bKey] = (counts.bedrooms[bKey] || 0) + 1;
        }
      }
      if (matchesAllExcept(r, "bathrooms") && r.bathrooms !== null && r.bathrooms > 0) {
        const bathKey = r.bathrooms >= 4 ? "4+" : String(r.bathrooms);
        counts.bathrooms[bathKey] = (counts.bathrooms[bathKey] || 0) + 1;
      }
      if (matchesAllExcept(r, "unit_layout") && r.unitLayout) {
        counts.unit_layouts[r.unitLayout] = (counts.unit_layouts[r.unitLayout] || 0) + 1;
      }
      if (matchesAllExcept(r, "lease_term")) {
        const effectiveMin = r.minLeaseMonths > 0 ? r.minLeaseMonths : 12;
        if (r.isShortTerm) counts.lease_terms.SHORT_TERM++;
        if (r.minLeaseMonths > 0 && r.minLeaseMonths <= 1) counts.lease_terms["1"]++;
        if (r.minLeaseMonths > 0 && r.minLeaseMonths <= 3) counts.lease_terms["3"]++;
        if (r.minLeaseMonths > 0 && r.minLeaseMonths <= 6) counts.lease_terms["6"]++;
        if (effectiveMin <= 12) counts.lease_terms["12"]++;
        if (effectiveMin <= 24) counts.lease_terms["24"]++;
        if (effectiveMin <= 36) counts.lease_terms["36"]++;
      }
      if (matchesAllExcept(r, "age_days") && r.updatedTs) {
        const nowMs = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        if (r.updatedTs >= nowMs - 7 * dayMs) counts.age_days["7"]++;
        if (r.updatedTs >= nowMs - 14 * dayMs) counts.age_days["14"]++;
        if (r.updatedTs >= nowMs - 30 * dayMs) counts.age_days["30"]++;
        if (r.updatedTs >= nowMs - 60 * dayMs) counts.age_days["60"]++;
        if (r.updatedTs >= nowMs - 90 * dayMs) counts.age_days["90"]++;
        else counts.age_days["90+"]++;
      }
      if (matchesAllExcept(r, "transit_station")) {
        const seenSt = new Set<string>();
        for (const s of r.stationEntries) {
          const key = `${s.name}|${s.type}`;
          if (seenSt.has(key)) continue;
          seenSt.add(key);
          if (!stationsMap.has(key)) {
            stationsMap.set(key, { ...s, count: 0 });
          }
          stationsMap.get(key)!.count++;
        }
      }

      // Quick feature toggles cross-filtered
      if (matchesAllExcept(r, "near_train") && r.isNearTransit) counts.quick.nearTrain++;
      if (matchesAllExcept(r, "pet_friendly") && r.isPetFriendly) counts.quick.petFriendly++;
      if (matchesAllExcept(r, "fully_furnished") && r.isFullyFurnished) counts.quick.fullyFurnished++;
      if (matchesAllExcept(r, "is_foreigner") && r.isForeignerQuota) counts.quick.isForeigner++;
      if (matchesAllExcept(r, "is_investment") && r.isInvestmentProp) counts.quick.isInvestment++;
      if (matchesAllExcept(r, "is_hot_deal") && r.isHotDealProp) counts.quick.isHotDeal++;
      if (matchesAllExcept(r, "allow_airbnb") && r.isAllowAirbnb) counts.quick.allowAirbnb++;
      if (matchesAllExcept(r, "is_cbd") && r.isCbdProp) counts.quick.isCbd++;
      if (matchesAllExcept(r, "is_new") && r.isNewProp) counts.quick.isNew++;
      if (matchesAllExcept(r, "allow_short_term") && r.isShortTerm) counts.quick.allowShortTerm++;

      counts.status[r.stKey] = (counts.status[r.stKey] || 0) + 1;
    }

    counts.availableStations = Array.from(stationsMap.values()).sort((a, b) => b.count - a.count);

    // 3. Smart Sorting (respects RENT vs SALE price!)
    const effectiveSortPrice = (r: NormRow) => {
      if (listing_type?.toUpperCase() === "RENT") return r.rentPrice || 0;
      if (listing_type?.toUpperCase() === "SALE") return r.salePrice || 0;
      return r.salePrice || r.rentPrice || 0;
    };

    const sortMode = (sort || "NEWEST").toUpperCase();
    filteredRows.sort((a, b) => {
      if (sortMode === "PRICE_ASC") {
        const pa = effectiveSortPrice(a) || Number.MAX_SAFE_INTEGER;
        const pb = effectiveSortPrice(b) || Number.MAX_SAFE_INTEGER;
        return pa - pb;
      }
      if (sortMode === "PRICE_DESC") {
        return effectiveSortPrice(b) - effectiveSortPrice(a);
      }
      if (sortMode === "SIZE_DESC") {
        return (b.sizeSqm || 0) - (a.sizeSqm || 0);
      }
      if (sortMode === "SIZE_ASC") {
        return (a.sizeSqm || Number.MAX_SAFE_INTEGER) - (b.sizeSqm || Number.MAX_SAFE_INTEGER);
      }
      const ta = a.raw.updated_at ? new Date(a.raw.updated_at).getTime() : 0;
      const tb = b.raw.updated_at ? new Date(b.raw.updated_at).getTime() : 0;
      return tb - ta;
    });

    const totalCount = filteredRows.length;
    const pagedRows = filteredRows.slice(fromIndex, toIndex);
    const hasMore = toIndex < totalCount;

    // Fetch media ONLY for the paged property IDs (saves ~75-85% Supabase egress vs joining media on all rows!)
    const mediaByPropId = new Map<
      string,
      Array<{ url: string; storage_path: string; is_cover: boolean; sort_order: number }>
    >();
    const pagedIds = pagedRows.map((r) => r.raw.id as string);
    if (pagedIds.length > 0) {
      const { data: mediaRows } = await supabase
        .from("property_media_v3")
        .select("property_id, url, storage_path, is_cover, sort_order")
        .in("property_id", pagedIds);

      for (const m of (mediaRows || []) as Array<{
        property_id: string;
        url: string;
        storage_path: string;
        is_cover: boolean;
        sort_order: number;
      }>) {
        const list = mediaByPropId.get(m.property_id) || [];
        list.push(m);
        mediaByPropId.set(m.property_id, list);
      }
    }

    return {
      properties: pagedRows.map((r) => {
        const x = r.raw;
        const mediaItems =
          mediaByPropId.get(x.id) ||
          (x.property_media_v3 as Array<{
            url: string;
            storage_path: string;
            is_cover: boolean;
            sort_order: number;
          }>) ||
          [];

        const coverUrl = getCoverImage(
          mediaItems.map((img) => ({
            url: img.url,
            image_url: img.url,
            storage_path: img.storage_path,
            is_cover: img.is_cover,
            sort_order: img.sort_order,
          })),
        );

        const imagesList = mediaItems
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
          .map((img) =>
            img.url ? img.url : img.storage_path ? getPublicImageUrl(img.storage_path) : null,
          )
          .filter(Boolean) as string[];

        return {
          id: x.id,
          title: r.titleTh || "No Title",
          title_en: r.titleEn || null,
          title_cn: r.titleCn || null,
          title_ru: r.titleRu || null,
          project_name: r.projectNameTh || null,
          project_name_en: r.projectNameEn || null,
          project_name_cn: r.projectNameCn || null,
          project_name_ru: r.projectNameRu || null,
          price: x.sale_price as number | null,
          original_price: (r.pricing.original_price as number) || null,
          rental_price: x.rent_price as number | null,
          original_rental_price: (r.pricing.original_rental_price as number) || null,
          listing_type: r.ltKey,
          property_type: r.ptKey,
          bedrooms: r.bedrooms,
          bathrooms: r.bathrooms,
          size_sqm: r.sizeSqm || null,
          land_size_sqwah: (x.land_area as number) ?? null,
          unit_layout: r.unitLayout || null,
          cover_image_url: coverUrl,
          images: imagesList.length > 0 ? imagesList : coverUrl ? [coverUrl] : [],
          province: r.provinceTh || null,
          province_en: r.provinceEn || null,
          district: r.districtTh || null,
          district_en: r.districtEn || null,
          popular_area: r.areaTh || null,
          popular_area_en: r.areaEn || null,
          status: r.stKey,
        };
      }),
      counts,
      total: totalCount,
      hasMore,
      page,
    };
  },
);

export const generateLeadSummaryAction = createSafeAction(
  z.object({ leadId: z.string().uuid() }),
  async ({ leadId }, { tenantId }) => {
    // Note: ideally generateLeadSummary itself should check tenant_id
    // But for now we wrap it in safeAction to ensure tenant context
    return await generateLeadSummary(leadId);
  },
);

export const updateLeadPDPAAction = createSafeAction(
  z.object({
    id: z.string().uuid(),
    consent: z.boolean(),
  }),
  async ({ id, consent }, { supabase, tenantId, userId, role }) => {
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("utm_data, tenant_id, assigned_to")
      .eq("id", id)
      .single();

    if (leadErr || !lead) throw new Error("ไม่พบข้อมูลลีด");

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์แก้ไขลีดของผู้อื่น");
    }

    if (role !== "ADMIN" && lead.tenant_id) {
      if (tenantId !== lead.tenant_id) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", lead.tenant_id)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
        }
      }
    }

    const currentMeta = (lead.utm_data as Record<string, unknown>) || {};

    const { error } = await supabase
      .from("crm_leads_v3")
      .update({
        utm_data: { ...currentMeta, pdpa_consent: consent, consent_date: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (error) throw new Error(mapDbError(error));

    revalidatePath(`/protected/leads/${id}`);
    return { success: true };
  },
);

export const transferLeadAction = createSafeAction(
  z.object({
    id: z.string().uuid(),
    targetTenantId: z.string().uuid(),
  }),
  async ({ id, targetTenantId }, { supabase, tenantId, userId, role }) => {
    // 1. Verify lead exists and check ownership
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("id, tenant_id, assigned_to, identities_v3!identity_id(display_name)")
      .eq("id", id)
      .single();

    if (leadErr || !lead) {
      throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์โอนย้ายลูกค้าคนนี้");
    }

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isOwner = lead.assigned_to === userId;
    if (!isOwner && !canBypassOwnership) {
      throw new Error("คุณไม่มีสิทธิ์โอนย้ายลีดของผู้อื่น");
    }

    const leadTenantId = lead.tenant_id;
    if (role !== "ADMIN" && leadTenantId) {
      if (tenantId !== leadTenantId) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", leadTenantId)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์โอนย้ายลูกค้าคนนี้");
        }
      }
    }

    // 2. Perform transfer
    const { error: updateErr } = await supabase.rpc("transfer_lead_to_tenant_v3", {
      p_lead_id: id,
      p_target_tenant_id: targetTenantId,
    });

    if (updateErr) throw new Error(mapDbError(updateErr));

    type TransferLeadIdentity = { display_name: string | null };
    const leadData = lead as unknown as { id: string; identities_v3: TransferLeadIdentity | null };
    const leadDisplayName = leadData?.identities_v3?.display_name || "Unknown";

    // 3. Log Audit
    await logAudit(
      {
        supabase,
        user: { id: userId } as { id: string },
        role: role as UserRole,
      },
      {
        action: "lead.transfer",
        entity: "crm_leads_v3",
        entityId: id,
        metadata: {
          fromTenantId: leadTenantId,
          toTenantId: targetTenantId,
          fullName: leadDisplayName,
        },
      },
    );

    // 4. Create Notifications for Target Tenant Admins
    try {
      // Find admins/owners of the target tenant
      const { data: members } = await supabase
        .from("tenant_members_v3")
        .select("identity_id")
        .eq("tenant_id", targetTenantId)
        .in("role", ["admin", "owner"]);

      if (members && members.length > 0) {
        const { createNotificationAction } =
          await import("@/lib/actions/notifications");
        const { data: currentTenant } = await supabase
          .from("tenants_v3")
          .select("name")
          .eq("id", leadTenantId || "")
          .single();

        await Promise.all(
          members.map((member: { identity_id: string }) =>
            createNotificationAction({
              userId: member.identity_id,
              tenantId: targetTenantId,
              type: "LEAD_TRANSFER",
              title: "มีลูกค้าส่งต่อใหม่ (Lead Transfer)",
              message: `สาขา ${currentTenant?.name || "อื่น"} ได้ส่งต่อลูกค้า "${leadDisplayName}" มายังสาขาของคุณ`,
              link: `/protected/leads/${id}`,
            }),
          ),
        );
      }
    } catch (notifyErr: unknown) {
      console.error("Failed to send transfer notifications:", notifyErr);
    // Non-blocking error for notification
    }

    revalidatePath("/protected/leads");
    revalidatePath(`/protected/leads/${id}`);
    revalidateTag("dashboard-stats", "seconds");
    invalidateDashboardMetricsCache();
    invalidateExecutiveAISummaryCache();
    const { invalidateActiveLeadsMatchCache, notifyMatchingPropertiesForNewLead } = await import("@/lib/services/property-lead-alert");
    await Promise.all([
      invalidateActiveLeadsMatchCache(targetTenantId),
      leadTenantId && leadTenantId !== targetTenantId
        ? invalidateActiveLeadsMatchCache(leadTenantId)
        : Promise.resolve(),
    ]);
    try {
      after(async () => {
        await notifyMatchingPropertiesForNewLead({
          leadId: lead.id,
          tenantId: targetTenantId,
        }).catch((e) => console.warn("New-Lead TG match skip:", e?.message || e));
      });
    } catch {
      // Safely ignored outside a Next.js HTTP request scope
    }
    revalidateTag("dashboard-charts", "seconds");
    revalidateTag("dashboard-performance", "seconds");

    return { success: true };
  },
);

export const searchLeadsAction = createSafeAction(
  z.object({
    q: z.string().optional(),
    page: z.number().optional().default(1),
    pageSize: z.number().optional().default(30),
    tenantId: z.string().uuid().optional(),
  }),
  async (
    { q, page = 1, pageSize = 30, tenantId: inputTenantId },
    { supabase, tenantId: contextTenantId },
  ) => {
    const queryTerm = (q ?? "").trim();
    const effectiveTenantId = inputTenantId || contextTenantId;

    try {
      const fromIndex = (page - 1) * pageSize;
      const toIndex = fromIndex + pageSize - 1;

      // Direct Join on V3 Core Tables (Explicit Identity Join)
      let sb = supabase
        .from("crm_leads_v3")
        .select(
          `
          id,
          identities_v3!identity_id (
            display_name,
            phone,
            email
          )
        `,
          { count: "exact" },
        );

      if (effectiveTenantId) {
        sb = sb.eq("tenant_id", effectiveTenantId);
      }

      if (queryTerm) {
        sb = sb.or(
          `display_name.ilike.%${queryTerm}%,phone.ilike.%${queryTerm}%,email.ilike.%${queryTerm}%`,
          { foreignTable: "identities_v3" },
        );
      }

      sb = sb.order("created_at", { ascending: false }).range(fromIndex, toIndex);

      const { data, error, count } = await sb;
      if (error) throw error;

      const items = (data || []).map((lead: { 
        id: string; 
        identities_v3: { 
          display_name: string | null; 
          phone: string | null; 
          email: string | null 
        } | null 
      }) => ({
        id: lead.id,
        full_name: decrypt(lead.identities_v3?.display_name) || "Unknown",
        phone: decrypt(lead.identities_v3?.phone) ?? null,
        email: decrypt(lead.identities_v3?.email) ?? null,
      }));

      const totalCount = count ?? items.length;
      const hasMore = toIndex + 1 < totalCount;

      return {
        items,
        total: totalCount,
        hasMore,
        page,
      };
    } catch (error: unknown) {
      console.error("Search lead error:", error);
      throw new Error(mapDbError(error));
    }
  },
);

export const requestLeadTransferAction = createSafeAction(
  z.object({
    id: z.string().uuid(),
    targetTenantId: z.string().uuid(),
    reason: z.string().optional(),
  }),
  async ({ id, targetTenantId, reason }, { supabase, tenantId, userId, role }) => {
    // 1. Verify lead exists
    const { data: lead, error: leadErr } = await supabase
      .from("crm_leads_v3")
      .select("id, tenant_id, identities_v3!identity_id(display_name)")
      .eq("id", id)
      .single();

    if (leadErr || !lead) {
      throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์เข้าถึงลูกค้าคนนี้");
    }

    const leadTenantId = lead.tenant_id;
    if (role !== "ADMIN" && leadTenantId) {
      if (tenantId !== leadTenantId) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", leadTenantId)
          .eq("identity_id", userId)
          .maybeSingle();

        if (!member) {
          throw new Error("ไม่พบข้อมูล Lead หรือคุณไม่มีสิทธิ์เข้าถึงลูกค้าคนนี้");
        }
      }
    }

    const effectiveTenantId = leadTenantId || tenantId;
    if (!effectiveTenantId) {
      throw new Error("ไม่พบข้อมูลสาขาของลูกค้าท่านนี้");
    }

    type TransferLeadIdentity = { display_name: string | null };
    const leadData = lead as unknown as { id: string; identities_v3: TransferLeadIdentity | null };
    const leadDisplayName = leadData?.identities_v3?.display_name || "Unknown";

    // 2. Fetch requester name
    const { data: requester } = await supabase
      .from("identities_v3")
      .select("display_name")
      .eq("id", userId)
      .single();
    const requesterName = requester?.display_name || "Agent";

    // 3. Fetch current & target tenant info
    const [{ data: currentTenant }, { data: targetTenant }] = await Promise.all([
      supabase.from("tenants_v3").select("name").eq("id", effectiveTenantId).single(),
      supabase.from("tenants_v3").select("name").eq("id", targetTenantId).single(),
    ]);

    // 4. Log Request in activity timeline
    const { error: activityErr } = await supabase.from("activity_timeline_v3").insert({
      tenant_id: effectiveTenantId,
      actor_id: userId,
      target_entity: "lead",
      target_id: id,
      activity_type: "transfer_requested",
      description: `Requested transfer of lead to ${targetTenant?.name || "another branch"}. Reason: ${reason || "None"}`,
      metadata: {
        source_tenant_id: effectiveTenantId,
        target_tenant_id: targetTenantId,
        requested_by: userId,
        reason: reason || "",
      },
    });

    if (activityErr) throw new Error(mapDbError(activityErr));

    // 5. Notify managers/owners of the current tenant (to approve it)
    try {
      const { data: managers } = await supabase
        .from("tenant_members_v3")
        .select("identity_id")
        .eq("tenant_id", effectiveTenantId)
        .in("role", ["admin", "owner", "manager"]);

      if (managers && managers.length > 0) {
        const { createNotificationAction } = await import("@/lib/actions/notifications");
        await Promise.all(
          managers.map((member: { identity_id: string }) =>
            createNotificationAction({
              userId: member.identity_id,
              tenantId: effectiveTenantId,
              type: "LEAD_TRANSFER",
              title: "คำขอส่งต่อลูกค้าใหม่ ⚠️",
              message: `${requesterName} ขออนุมัติส่งต่อลูกค้า "${leadDisplayName}" ไปยังสาขา "${targetTenant?.name || "อื่น"}"`,
              link: `/protected/leads/${id}`,
            }),
          ),
        );
      }
    } catch (notifyErr) {
      console.error("Failed to send transfer request notifications:", notifyErr);
    }

    revalidatePath(`/protected/leads/${id}`);
    return { success: true };
  }
);

/**
 * Automatically find and merge duplicate lead records in the system (e.g. created by webhook retries)
 */
export async function cleanupDuplicateLeadsAction() {
  const { supabase, role } = await requireAuthContext();
  assertAdminOrManager(role);

  const { decrypt } = await import("@/lib/crypto");
  const PLACEHOLDER_NAMES = new Set([
    "facebook user",
    "fb user",
    "fb lead ad user",
    "facebook contact",
    "ig user",
    "ig contact",
    "instagram contact",
    "instagram user",
    "line user",
    "line contact",
    "unknown",
  ]);

  // 1. Fetch all identities with role = 'LEAD' and their associated crm_leads_v3 records
  const { data: identities, error } = await supabase
    .from("identities_v3")
    .select(
      "id, display_name, social_links, avatar_url, phone, email, created_at, crm_leads_v3!crm_leads_v3_identity_id_fkey(id, created_at)",
    )
    .eq("role", "LEAD");

  if (error || !identities) {
    return { success: false, message: error?.message || "ไม่สามารถดึงข้อมูลลีดได้" };
  }

  // 2. Group duplicate identities using Union-Find across social ID hashes & non-placeholder display names
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let curr = id;
    while (parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    let node = id;
    while (parent.get(node) !== curr) {
      const next = parent.get(node)!;
      parent.set(node, curr);
      node = next;
    }
    return curr;
  };
  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };

  for (const identity of identities) {
    parent.set(identity.id, identity.id);
  }

  const keyToIdentityId = new Map<string, string>();
  const linkByKey = (key: string, identityId: string) => {
    const existing = keyToIdentityId.get(key);
    if (existing) {
      union(existing, identityId);
    } else {
      keyToIdentityId.set(key, identityId);
    }
  };

  for (const identity of identities) {
    const social = (identity.social_links as Record<string, any>) || {};
    if (social.facebook_psid_hash) linkByKey(`fb:${social.facebook_psid_hash}`, identity.id);
    if (social.instagram_sid_hash) linkByKey(`ig:${social.instagram_sid_hash}`, identity.id);
    if (social.line_id_hash) linkByKey(`line:${social.line_id_hash}`, identity.id);

    const rawName = identity.display_name;
    const decName = (decrypt(rawName) || rawName || "").replace(/^@/, "").trim().toLowerCase();
    if (decName && !PLACEHOLDER_NAMES.has(decName)) {
      linkByKey(`name:${decName}`, identity.id);
    }
  }

  const groups = new Map<string, typeof identities>();
  for (const identity of identities) {
    const root = find(identity.id);
    const list = groups.get(root) || [];
    list.push(identity);
    groups.set(root, list);
  }

  let mergedCount = 0;

  // 3. For groups with duplicate identities OR multiple leads on the same identity, merge into the earliest primary record
  for (const group of Array.from(groups.values())) {
    const getLeads = (idObj: any): Array<{ id: string; created_at?: string | null }> => {
      if (!idObj?.crm_leads_v3) return [];
      return Array.isArray(idObj.crm_leads_v3) ? idObj.crm_leads_v3 : [idObj.crm_leads_v3];
    };

    // Sort by created_at ascending (earliest first)
    group.sort(
      (a: any, b: any) =>
        new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
    );

    const primaryIdentity = group.find((item) => getLeads(item).length > 0) || group[0];
    const primaryLeads = getLeads(primaryIdentity).sort(
      (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
    );
    const primaryLead = primaryLeads[0];
    if (!primaryLead?.id) continue;

    // Also merge any extra leads attached to the same primaryIdentity
    for (const extraLead of primaryLeads.slice(1)) {
      if (!extraLead?.id || extraLead.id === primaryLead.id) continue;
      await (supabase as any)
        .from("crm_deals_v3")
        .update({ lead_id: primaryLead.id })
        .eq("lead_id", extraLead.id);
      await (supabase as any)
        .from("property_search_sessions")
        .update({ lead_id: primaryLead.id })
        .eq("lead_id", extraLead.id);
      const { error: delExtraErr } = await supabase
        .from("crm_leads_v3")
        .delete()
        .eq("id", extraLead.id);
      if (!delExtraErr) mergedCount++;
    }

    if (group.length <= 1) continue;

    const duplicateIdentities = group.filter((item) => item.id !== primaryIdentity.id);

    let combinedSocialLinks: Record<string, any> = {
      ...((primaryIdentity.social_links as Record<string, any>) || {}),
    };
    let bestAvatarUrl = primaryIdentity.avatar_url;
    let bestPhone = primaryIdentity.phone;
    let bestEmail = primaryIdentity.email;

    for (const dupIdentity of duplicateIdentities) {
      const dupLeads = getLeads(dupIdentity);
      const dupSocial = (dupIdentity.social_links as Record<string, any>) || {};

      // Merge social links & profile fields (preferring primary when already set)
      combinedSocialLinks = { ...dupSocial, ...combinedSocialLinks };
      if (!bestAvatarUrl && dupIdentity.avatar_url) bestAvatarUrl = dupIdentity.avatar_url;
      if (!bestPhone && dupIdentity.phone) bestPhone = dupIdentity.phone;
      if (!bestEmail && dupIdentity.email) bestEmail = dupIdentity.email;

      // Re-assign all chat messages first; abort deleting this duplicate if message transfer fails
      const { error: msgMoveErr } = await (supabase as any)
        .from("communications_hub_v3")
        .update({ identity_id: primaryIdentity.id })
        .eq("identity_id", dupIdentity.id);
      if (msgMoveErr) {
        console.error(
          `[cleanupDuplicateLeadsAction] Failed to move messages from ${dupIdentity.id} to ${primaryIdentity.id}:`,
          msgMoveErr,
        );
        continue;
      }

      await (supabase as any)
        .from("identity_sources_map")
        .update({ master_identity_id: primaryIdentity.id })
        .eq("master_identity_id", dupIdentity.id);

      await (supabase as any)
        .from("identity_match_logs")
        .update({ matched_master_id: primaryIdentity.id })
        .eq("matched_master_id", dupIdentity.id);

      for (const dupLead of dupLeads) {
        if (!dupLead?.id || dupLead.id === primaryLead.id) continue;

        // Re-assign deals & search sessions to primary lead
        await (supabase as any)
          .from("crm_deals_v3")
          .update({ lead_id: primaryLead.id })
          .eq("lead_id", dupLead.id);

        await (supabase as any)
          .from("property_search_sessions")
          .update({ lead_id: primaryLead.id })
          .eq("lead_id", dupLead.id);

        // Delete duplicate lead record
        await supabase.from("crm_leads_v3").delete().eq("id", dupLead.id);
      }

      // Delete duplicate identity (identity_secrets_v3 is cleaned up automatically via ON DELETE CASCADE)
      await supabase.from("identities_v3").delete().eq("id", dupIdentity.id);

      mergedCount++;
    }

    // Update primary identity with merged social links & profile metadata
    await supabase
      .from("identities_v3")
      .update({
        social_links: combinedSocialLinks,
        avatar_url: bestAvatarUrl,
        phone: bestPhone,
        email: bestEmail,
      })
      .eq("id", primaryIdentity.id);
  }

  const { revalidatePath } = await import("next/cache");
  revalidatePath("/protected/leads");
  revalidatePath("/protected/inbox");

  return {
    success: true,
    message:
      mergedCount > 0
        ? `รวมลีดที่ซ้ำซ้อนเรียบร้อยแล้ว ${mergedCount} รายการ ✨`
        : "ไม่พบลีดที่ซ้ำซ้อนในระบบเพิ่มเติม ✨",
  };
}

