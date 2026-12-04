import { requireAuthContext, assertStaff } from "@/lib/authz";
import { getSystemConfig } from "@/lib/actions/system-config";
import { mapDbError } from "@/lib/db-error";
import { decrypt } from "@/lib/crypto";
import type { LeadRow, LeadWithActivities, LeadWithJoins } from "./types";
import type { Database } from "@/lib/database.types.generated";

type PropertyRow = Database["public"]["Tables"]["properties_core"]["Row"];
type PropertyImageRow = Database["public"]["Tables"]["property_media_v3"]["Row"];

export type PropertySummary = Pick<
  PropertyRow,
  | "id"
  | "property_type"
  | "listing_type"
  | "status"
  | "currency"
> & {
  title: string | null;
  price: number | null;
  original_price: number | null;
  rental_price: number | null;
  original_rental_price: number | null;
  cover_url: string | null;
};

type ListArgs = {
  q?: string;
  stage?: string;
  source?: string;
  leadType?: string;
  page?: number;
  pageSize?: number;
  sortOrder?: "asc" | "desc";
};
function extractLeadNote(lead: any): string | null {
  if (!lead) return null;
  const utmData = (lead.utm_data as Record<string, any>) || {};
  const prefs = utmData.preferences || {};
  
  // 1. Try note_encrypted
  if (utmData.note_encrypted && typeof utmData.note_encrypted === "string") {
    const decrypted = decrypt(utmData.note_encrypted);
    if (decrypted) return decrypted;
    return utmData.note_encrypted;
  }
  
  // 2. Try utm_data.note
  if (utmData.note && typeof utmData.note === "string") {
    const decrypted = decrypt(utmData.note);
    if (decrypted) return decrypted;
    return utmData.note;
  }
  
  // 3. Try prefs.note
  if (prefs.note && typeof prefs.note === "string") {
    const decrypted = decrypt(prefs.note);
    if (decrypted) return decrypted;
    return prefs.note;
  }
  
  // 4. Try ai_summary
  if (lead.ai_summary && typeof lead.ai_summary === "string") {
    return lead.ai_summary;
  }
  
  return null;
}

// ใช้สำหรับแสดง leads หลายรายการ
export async function getLeadsQuery(args: ListArgs = {}) {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  const q = (args.q ?? "").trim();
  const stage = (args.stage ?? "").trim();
  const source = (args.source ?? "").trim();
  const leadType = (args.leadType ?? "").toLowerCase().trim();
  const page = Math.max(1, args.page ?? 1);
  const pageSize = Math.min(200, Math.max(5, args.pageSize ?? 100));
  const sortOrder = args.sortOrder ?? "desc";

  // 🛡️ Enterprise Late Materialization Strategy:
  // หากไม่มีการกรอง leadType หรือ search note ให้ข้ามการดึง utm_data ก้อนใหญ่ใน Phase 1
  // แล้วดึงเฉพาะ 20 รายการของหน้าปัจจุบันใน Phase 2 ช่วยลด Egress ลงกว่า 90%
  const needsDeepScan = Boolean(leadType || q);

  let query = supabase
    .from("crm_leads_v3")
    .select(
      needsDeepScan
        ? "id, identity_id, stage, source, budget_min, budget_max, created_at, updated_at, tenant_id, assigned_to, ai_summary, utm_data, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(id, display_name, email, phone)"
        : "id, identity_id, stage, source, budget_min, budget_max, created_at, updated_at, tenant_id, assigned_to, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(id, display_name, email, phone)"
    );

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    query = query.eq("tenant_id", tenantId);
  }

  query = query.order("created_at", { ascending: sortOrder === "asc" });

  if (stage && stage !== "ALL") {
    query = query.eq("stage", stage);
  }
  if (source && source !== "ALL") {
    query = query.eq("source", source);
  }

  // 🛡️ Task 1.3: Smart Search Routing at SQL level
  if (q) {
    const cleanDigits = q.replace(/[^0-9]/g, "");
    if (cleanDigits.length >= 8) {
      // ค้นหาเบอร์โทรศัพท์ที่ SQL level ก่อน
      query = query.or(
        `phone.ilike.%${cleanDigits}%,phone.ilike.%${q}%,display_name.ilike.%${q}%`,
        { foreignTable: "identities_v3" }
      );
    } else if (q.includes("@")) {
      // ค้นหาอีเมลที่ SQL level ก่อน
      query = query.or(
        `email.ilike.%${q.trim()}%,display_name.ilike.%${q}%`,
        { foreignTable: "identities_v3" }
      );
    }
  }

  // Fetch leads to group by unique customer before pagination (bounded for low Supabase DB egress)
  const phase1Limit = needsDeepScan ? 1500 : 800;
  const { data, error } = await query.limit(phase1Limit);

  if (error) throw new Error(mapDbError(error));

  const rawLeads = (data || []).map((l: any) => {
    const utmData = (l.utm_data as Record<string, any>) || {};
    return {
      ...l,
      full_name: decrypt(l.identity?.display_name) || "Unknown",
      phone: decrypt(l.identity?.phone) || null,
      email: decrypt(l.identity?.email) || null,
      note: needsDeepScan ? extractLeadNote(l) : (l.ai_summary || null),
      utm_source: utmData.utm_source || null,
    };
  });

  // Filter by q (in memory to support both encrypted and decrypted fields)
  let filteredRawLeads = rawLeads;
  if (q) {
    const lowerQ = q.toLowerCase();
    filteredRawLeads = rawLeads.filter((l) => {
      const name = (l.full_name || "").toLowerCase();
      const phone = (l.phone || "").toLowerCase();
      const email = (l.email || "").toLowerCase();
      const note = (l.note || "").toLowerCase();
      return (
        name.includes(lowerQ) ||
        phone.includes(lowerQ) ||
        email.includes(lowerQ) ||
        note.includes(lowerQ)
      );
    });
  }

  if (leadType === "deposit") {
    filteredRawLeads = filteredRawLeads.filter((l) => {
      const note = l.note || "";
      const utmData = (l.utm_data as Record<string, any>) || {};
      return (
        note.includes("[ฝากทรัพย์]") ||
        Boolean(utmData.property_type) ||
        utmData.channel === "deposit" ||
        utmData.source === "deposit" ||
        utmData.sub_source === "deposit"
      );
    });
  } else if (leadType === "inquiry") {
    filteredRawLeads = filteredRawLeads.filter((l) => {
      const note = l.note || "";
      const utmData = (l.utm_data as Record<string, any>) || {};
      const isDeposit = (
        note.includes("[ฝากทรัพย์]") ||
        Boolean(utmData.property_type) ||
        utmData.channel === "deposit" ||
        utmData.source === "deposit" ||
        utmData.sub_source === "deposit"
      );
      return !isDeposit;
    });
  }

  // Group by name/phone so each unique customer appears once in the leads table
  const uniqueLeadsMap = new Map<string, any>();
  const interactionCounts: Record<string, number> = {};
  const customerLeadIdsMap: Record<string, string[]> = {};

  const getLeadKey = (l: any) => {
    const cleanName = (l.full_name || "").toLowerCase().trim();
    const cleanPhone = (l.phone || "").trim();
    if (cleanPhone && cleanPhone !== "-") return `phone:${cleanPhone}`;
    if (cleanName && cleanName !== "unknown") return `name:${cleanName}`;
    return `id:${l.identity_id || l.id}`;
  };

  filteredRawLeads.forEach((l) => {
    const key = getLeadKey(l);
    interactionCounts[key] = (interactionCounts[key] || 0) + 1;
    if (!customerLeadIdsMap[key]) {
      customerLeadIdsMap[key] = [];
    }
    customerLeadIdsMap[key].push(l.id);

    if (!uniqueLeadsMap.has(key)) {
      uniqueLeadsMap.set(key, l);
    }
  });

  const allUniqueLeads = Array.from(uniqueLeadsMap.values());
  const totalCount = allUniqueLeads.length;

  // 📄 Paginate on UNIQUE CUSTOMERS (e.g. exactly 20 unique customers per page)
  const from = (page - 1) * pageSize;
  const to = from + pageSize;
  const pagedUniqueLeads = allUniqueLeads.slice(from, to);

  // Collect all lead IDs and identity IDs belonging to the unique customers on this page
  const pageLeadIds: string[] = [];
  pagedUniqueLeads.forEach((l) => {
    const key = getLeadKey(l);
    const relatedIds = customerLeadIdsMap[key] || [l.id];
    pageLeadIds.push(...relatedIds);
  });
  const pageIdentityIds = pagedUniqueLeads
    .map((l) => l.identity_id)
    .filter(Boolean);

  // 🛡️ Task 1.4: Late Materialization of utm_data & ai_summary for the target page only
  let pageUtmDataMap: Record<string, any> = {};
  let pageAiSummaryMap: Record<string, string | null> = {};
  if (!needsDeepScan && pageLeadIds.length > 0) {
    const { data: pageDetails } = await supabase
      .from("crm_leads_v3")
      .select("id, utm_data, ai_summary")
      .in("id", pageLeadIds);

    (pageDetails || []).forEach((row: any) => {
      pageUtmDataMap[row.id] = row.utm_data;
      pageAiSummaryMap[row.id] = row.ai_summary ?? null;
    });
  }

  const convertedLeadIdSet = new Set<string>();

  if (pageIdentityIds.length > 0) {
    const { data: ownerIdentities } = await supabase
      .from("identities_v3")
      .select("id, social_links")
      .in("id", pageIdentityIds)
      .eq("category", 2);

    (ownerIdentities || []).forEach((o: any) => {
      const conv = o.social_links?.converted_from_lead_id;
      if (conv) convertedLeadIdSet.add(conv);
    });
  }

  if (pageLeadIds.length > 0) {
    const { data: convertTimelines } = await supabase
      .from("activity_timeline_v3")
      .select("target_id, metadata")
      .eq("target_entity", "LEAD")
      .in("target_id", pageLeadIds);

    (convertTimelines || []).forEach((t: any) => {
      if (t.metadata?.converted_to_owner_id && t.target_id) {
        convertedLeadIdSet.add(t.target_id);
      }
    });
  }

  const leads = pagedUniqueLeads.map((l) => {
    const key = getLeadKey(l);
    const utmData = (needsDeepScan ? l.utm_data : pageUtmDataMap[l.id]) as Record<string, any> || {};
    const aiSummary = needsDeepScan ? l.ai_summary : (pageAiSummaryMap[l.id] ?? l.ai_summary ?? null);
    const relatedIds = customerLeadIdsMap[key] || [l.id];

    const isOwner = Boolean(
      utmData.converted_to_owner_id ||
      relatedIds.some((id) => convertedLeadIdSet.has(id))
    );

    return {
      ...l,
      ai_summary: aiSummary,
      utm_data: utmData,
      note: extractLeadNote({ ...l, ai_summary: aiSummary, utm_data: utmData }),
      utm_source: utmData.utm_source || null,
      is_owner: isOwner,
      interaction_count: interactionCounts[key] || 1,
    };
  }) as unknown as LeadWithJoins[];

  // fetch deals for these leads and compute counts client-side
  let dealsCountMap: Record<string, number> = {};
  if (pageLeadIds.length > 0) {
    const { data: dealsForLeads, error: dealsErr } = await supabase
      .from("crm_deals_v3")
      .select("id, lead_id")
      .in("lead_id", pageLeadIds);

    if (!dealsErr && dealsForLeads) {
      (dealsForLeads as { lead_id: string }[]).forEach((d) => {
        dealsCountMap[d.lead_id] = (dealsCountMap[d.lead_id] || 0) + 1;
      });
    }
  }

  // attach counts to leads (aggregating deals across all leads of this customer)
  const leadsWithCounts = leads.map((l) => {
    const key = getLeadKey(l);
    const relatedIds = customerLeadIdsMap[key] || [l.id];
    const totalDeals = relatedIds.reduce((sum, id) => sum + (dealsCountMap[id] || 0), 0);
    return {
      ...l,
      deals_count: totalDeals,
    };
  });

  return {
    data: leadsWithCounts as LeadWithJoins[],
    count: totalCount,
    page,
    pageSize,
  };
}

/**
 * Fetch ONLY IDs of all leads matching the filters (no pagination)
 * Used for "Select All across pages" feature.
 * 🛡️ Optimized: Payload Diet - queries only ID column to minimize network egress and memory
 */
export async function getAllLeadIdsQuery(args: { q?: string; stage?: string; source?: string } = {}) {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  const q = (args.q ?? "").trim();
  const stage = (args.stage ?? "").trim();
  const source = (args.source ?? "").trim();

  // 🛡️ Payload Diet: If no q filter, skip inner joining identities_v3 entirely
  let query = q
    ? supabase.from("crm_leads_v3").select("id, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(id)")
    : supabase.from("crm_leads_v3").select("id");

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    query = query.eq("tenant_id", tenantId);
  }

  if (q) {
    query = query.or(
      `display_name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`,
      { foreignTable: "identities_v3" }
    );
  }
  if (stage && stage !== "ALL") {
    query = query.eq("stage", stage);
  }
  if (source && source !== "ALL") {
    query = query.eq("source", source);
  }

  const { data, error } = await query;
  if (error) throw new Error(mapDbError(error));

  return (data || []).map((l: any) => l.id);
}

/**
 * Optimized query for Kanban view, fetching all active/recent leads (limited)
 */
export async function getLeadsForKanbanQuery() {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  let query = supabase
    .from("crm_leads_v3")
    .select("id, stage, source, budget_min, budget_max, created_at, updated_at, tenant_id, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(display_name)");

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    query = query.eq("tenant_id", tenantId);
  }

  const { data, error } = await query
    .order("updated_at", { ascending: false })
    .limit(200);

  if (error) throw new Error(mapDbError(error));

  return (data || []).map((l: any) => ({
    ...l,
    full_name: decrypt(l.identity?.display_name) || "Unknown",
  })) as unknown as LeadWithJoins[];
}
// ใช้สำหรับแสดง leads รายเดียว
export async function getLeadByIdQuery(id: string): Promise<LeadWithJoins | null> {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  let query = supabase
    .from("crm_leads_v3")
    .select("id, stage, source, budget_min, budget_max, min_bedrooms, preferred_locations, ai_summary, created_at, updated_at, tenant_id, assigned_to, utm_data, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(display_name, email, phone, line_id, social_links)")
    .eq("id", id);

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    query = query.eq("tenant_id", tenantId);
  }

  const { data, error } = await query.single();

  if (error) {
    if (error && "code" in error && error.code === "PGRST116") return null;
    throw new Error(error.message);
  }
  
  const lead: any = data;
  const utmData = (lead.utm_data as Record<string, any>) || {};
  const prefs = utmData.preferences || {};
  const socialLinks = lead.identity?.social_links || {};
  return {
    ...lead,
    full_name: decrypt(lead.identity?.display_name) || "Unknown",
    email: decrypt(lead.identity?.email) || null,
    phone: decrypt(lead.identity?.phone) || null,
    line_id: decrypt(lead.identity?.line_id) || null,
    wechat_id: decrypt(socialLinks.wechat_id) || null,
    whatsapp: decrypt(socialLinks.whatsapp) || null,
    facebook_psid: decrypt(socialLinks.facebook_psid) || null,
    instagram_sid: decrypt(socialLinks.instagram_sid) || null,
    pdpa_consent: !!utmData.pdpa_consent,
    consent_date: utmData.consent_date || null,
    ai_summary_content: lead.ai_summary || null,
    
    // preferences unpacks
    preferences: prefs,
    note: extractLeadNote(lead),
    nationality: prefs.nationality || null,
    is_foreigner: !!prefs.is_foreigner,
    lead_type: prefs.lead_type || "INDIVIDUAL",
    id_card: prefs.id_card || null,
    passport: prefs.passport || null,
    preferred_property_types: prefs.property_types || (utmData.property_type ? [utmData.property_type] : null),
    min_bedrooms: lead.min_bedrooms !== null && lead.min_bedrooms !== undefined ? Number(lead.min_bedrooms) : (prefs.min_bedrooms ? Number(prefs.min_bedrooms) : null),
    min_bathrooms: prefs.min_bathrooms || null,
    min_size_sqm: prefs.min_size || null,
    max_size_sqm: prefs.max_size || null,
    num_occupants: prefs.occupants || null,
    lease_months: prefs.lease_months ? Number(prefs.lease_months) : null,
    has_pets: !!prefs.has_pets,
    need_company_registration: !!prefs.need_company,
    allow_airbnb: !!prefs.allow_airbnb,
    property_id: prefs.property_id || null,
    is_owner: Boolean(
      utmData.converted_to_owner_id ||
      socialLinks.converted_from_lead_id ||
      lead.identity?.category === 2 ||
      lead.identity?.role === "OWNER"
    ),
  } as unknown as LeadWithJoins;
}
// ใช้สำหรับแสดง leads พร้อมกับ activities
export async function getLeadWithActivitiesQuery(
  id: string,
): Promise<LeadWithActivities | null> {
  try {
    const { supabase, role, tenantId } = await requireAuthContext();
    assertStaff(role);
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;

    let query = supabase
      .from("crm_leads_v3")
      .select("id, stage, source, budget_min, budget_max, min_bedrooms, preferred_locations, ai_summary, created_at, updated_at, tenant_id, assigned_to, utm_data, identity:identities_v3!crm_leads_v3_identity_id_fkey!inner(display_name, email, phone, line_id, social_links)")
      .eq("id", id);

    if (isMultiTenant && tenantId && tenantId !== "ALL") {
      query = query.eq("tenant_id", tenantId);
    }

    const { data, error } = await query.single();

    if (error) {
      if (error && "code" in error && error.code === "PGRST116") return null;
      throw new Error(mapDbError(error));
    }
    const lead: any = data;
    
    // Fetch activities separately due to polymorphic relation
    const { data: activities } = await supabase
      .from("activity_timeline_v3")
      .select("id, activity_type, description, created_at, metadata, actor_id, actor:identities_v3!activity_timeline_v3_actor_id_fkey(display_name, avatar_url)")
      .eq("target_entity", "LEAD")
      .eq("target_id", id)
      .order("created_at", { ascending: false });

    const utmData = (lead.utm_data as Record<string, any>) || {};
    const prefs = utmData.preferences || {};
    const socialLinks = lead.identity?.social_links || {};
    const hasConvertActivity = (activities || []).some((a: any) =>
      a.metadata?.converted_to_owner_id ||
      a.description?.includes("เจ้าของทรัพย์") ||
      a.description?.includes("Property Owner")
    );
    return {
      ...lead,
      full_name: decrypt(lead.identity?.display_name) || "Unknown",
      email: decrypt(lead.identity?.email) || null,
      phone: decrypt(lead.identity?.phone) || null,
      line_id: decrypt(lead.identity?.line_id) || null,
      wechat_id: decrypt(socialLinks.wechat_id) || null,
      whatsapp: decrypt(socialLinks.whatsapp) || null,
      facebook_psid: decrypt(socialLinks.facebook_psid) || null,
      instagram_sid: decrypt(socialLinks.instagram_sid) || null,
      pdpa_consent: !!utmData.pdpa_consent,
      consent_date: utmData.consent_date || null,
      ai_summary_content: lead.ai_summary || null,
      is_owner: Boolean(
        utmData.converted_to_owner_id ||
        socialLinks.converted_from_lead_id ||
        hasConvertActivity ||
        lead.identity?.category === 2 ||
        lead.identity?.role === "OWNER"
      ),
      
      // preferences unpacks
      preferences: prefs,
      note: extractLeadNote(lead),
      nationality: prefs.nationality || null,
      is_foreigner: !!prefs.is_foreigner,
      lead_type: prefs.lead_type || "INDIVIDUAL",
      id_card: prefs.id_card || null,
      passport: prefs.passport || null,
      preferred_property_types: prefs.property_types || (utmData.property_type ? [utmData.property_type] : null),
      min_bedrooms: lead.min_bedrooms !== null && lead.min_bedrooms !== undefined ? Number(lead.min_bedrooms) : (prefs.min_bedrooms ? Number(prefs.min_bedrooms) : null),
      min_bathrooms: prefs.min_bathrooms || null,
      min_size_sqm: prefs.min_size || null,
      max_size_sqm: prefs.max_size || null,
      num_occupants: prefs.occupants || null,
      lease_months: prefs.lease_months ? Number(prefs.lease_months) : null,
      has_pets: !!prefs.has_pets,
      need_company_registration: !!prefs.need_company,
      allow_airbnb: !!prefs.allow_airbnb,
      property_id: prefs.property_id || null,
      
      lead_activities: (activities || []).map((a: any) => ({
        ...a,
        profiles: a.actor ? { full_name: a.actor.display_name, avatar_url: a.actor.avatar_url } : null,
        note: a.description,
        created_by: a.actor_id
      }))
    } as unknown as LeadWithActivities;
  } catch (error) {
    console.error("getLeadWithActivitiesQuery error:", error);
    return null;
  }
}
// ใช้สำหรับแสดง summary ของ property ที่มีใน leads
export async function getPropertySummariesByIdsQuery(ids: string[]) {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  const uniq = Array.from(new Set(ids)).filter(Boolean);
  if (uniq.length === 0) return {} as Record<string, PropertySummary>;

  let query = supabase
    .from("properties_core")
    .select(
      "id,property_type,listing_type,status,sale_price,rent_price,currency",
    )
    .is("deleted_at", null)
    .in("id", uniq);

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    query = query.eq("tenant_id", tenantId);
  }

  const { data: props, error: propsErr } = await query;

  if (propsErr) throw new Error(mapDbError(propsErr));

  const { data: covers, error: coversErr } = await supabase
    .from("property_media_v3")
    .select("property_id,url,is_cover,sort_order")
    .in("property_id", uniq)
    .eq("is_cover", true);

  if (coversErr) throw new Error(mapDbError(coversErr));

  const coverMap = new Map<string, string>();
  (covers ?? []).forEach((c: any) => {
    // ถ้ามีหลาย cover ให้เลือกตัวแรก (ปกติควรมี 1)
    if (!coverMap.has(c.property_id)) coverMap.set(c.property_id, c.url);
  });

  const out: Record<string, PropertySummary> = {};
  (props ?? []).forEach((p: any) => {
    out[p.id] = {
      id: p.id,
      title: p.title || "No Title",
      property_type: p.property_type,
      listing_type: p.listing_type,
      status: p.status,
      price: p.sale_price,
      original_price: null,
      rental_price: p.rent_price,
      original_rental_price: null,
      currency: p.currency,
      cover_url: coverMap.get(p.id) ?? null,
    };
  });

  return out;
}

// ใช้สำหรับ dashboard stats
export async function getLeadsDashboardStatsQuery() {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  // 1. Total Count
  let totalQuery = supabase
    .from("crm_leads_v3")
    .select("id", { count: "exact", head: true });

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    totalQuery = totalQuery.eq("tenant_id", tenantId);
  }
  const { count: totalLeads } = await totalQuery;

  // 2. Active Count (Not closed)
  let activeQuery = supabase
    .from("crm_leads_v3")
    .select("id", { count: "exact", head: true })
    .neq("stage", "CLOSED");

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    activeQuery = activeQuery.eq("tenant_id", tenantId);
  }
  const { count: activeLeads } = await activeQuery;

  // 3. New this month
  const now = new Date();
  const startOfMonth = new Date(
    now.getFullYear(),
    now.getMonth(),
    1,
  ).toISOString();

  let newQuery = supabase
    .from("crm_leads_v3")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startOfMonth);

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    newQuery = newQuery.eq("tenant_id", tenantId);
  }
  const { count: newLeadsMonth } = await newQuery;

  // 4. Source distribution (for Chart/Cards)
  let distributionQuery = supabase
    .from("crm_leads_v3")
    .select("stage, source");

  if (isMultiTenant && tenantId && tenantId !== "ALL") {
    distributionQuery = distributionQuery.eq("tenant_id", tenantId);
  }
  const { data: leads } = await distributionQuery;

  const byStage: Record<string, number> = {};
  const bySource: Record<string, number> = {};

  (leads || []).forEach((l) => {
    if (l.stage) byStage[l.stage] = (byStage[l.stage] || 0) + 1;
    if (l.source) bySource[l.source] = (bySource[l.source] || 0) + 1;
  });

  return {
    totalLeads: totalLeads || 0,
    activeLeads: activeLeads || 0,
    newLeadsMonth: newLeadsMonth || 0,
    byStage,
    bySource,
  };
}
