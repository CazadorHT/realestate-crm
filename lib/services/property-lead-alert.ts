import { createAdminClient } from "@/lib/supabase/admin";
import { sendAdminNotification } from "@/lib/telegram";
import { decrypt } from "@/lib/crypto";
import { redis } from "@/lib/redis";
import {
  getListingTypeFromDb,
  getPropertyTypeFromDb,
  type ListingType,
  type PropertyType,
} from "@/features/properties/labels";
import { compareAreas, normalizeAreaCanonical } from "@/lib/utils/nearby-areas";

const INACTIVE_STAGES = new Set([
  "WON",
  "LOST",
  "CLOSED",
  "CLOSED_WON",
  "CLOSED_LOST",
  "ARCHIVED",
  "SPAM",
  "CANCELLED",
  "CANCELED",
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface ExtractedLeadCriteria {
  listingType: "RENT" | "SALE" | null;
  propertyType: PropertyType | null;
  budgetMin: number | null;
  budgetMax: number | null;
  minBedrooms: number | null;
  petFriendly: boolean;
  requestedLeaseMonths: number | null;
  wantShortTerm: boolean;
  locations: string[];
  projectNames: string[];
  referencedPropertyId: string | null;
  rawText: string;
}

function extractLeadText(lead: Record<string, any>): string {
  const utm = (lead.utm_data && typeof lead.utm_data === "object" ? lead.utm_data : {}) as Record<string, any>;
  const prefs = (utm.preferences && typeof utm.preferences === "object" ? utm.preferences : {}) as Record<string, any>;
  const parts = [
    lead.ai_summary || "",
    utm.note || "",
    prefs.note || "",
    utm.message || "",
    utm.requirements || "",
    utm.details || "",
    utm.project_name || "",
    utm.property_title || "",
    utm.preferred_area || "",
    utm.area || "",
    utm.transit_station || "",
    Array.isArray(lead.preferred_locations) ? lead.preferred_locations.join(" ") : "",
    Array.isArray(prefs.locations) ? prefs.locations.join(" ") : "",
  ];
  return parts.filter(Boolean).join(" ").trim();
}

function isDepositLead(lead: Record<string, any>, rawText: string): boolean {
  const utm = (lead.utm_data && typeof lead.utm_data === "object" ? lead.utm_data : {}) as Record<string, any>;
  return (
    rawText.includes("[ฝากทรัพย์]") ||
    utm.channel === "deposit" ||
    utm.source === "deposit" ||
    utm.sub_source === "deposit" ||
    Boolean(utm.is_deposit)
  );
}

function extractLeadCriteria(lead: Record<string, any>): ExtractedLeadCriteria {
  const utm = (lead.utm_data && typeof lead.utm_data === "object" ? lead.utm_data : {}) as Record<string, any>;
  const prefs = (utm.preferences && typeof utm.preferences === "object" ? utm.preferences : {}) as Record<string, any>;
  const rawText = extractLeadText(lead);
  const lower = rawText.toLowerCase();

  // 1) Listing Type (RENT vs SALE)
  let listingType: "RENT" | "SALE" | null = null;
  const utmListing = String(utm.listing_type || utm.purpose || utm.intent || "").toUpperCase();
  if (utmListing === "RENT" || utmListing === "FOR_RENT") listingType = "RENT";
  else if (utmListing === "SALE" || utmListing === "BUY" || utmListing === "FOR_SALE") listingType = "SALE";
  else {
    const wantsBuy = /(?:ต้องการซื้อ|หาซื้อ|สนใจซื้อ|ซื้อคอนโด|ซื้อบ้าน|\bbuy\b|\bpurchase\b)/i.test(rawText);
    const wantsRent = /(?:ต้องการเช่า|หาเช่า|สนใจเช่า|เช่าคอนโด|เช่าบ้าน|ผู้เช่า|สัญญา|\brent\b|\blease\b)/i.test(rawText);
    if (wantsBuy && !wantsRent) listingType = "SALE";
    else if (wantsRent && !wantsBuy) listingType = "RENT";
  }

  // Budget fallback to infer RENT vs SALE if still null
  const budgetMin = typeof lead.budget_min === "number" && lead.budget_min > 0 ? lead.budget_min : null;
  const budgetMax = typeof lead.budget_max === "number" && lead.budget_max > 0 ? lead.budget_max : null;
  if (!listingType && budgetMax) {
    if (budgetMax <= 350_000) listingType = "RENT";
    else if (budgetMax >= 1_000_000) listingType = "SALE";
  }

  // 2) Property Type
  const VALID_PROP_TYPES = [
    "CONDO",
    "HOUSE",
    "TOWNHOME",
    "LAND",
    "COMMERCIAL_BUILDING",
    "WAREHOUSE",
    "OFFICE_BUILDING",
    "VILLA",
    "POOL_VILLA",
    "HOME_OFFICE",
  ];
  let propertyType: PropertyType | null = null;
  const firstPrefType =
    Array.isArray(prefs.property_types) && prefs.property_types.length > 0
      ? String(prefs.property_types[0] || "").toUpperCase()
      : "";
  const utmPropType = String(
    utm.preferred_property_type || utm.target_property_type || firstPrefType || "",
  ).toUpperCase();
  if (VALID_PROP_TYPES.includes(utmPropType)) {
    propertyType = utmPropType as PropertyType;
  } else if (/พูลวิลล่า|pool\s*villa/i.test(rawText)) propertyType = "POOL_VILLA";
  else if (/โฮมออฟฟิศ|home\s*office/i.test(rawText)) propertyType = "HOME_OFFICE";
  else if (/ออฟฟิศ|สำนักงาน|\boffice\b/i.test(rawText)) propertyType = "OFFICE_BUILDING";
  else if (/อาคารพาณิชย์|ตึกแถว|\bshophouse\b|\bcommercial\b/i.test(rawText)) propertyType = "COMMERCIAL_BUILDING";
  else if (/โกดัง|คลังสินค้า|\bwarehouse\b/i.test(rawText)) propertyType = "WAREHOUSE";
  else if (/ที่ดิน|\bland\b/i.test(rawText)) propertyType = "LAND";
  else if (/ทาวน์โฮม|ทาวน์เฮาส์|\btownhome\b|\btownhouse\b/i.test(rawText)) propertyType = "TOWNHOME";
  else if (/บ้านเดี่ยว|บ้านเช่า|หาบ้าน|\bhouse\b/i.test(rawText)) propertyType = "HOUSE";
  else if (/วิลล่า|\bvilla\b/i.test(rawText)) propertyType = "VILLA";
  else if (/คอนโด|\bcondo\b/i.test(rawText)) propertyType = "CONDO";

  // 3) Bedrooms
  let minBedrooms: number | null =
    typeof lead.min_bedrooms === "number" && lead.min_bedrooms >= 0 ? lead.min_bedrooms : null;
  if (minBedrooms === null) {
    const bedMatch = rawText.match(/(\d)\s*(?:ห้องนอน|นอน|\bbed(?:room)?s?\b|\bbr\b)/i);
    if (bedMatch?.[1]) minBedrooms = parseInt(bedMatch[1], 10);
    else if (/สตูดิโอ|\bstudio\b/i.test(rawText)) minBedrooms = 0;
  }

  // 4) Pet Friendly (strict negation check)
  const noPets =
    /(?:ไม่มี|ไม่รับ|ไม่เลี้ยง|ห้าม|งด|ปลอด)[^\n]{0,12}(?:สัตว์เลี้ยง|สัตว์|หมา|แมว)|\bno\s*pets?\b/i.test(
      rawText,
    );
  const petFriendly =
    !noPets &&
    (Boolean(utm.pet_friendly) ||
      Boolean(prefs.has_pets) ||
      /(?:เลี้ยงสัตว์ได้|รับสัตว์เลี้ยง|pet[\s-]?friendly|มีสัตว์เลี้ยง|เลี้ยงหมา|เลี้ยงแมว|น้องหมา|น้องแมว)/i.test(
        rawText,
      ));

  // 5) Short-Term / Minimum Contract Months
  const sanitizedLease = rawText.replace(
    /(?:ประกัน|มัดจำ|ล่วงหน้า|deposit|advance)\s*[:：]?\s*\d{1,2}\s*(?:เดือน|ด\.|months?|mo\.?)/gi,
    " ",
  );
  let requestedLeaseMonths: number | null =
    typeof prefs.lease_months === "number" && prefs.lease_months > 0
      ? prefs.lease_months
      : typeof utm.min_contract_months === "number" && utm.min_contract_months > 0
        ? utm.min_contract_months
        : typeof utm.lease_months === "number" && utm.lease_months > 0
          ? utm.lease_months
          : null;
  if (requestedLeaseMonths === null) {
    const mMatch =
      sanitizedLease.match(
        /(?:สัญญา(?:เช่า)?(?:\s*ระยะสั้น)?|เช่าขั้นต่ำ|ขั้นต่ำ|เช่า|อยู่|พัก)\s*[:：]?\s*(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?(?:เดือน|ด\.)/i,
      ) ??
      sanitizedLease.match(
        /(?:contract|lease|stay|term|rent(?:al)?)\s*(?:of|for)?\s*[:：]?\s*(\d{1,2})\s*(?:months?|mo\.?)\b/i,
      ) ??
      sanitizedLease.match(/(?:^|\s)(\d{1,2})\s*(?:เดือน|ด\.|个月)(?:\s|$|[,.!?/])/i);
    if (mMatch?.[1]) {
      const m = parseInt(mMatch[1], 10);
      if (m >= 1 && m <= 36) requestedLeaseMonths = m;
    }
  }
  const noShortTerm =
    /(?:ไม่รับ|ไม่เอา|ไม่เช่า|ห้าม|งด)[^\n]{0,12}(?:เช่าระยะสั้น|ระยะสั้น|สัญญาสั้น)|\bno\s*short[\s-]?term\b/i.test(
      sanitizedLease,
    );
  const wantShortTerm =
    !noShortTerm &&
    ((requestedLeaseMonths !== null && requestedLeaseMonths < 12) ||
      /(?:เช่าระยะสั้น|ระยะสั้น|สัญญาสั้น|เช่ารายเดือน|short[\s-]?term|短租)/i.test(sanitizedLease));

  // 6) Preferred Locations & Project Names
  const locations = new Set<string>();
  if (Array.isArray(lead.preferred_locations)) {
    for (const loc of lead.preferred_locations) {
      if (typeof loc === "string" && loc.trim()) locations.add(loc.trim());
    }
  }
  if (typeof utm.preferred_area === "string" && utm.preferred_area.trim()) {
    locations.add(utm.preferred_area.trim());
  }
  if (typeof utm.area === "string" && utm.area.trim()) {
    locations.add(utm.area.trim());
  }
  if (typeof utm.transit_station === "string" && utm.transit_station.trim()) {
    locations.add(utm.transit_station.trim());
  }

  const projectNames: string[] = [];
  if (typeof utm.project_name === "string" && utm.project_name.trim().length >= 3) {
    projectNames.push(utm.project_name.trim());
  }
  if (typeof utm.property_title === "string" && utm.property_title.trim().length >= 3) {
    projectNames.push(utm.property_title.trim());
  }

  const referencedPropertyId =
    (typeof utm.property_id === "string" && utm.property_id.trim()) ||
    (typeof prefs.property_id === "string" && prefs.property_id.trim()) ||
    null;

  return {
    listingType,
    propertyType,
    budgetMin,
    budgetMax,
    minBedrooms,
    petFriendly,
    requestedLeaseMonths,
    wantShortTerm,
    locations: Array.from(locations),
    projectNames,
    referencedPropertyId,
    rawText: lower,
  };
}

interface MatchedLeadHit {
  leadId: string;
  customerName: string;
  phone: string | null;
  assignedTo: string | null;
  budgetMax: number | null;
  score: number;
  locationMatchLabel: string;
  reasons: string[];
}

const ACTIVE_LEADS_CACHE_TTL_SEC = 300; // 5 minutes (cuts Supabase egress on bulk property imports)
const ALERT_DEDUPE_TTL_SEC = 86400; // 24 hours (prevents Telegram spam on DRAFT <-> ACTIVE toggles)

type RefPropCoordEntry = {
  projectId: string | null;
  projectName: string;
  area: string;
  lat: number | null;
  lng: number | null;
};

interface CachedLeadsSnapshot {
  leads: Array<Record<string, any>>;
  refPropCoords: Record<string, RefPropCoordEntry>;
}

/**
 * Invalidate the active leads Redis cache immediately when a lead is created or updated.
 */
export async function invalidateActiveLeadsMatchCache(tenantId?: string | null) {
  if (!redis) return;
  try {
    const keys = [`vcc_active_leads_match_v2:all`];
    if (tenantId) keys.push(`vcc_active_leads_match_v2:${tenantId}`);
    await redis.del(...keys);
  } catch {
    // Non-critical
  }
}

/**
 * 🔔 New Property -> Active Leads Instant Telegram Alert
 * Evaluates a newly created / activated property against active CRM leads.
 * Matches exact project, nearby project (<= 1.5km), exact area/station, OR neighboring area,
 * while strictly enforcing core conditions (listing type, property type, budget, bedrooms, pets, short-term lease).
 */
export async function notifyMatchingLeadsForNewProperty(params: {
  propertyId: string;
  tenantId?: string | null;
}): Promise<{ matchedCount: number; notified: boolean }> {
  // 🛡️ Dedupe: prevent duplicate Telegram spam if admin toggles DRAFT <-> ACTIVE within 24h
  const dedupeKey = `vcc_lead_alert_sent:${params.propertyId}`;
  if (redis) {
    try {
      const alreadySent = await redis.get(dedupeKey);
      if (alreadySent) {
        return { matchedCount: 0, notified: false };
      }
    } catch {
      // Proceed if Redis read fails
    }
  }

  const supabase = createAdminClient();

  // 1) Fetch newly created/activated property with full details + project coords
  const { data: prop, error: propError } = await supabase
    .from("properties_core")
    .select(
      `
      id,
      slug,
      tenant_id,
      project_id,
      status,
      listing_type,
      property_type,
      sale_price,
      rent_price,
      bedrooms,
      bathrooms,
      floor_area,
      properties_details (
        title,
        address_info,
        pricing_details,
        amenities,
        transit_info,
        meta_data
      ),
      projects (
        id,
        name,
        latitude,
        longitude
      )
    `,
    )
    .eq("id", params.propertyId)
    .maybeSingle();

  if (propError || !prop) {
    console.warn("[LeadMatchAlert] Property not found:", propError?.message);
    return { matchedCount: 0, notified: false };
  }

  // Only alert for ACTIVE properties (status === 1)
  if (prop.status !== 1) {
    return { matchedCount: 0, notified: false };
  }

  const detailsRaw = Array.isArray((prop as any).properties_details)
    ? (prop as any).properties_details[0]
    : (prop as any).properties_details;
  const details = (detailsRaw || {}) as Record<string, any>;
  const projectRaw = Array.isArray((prop as any).projects)
    ? (prop as any).projects[0]
    : (prop as any).projects;
  const project = (projectRaw || null) as {
    id?: string;
    name?: { th?: string | null; en?: string | null } | string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  const projectNameTh = typeof project?.name === "string" ? project.name : project?.name?.th || null;
  const projectNameEn = typeof project?.name === "object" && project?.name ? project.name.en || null : null;

  const propListingType: ListingType = getListingTypeFromDb(prop.listing_type);
  const propType: PropertyType = getPropertyTypeFromDb(prop.property_type);
  const salePrice = prop.sale_price ? Number(prop.sale_price) : null;
  const rentPrice = prop.rent_price ? Number(prop.rent_price) : null;
  const bedrooms = prop.bedrooms !== null && prop.bedrooms !== undefined ? Number(prop.bedrooms) : null;
  const sizeSqm = prop.floor_area ? Number(prop.floor_area) : null;

  const titleObj = details.title;
  const propTitle =
    typeof titleObj === "string"
      ? titleObj
      : titleObj?.th || titleObj?.en || "ทรัพย์ใหม่ VCC Asset";

  const addr = (details.address_info || {}) as Record<string, any>;
  const propArea = String(addr.popular_area || addr.district || "").trim();
  const propDistrict = String(addr.district || "").trim();
  const propPricing = (details.pricing_details || {}) as Record<string, any>;
  const propAmenities = (details.amenities || {}) as Record<string, any>;

  const propMinMonths: number | null =
    typeof propPricing.min_contract_months === "number" && propPricing.min_contract_months > 0
      ? propPricing.min_contract_months
      : null;
  const propAllowsShortTerm =
    Boolean(propAmenities.allow_airbnb) ||
    Boolean(propAmenities.has_flexible_lease) ||
    (propMinMonths !== null && propMinMonths < 12);
  const propPetFriendly = Boolean(propAmenities.is_pet_friendly);

  const propStations: string[] = [];
  if (propAmenities.transit_station_name) {
    propStations.push(String(propAmenities.transit_station_name).toLowerCase());
  }
  const propTransitInfo = details.transit_info;
  if (propTransitInfo && typeof propTransitInfo === "object" && !Array.isArray(propTransitInfo)) {
    if (propTransitInfo.transit_station_name) {
      propStations.push(String(propTransitInfo.transit_station_name).toLowerCase());
    }
    if (propTransitInfo.transit_station_name_en) {
      propStations.push(String(propTransitInfo.transit_station_name_en).toLowerCase());
    }
  }
  const rawTransitList = Array.isArray(propTransitInfo)
    ? propTransitInfo
    : Array.isArray(propTransitInfo?.transits)
      ? propTransitInfo.transits
      : Array.isArray(propTransitInfo?.nearby_transits)
        ? propTransitInfo.nearby_transits
        : [];
  for (const tr of rawTransitList) {
    if (tr?.station_name) propStations.push(String(tr.station_name).toLowerCase());
    if (tr?.station_name_en) propStations.push(String(tr.station_name_en).toLowerCase());
  }

  const propProjectNames = [projectNameTh, projectNameEn]
    .filter((n): n is string => Boolean(n && n.trim().length >= 3))
    .map((n) => n.trim().toLowerCase());

  const propLat = typeof project?.latitude === "number" ? project.latitude : null;
  const propLng = typeof project?.longitude === "number" ? project.longitude : null;

  // 2) Fetch active leads + referenced project coords in same tenant (90-day window, SQL-filtered, Redis-cached 5 min)
  const targetTenantId = params.tenantId || prop.tenant_id;
  const leadsCacheKey = `vcc_active_leads_match_v2:${targetTenantId || "all"}`;
  let leadRows: Array<Record<string, any>> | null = null;
  let refPropProjectCoords = new Map<string, RefPropCoordEntry>();

  if (redis) {
    try {
      const cached = await redis.get<CachedLeadsSnapshot>(leadsCacheKey);
      if (cached && Array.isArray(cached.leads)) {
        leadRows = cached.leads;
        if (cached.refPropCoords && typeof cached.refPropCoords === "object") {
          refPropProjectCoords = new Map(Object.entries(cached.refPropCoords));
        }
      }
    } catch {
      // Fallback to Supabase
    }
  }

  if (!leadRows) {
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    let leadQuery = supabase
      .from("crm_leads_v3")
      .select(
        `
        id,
        identity_id,
        stage,
        status,
        source,
        budget_min,
        budget_max,
        min_bedrooms,
        preferred_locations,
        ai_summary,
        utm_data,
        assigned_to,
        tenant_id,
        identity:identities_v3!crm_leads_v3_identity_id_fkey(id, display_name, phone, email)
      `,
      )
      .gte("updated_at", ninetyDaysAgo)
      .not("stage", "in", "(WON,LOST,CLOSED,CLOSED_WON,CLOSED_LOST,ARCHIVED,SPAM,CANCELLED,CANCELED)")
      .order("updated_at", { ascending: false })
      .limit(120);

    if (targetTenantId) {
      leadQuery = leadQuery.eq("tenant_id", targetTenantId);
    }

    const { data: fetchedRows, error: leadErr } = await leadQuery;
    if (leadErr || !fetchedRows || fetchedRows.length === 0) {
      return { matchedCount: 0, notified: false };
    }
    leadRows = fetchedRows as Array<Record<string, any>>;

    // Preload referenced property project coordinates ONCE per cache miss (covers both utm.property_id & utm.preferences.property_id)
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const refPropIds = new Set<string>();
    for (const l of leadRows) {
      const utm = (l.utm_data && typeof l.utm_data === "object" ? l.utm_data : {}) as Record<string, any>;
      const prefs = (utm.preferences && typeof utm.preferences === "object" ? utm.preferences : {}) as Record<string, any>;
      const pid =
        (typeof utm.property_id === "string" && utm.property_id.trim()) ||
        (typeof prefs.property_id === "string" && prefs.property_id.trim()) ||
        "";
      if (pid && UUID_RE.test(pid)) refPropIds.add(pid);
    }

    if (refPropIds.size > 0) {
      const { data: refProps } = await supabase
        .from("properties_core")
        .select("id, project_id, properties_details(address_info), projects(id, name, latitude, longitude)")
        .in("id", Array.from(refPropIds).slice(0, 100));

      for (const rp of refProps || []) {
        const rpDetails = Array.isArray((rp as any).properties_details)
          ? (rp as any).properties_details[0]
          : (rp as any).properties_details;
        const rpProj = Array.isArray((rp as any).projects)
          ? (rp as any).projects[0]
          : (rp as any).projects;
        const rpProjName =
          typeof rpProj?.name === "string"
            ? rpProj.name
            : rpProj?.name?.en || rpProj?.name?.th || rpProj?.name_en || rpProj?.name_th || "";
        refPropProjectCoords.set(rp.id, {
          projectId: rp.project_id || null,
          projectName: rpProjName,
          area: rpDetails?.address_info?.popular_area || rpDetails?.address_info?.district || "",
          lat: typeof rpProj?.latitude === "number" ? rpProj.latitude : null,
          lng: typeof rpProj?.longitude === "number" ? rpProj.longitude : null,
        });
      }
    }

    if (redis) {
      try {
        const snapshot: CachedLeadsSnapshot = {
          leads: leadRows,
          refPropCoords: Object.fromEntries(refPropProjectCoords),
        };
        await redis.set(leadsCacheKey, snapshot, { ex: ACTIVE_LEADS_CACHE_TTL_SEC });
      } catch {
        // Ignore Redis write failure
      }
    }
  }

  if (!leadRows || leadRows.length === 0) {
    return { matchedCount: 0, notified: false };
  }

  // 3) Evaluate each active lead with STRICT core-condition gates
  const hits: MatchedLeadHit[] = [];

  for (const lead of leadRows as Array<Record<string, any>>) {
    const stage = String(lead.stage || "").toUpperCase();
    const status = String(lead.status || "").toUpperCase();
    if (INACTIVE_STAGES.has(stage) || INACTIVE_STAGES.has(status)) continue;

    const criteria = extractLeadCriteria(lead);
    if (isDepositLead(lead, criteria.rawText)) continue;

    // Must have at least ONE concrete requirement (budget, location, project, bedrooms, pet, or short-term)
    const hasAnyCriteria =
      Boolean(criteria.budgetMax) ||
      criteria.locations.length > 0 ||
      criteria.projectNames.length > 0 ||
      Boolean(criteria.referencedPropertyId) ||
      criteria.minBedrooms !== null ||
      criteria.petFriendly ||
      criteria.wantShortTerm;
    if (!hasAnyCriteria) continue;

    // --- STRICT GATE 1: Listing Type (RENT vs SALE) ---
    const supportsRent = propListingType === "RENT" || propListingType === "SALE_AND_RENT";
    const supportsSale = propListingType === "SALE" || propListingType === "SALE_AND_RENT";
    if (criteria.listingType === "RENT" && !supportsRent) continue;
    if (criteria.listingType === "SALE" && !supportsSale) continue;

    // --- STRICT GATE 2: Property Type ---
    if (criteria.propertyType && criteria.propertyType !== propType) {
      // Allow VILLA <-> POOL_VILLA compatibility
      const villaCompat =
        (criteria.propertyType === "VILLA" && propType === "POOL_VILLA") ||
        (criteria.propertyType === "POOL_VILLA" && propType === "VILLA");
      if (!villaCompat) continue;
    }

    // --- STRICT GATE 3: Budget ---
    const activePrice =
      criteria.listingType === "SALE"
        ? salePrice
        : criteria.listingType === "RENT"
          ? rentPrice
          : rentPrice || salePrice;

    const reasons: string[] = [];
    let score = 0;

    if (criteria.budgetMax) {
      if (!activePrice || activePrice <= 0) continue;
      if (activePrice > criteria.budgetMax * 1.1) continue; // Strict: max +10% tolerance
      if (criteria.budgetMin && activePrice < criteria.budgetMin * 0.85) continue;
      if (activePrice <= criteria.budgetMax) {
        score += 30;
        reasons.push("อยู่ในงบ");
      } else {
        score += 18;
        reasons.push("ใกล้เคียงงบ (+≤10%)");
      }
    }

    // --- STRICT GATE 4: Bedrooms ---
    if (criteria.minBedrooms !== null && bedrooms !== null) {
      if (bedrooms < criteria.minBedrooms || bedrooms > criteria.minBedrooms + 1) continue;
      score += bedrooms === criteria.minBedrooms ? 20 : 10;
      reasons.push(`${bedrooms} ห้องนอนตรงสเปก`);
    }

    // --- STRICT GATE 5: Pet Friendly ---
    if (criteria.petFriendly) {
      if (!propPetFriendly) continue;
      score += 20;
      reasons.push("🐾 เลี้ยงสัตว์ได้");
    }

    // --- STRICT GATE 6: Short-Term Lease / Minimum Contract ---
    if (
      criteria.listingType !== "SALE" &&
      (criteria.wantShortTerm || (criteria.requestedLeaseMonths !== null && criteria.requestedLeaseMonths < 12))
    ) {
      if (!propAllowsShortTerm) continue;
      if (
        criteria.requestedLeaseMonths !== null &&
        propMinMonths !== null &&
        propMinMonths > criteria.requestedLeaseMonths
      ) {
        continue;
      }
      score += 25;
      reasons.push(propMinMonths ? `📅 รับขั้นต่ำ ${propMinMonths} ด.` : "📅 รับเช่าระยะสั้น");
    }

    // --- LOCATION / PROJECT MATCH (Exact Project, Nearby Project <= 1.5km, Exact Area, Neighboring Area) ---
    let locationMatchLabel = "";
    let locationScore = 0;

    const refInfo = criteria.referencedPropertyId
      ? refPropProjectCoords.get(criteria.referencedPropertyId)
      : undefined;

    // A) Exact Project match
    const isSameProjectId = Boolean(prop.project_id && refInfo?.projectId && prop.project_id === refInfo.projectId);
    const isSameProjectName = propProjectNames.some(
      (pn) =>
        criteria.rawText.includes(pn) ||
        criteria.projectNames.some((lpn) => lpn.toLowerCase().includes(pn) || pn.includes(lpn.toLowerCase())),
    );

    if (isSameProjectId || isSameProjectName) {
      locationScore = 50;
      locationMatchLabel = `🎯 ตรงโครงการ (${projectNameEn || projectNameTh || "เดียวกัน"})`;
    }

    // B) Nearby Project within 1.5 km
    if (
      locationScore === 0 &&
      propLat !== null &&
      propLng !== null &&
      refInfo?.lat !== null &&
      refInfo?.lat !== undefined &&
      refInfo?.lng !== null &&
      refInfo?.lng !== undefined
    ) {
      const distKm = haversineKm(propLat, propLng, refInfo.lat, refInfo.lng);
      if (distKm <= 1.5) {
        locationScore = 40;
        locationMatchLabel = `🏢 โครงการใกล้เคียง (${distKm.toFixed(1)} กม. จาก ${refInfo.projectName || "โครงการที่สนใจ"})`;
      }
    }

    // C) Exact Area / Transit Station match
    const leadLocationCandidates = [...criteria.locations];
    if (refInfo?.area) leadLocationCandidates.push(refInfo.area);

    if (locationScore === 0 && propArea) {
      // Check explicit locations first
      for (const loc of leadLocationCandidates) {
        const cmp = compareAreas(loc, propArea) || (propDistrict ? compareAreas(loc, propDistrict) : null);
        if (cmp === "EXACT") {
          locationScore = 35;
          locationMatchLabel = `📍 ตรงย่าน (${propArea})`;
          break;
        }
        const locLower = loc.toLowerCase();
        if (propStations.some((st) => st.includes(locLower) || locLower.includes(st))) {
          locationScore = 35;
          locationMatchLabel = `🚆 ตรงสถานี (${loc})`;
          break;
        }
      }

      // Check free-text mention of exact area
      if (locationScore === 0) {
        const canonPropArea = normalizeAreaCanonical(propArea).toLowerCase();
        if (canonPropArea.length >= 2 && criteria.rawText.includes(canonPropArea)) {
          locationScore = 35;
          locationMatchLabel = `📍 ตรงย่าน (${propArea})`;
        }
      }
    }

    // D) Neighboring Area match
    if (locationScore === 0 && propArea && leadLocationCandidates.length > 0) {
      for (const loc of leadLocationCandidates) {
        const cmp = compareAreas(loc, propArea);
        if (cmp === "NEARBY") {
          locationScore = 25;
          locationMatchLabel = `🗺️ ย่านใกล้เคียง (${propArea} ใกล้ ${loc})`;
          break;
        }
      }
    }

    // If the lead specified any location/project, require a location/project match!
    const leadSpecifiedLocation =
      leadLocationCandidates.length > 0 || criteria.projectNames.length > 0 || Boolean(refInfo);
    if (leadSpecifiedLocation && locationScore === 0) {
      continue;
    }

    score += locationScore;
    if (score < 40) continue; // Minimum quality bar to avoid noisy alerts

    const identity = Array.isArray(lead.identity) ? lead.identity[0] : lead.identity;
    const customerName = decrypt(identity?.display_name) || "ลูกค้า CRM";
    const phone = decrypt(identity?.phone) || null;

    hits.push({
      leadId: String(lead.id),
      customerName,
      phone,
      assignedTo: lead.assigned_to ? String(lead.assigned_to) : null,
      budgetMax: criteria.budgetMax,
      score,
      locationMatchLabel: locationMatchLabel || `📍 ${propArea || "เงื่อนไขตรงสเปก"}`,
      reasons,
    });
  }

  if (hits.length === 0) {
    return { matchedCount: 0, notified: false };
  }

  // Sort by highest match score & deduplicate by customer name/phone
  const seenCustomers = new Set<string>();
  const topHits = hits
    .sort((a, b) => b.score - a.score)
    .filter((h) => {
      const key = (h.phone || h.customerName).toLowerCase().trim();
      if (seenCustomers.has(key)) return false;
      seenCustomers.add(key);
      return true;
    })
    .slice(0, 5);

  // 4) Format Telegram Alert Message
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");
  const propSlug = String(prop.slug || details.meta_data?.slug || prop.id);
  const propUrl = `${siteUrl}/properties/${propSlug}`;
  const priceParts: string[] = [];
  if (rentPrice) priceParts.push(`เช่า ฿${rentPrice.toLocaleString()}/ด.`);
  if (salePrice) priceParts.push(`ขาย ฿${(salePrice / 1_000_000).toFixed(2).replace(/\.00$/, "")} ลบ.`);
  const specParts = [
    bedrooms !== null ? `${bedrooms} นอน` : "",
    sizeSqm ? `${sizeSqm} ตร.ม.` : "",
    propMinMonths && propMinMonths <= 6 ? `รับขั้นต่ำ ${propMinMonths} ด.` : "",
    propPetFriendly ? "🐾 Pet-Friendly" : "",
  ].filter(Boolean);

  const buildLeadsMessage = (hits: typeof topHits) => {
    const leadsBlock = hits
      .map((h, i) => {
        const budgetTxt = h.budgetMax ? ` | งบ ≤ ฿${h.budgetMax.toLocaleString()}` : "";
        const phoneTxt = h.phone ? ` (${escapeHtml(h.phone)})` : "";
        const reasonsTxt = h.reasons.length > 0 ? `\n   ✅ ${escapeHtml(h.reasons.join(" • "))}` : "";
        const crmLeadUrl = `${siteUrl}/protected/leads?q=${encodeURIComponent(h.phone || h.customerName)}`;
        return (
          `<b>${i + 1}. ${escapeHtml(h.customerName)}</b>${phoneTxt}${budgetTxt}\n` +
          `   ${escapeHtml(h.locationMatchLabel)}${reasonsTxt}\n` +
          `   🔗 <a href="${crmLeadUrl}">เปิดดู Lead ใน CRM</a>`
        );
      })
      .join("\n\n");

    return (
      `🎯 <b>ทรัพย์ใหม่ตรงสเปกลูกค้า Lead! (${hits.length} ราย)</b>\n\n` +
      `🏠 <b>${escapeHtml(propTitle)}</b>\n` +
      `💰 ${escapeHtml(priceParts.join(" / ") || "สอบถามราคา")}` +
      `${specParts.length > 0 ? ` | 📐 ${escapeHtml(specParts.join(" • "))}` : ""}\n` +
      `${propArea ? `📍 ย่าน: ${escapeHtml(propArea)}\n` : ""}` +
      `🔗 <a href="${propUrl}">เปิดดูหน้าทรัพย์</a>\n\n` +
      `👥 <b>ลูกค้าที่เงื่อนไขตรงกัน:</b>\n${leadsBlock}`
    );
  };

  // Send full summary to Admin Group
  await sendAdminNotification(buildLeadsMessage(topHits), { parseMode: "HTML" });

  // Mark dedupe key for 24h so repeated edits/toggles don't spam Telegram
  if (redis) {
    try {
      await redis.set(dedupeKey, "1", { ex: ALERT_DEDUPE_TTL_SEC });
    } catch {
      // Ignore Redis write failure
    }
  }

  // Notify each assigned agent ONLY with their own leads (prevents cross-agent PII leak)
  const assignedIds = Array.from(
    new Set(topHits.map((h) => h.assignedTo).filter((id): id is string => Boolean(id))),
  );
  if (assignedIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, telegram_id")
      .in("id", assignedIds)
      .not("telegram_id", "is", null);

    const adminGroupId = process.env.TELEGRAM_ADMIN_GROUP_ID;
    for (const prof of profiles || []) {
      if (prof.telegram_id && prof.telegram_id !== adminGroupId) {
        const ownHits = topHits.filter((h) => h.assignedTo === prof.id);
        if (ownHits.length === 0) continue;
        await sendAdminNotification(buildLeadsMessage(ownHits), {
          chatId: prof.telegram_id,
          parseMode: "HTML",
        });
      }
    }
  }

  return { matchedCount: topHits.length, notified: true };
}

/**
 * 🔔 Reverse Flow: New Lead -> Instant Top-Matching Active Properties -> Telegram Alert
 * Runs post-response via Next.js after() when a new Lead is created (CRM or Saved Search Alert).
 * Caches active properties snapshot in Redis (5 min) for ultra-low Supabase egress.
 */
export async function notifyMatchingPropertiesForNewLead(params: {
  leadId: string;
  tenantId?: string | null;
}): Promise<{ matchedCount: number; notified: boolean }> {
  const dedupeKey = `vcc_new_lead_match_sent:${params.leadId}`;
  if (redis) {
    try {
      const alreadySent = await redis.get(dedupeKey);
      if (alreadySent) return { matchedCount: 0, notified: false };
    } catch {
      // Proceed
    }
  }

  const supabase = createAdminClient();

  const { data: lead, error: leadErr } = await supabase
    .from("crm_leads_v3")
    .select(
      `
      id,
      stage,
      status,
      source,
      budget_min,
      budget_max,
      min_bedrooms,
      preferred_locations,
      ai_summary,
      utm_data,
      assigned_to,
      tenant_id,
      identity:identities_v3!crm_leads_v3_identity_id_fkey(id, display_name, phone, email)
    `,
    )
    .eq("id", params.leadId)
    .maybeSingle();

  if (leadErr || !lead) return { matchedCount: 0, notified: false };

  const criteria = extractLeadCriteria(lead as Record<string, any>);
  if (isDepositLead(lead as Record<string, any>, criteria.rawText)) {
    return { matchedCount: 0, notified: false };
  }

  const hasAnyCriteria =
    Boolean(criteria.budgetMax) ||
    criteria.locations.length > 0 ||
    criteria.projectNames.length > 0 ||
    criteria.minBedrooms !== null ||
    criteria.petFriendly ||
    criteria.wantShortTerm;
  if (!hasAnyCriteria) return { matchedCount: 0, notified: false };

  // Load active properties snapshot scoped by tenantId (Redis-cached 5 min)
  const effectiveTenantId = params.tenantId || (lead as any)?.tenant_id || null;
  const propsCacheKey = effectiveTenantId
    ? `vcc_active_props_lead_match_v2:${effectiveTenantId}`
    : "vcc_active_props_lead_match_v2:all";
  let propRows: Array<Record<string, any>> | null = null;
  if (redis) {
    try {
      const cached = await redis.get<Array<Record<string, any>>>(propsCacheKey);
      if (Array.isArray(cached)) propRows = cached;
    } catch {
      // Fallback
    }
  }

  if (!propRows) {
    let propQuery = supabase
      .from("properties_core")
      .select(
        `
        id,
        slug,
        project_id,
        status,
        listing_type,
        property_type,
        sale_price,
        rent_price,
        bedrooms,
        floor_area,
        properties_details (
          title,
          address_info,
          pricing_details,
          amenities,
          meta_data
        ),
        projects (
          name
        )
      `,
      )
      .eq("status", 1)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(200);

    if (effectiveTenantId) {
      propQuery = propQuery.eq("tenant_id", effectiveTenantId);
    }

    const { data: rows, error: propErr } = await propQuery;

    if (propErr || !rows || rows.length === 0) return { matchedCount: 0, notified: false };
    propRows = rows as Array<Record<string, any>>;

    if (redis) {
      try {
        await redis.set(propsCacheKey, propRows, { ex: ACTIVE_LEADS_CACHE_TTL_SEC });
      } catch {
        // Ignore
      }
    }
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");

  const matchedProps = propRows
    .map((prop) => {
      const detailsRaw = Array.isArray(prop.properties_details)
        ? prop.properties_details[0]
        : prop.properties_details;
      const details = (detailsRaw || {}) as Record<string, any>;
      const projRaw = Array.isArray(prop.projects) ? prop.projects[0] : prop.projects;
      const project = (projRaw || null) as { name?: { th?: string | null; en?: string | null } | string | null } | null;
      const projLabel =
        typeof project?.name === "string"
          ? project.name
          : project?.name?.en || project?.name?.th || null;

      const propListingType: ListingType = getListingTypeFromDb(prop.listing_type);
      const propType: PropertyType = getPropertyTypeFromDb(prop.property_type);
      const salePrice = prop.sale_price ? Number(prop.sale_price) : null;
      const rentPrice = prop.rent_price ? Number(prop.rent_price) : null;
      const bedrooms = prop.bedrooms !== null && prop.bedrooms !== undefined ? Number(prop.bedrooms) : null;
      const sizeSqm = prop.floor_area ? Number(prop.floor_area) : null;

      const supportsRent = propListingType === "RENT" || propListingType === "SALE_AND_RENT";
      const supportsSale = propListingType === "SALE" || propListingType === "SALE_AND_RENT";
      if (criteria.listingType === "RENT" && !supportsRent) return null;
      if (criteria.listingType === "SALE" && !supportsSale) return null;

      if (criteria.propertyType && criteria.propertyType !== propType) {
        const villaCompat =
          (criteria.propertyType === "VILLA" && propType === "POOL_VILLA") ||
          (criteria.propertyType === "POOL_VILLA" && propType === "VILLA");
        if (!villaCompat) return null;
      }

      const activePrice =
        criteria.listingType === "SALE"
          ? salePrice
          : criteria.listingType === "RENT"
            ? rentPrice
            : rentPrice || salePrice;

      let score = 0;
      const reasons: string[] = [];

      if (criteria.budgetMax) {
        if (!activePrice || activePrice <= 0 || activePrice > criteria.budgetMax * 1.1) return null;
        if (criteria.budgetMin && activePrice < criteria.budgetMin * 0.85) return null;
        score += activePrice <= criteria.budgetMax ? 30 : 18;
        reasons.push(activePrice <= criteria.budgetMax ? "อยู่ในงบ" : "ใกล้เคียงงบ");
      }

      if (criteria.minBedrooms !== null && bedrooms !== null) {
        if (bedrooms < criteria.minBedrooms || bedrooms > criteria.minBedrooms + 1) return null;
        score += bedrooms === criteria.minBedrooms ? 20 : 10;
        reasons.push(`${bedrooms} นอน`);
      }

      const propPricing = (details.pricing_details || {}) as Record<string, any>;
      const propAmenities = (details.amenities || {}) as Record<string, any>;
      const propPetFriendly = Boolean(propAmenities.is_pet_friendly);
      const propMinMonths: number | null =
        typeof propPricing.min_contract_months === "number" && propPricing.min_contract_months > 0
          ? propPricing.min_contract_months
          : null;
      const propAllowsShortTerm =
        Boolean(propAmenities.allow_airbnb) ||
        Boolean(propAmenities.has_flexible_lease) ||
        (propMinMonths !== null && propMinMonths < 12);

      if (criteria.petFriendly) {
        if (!propPetFriendly) return null;
        score += 20;
        reasons.push("🐾 เลี้ยงสัตว์ได้");
      }

      if (
        criteria.listingType !== "SALE" &&
        (criteria.wantShortTerm || (criteria.requestedLeaseMonths !== null && criteria.requestedLeaseMonths < 12))
      ) {
        if (!propAllowsShortTerm) return null;
        if (
          criteria.requestedLeaseMonths !== null &&
          propMinMonths !== null &&
          propMinMonths > criteria.requestedLeaseMonths
        ) {
          return null;
        }
        score += 25;
        reasons.push(propMinMonths ? `📅 ขั้นต่ำ ${propMinMonths} ด.` : "📅 รับระยะสั้น");
      }

      const addr = (details.address_info || {}) as Record<string, any>;
      const propArea = String(addr.popular_area || addr.district || "").trim();
      let locScore = 0;
      let locTag = "";

      if (criteria.locations.length > 0) {
        if (!propArea) return null;
        for (const loc of criteria.locations) {
          const cmp = compareAreas(loc, propArea);
          if (cmp === "EXACT") {
            locScore = 35;
            locTag = `📍 ตรงย่าน (${propArea})`;
            break;
          }
          if (cmp === "NEARBY" && locScore < 25) {
            locScore = 25;
            locTag = `🗺️ ย่านใกล้เคียง (${propArea})`;
          }
        }
        if (locScore === 0) return null;
      }

      score += locScore;
      if (score < 35) return null;

      const titleObj = details.title;
      const title =
        typeof titleObj === "string"
          ? titleObj
          : titleObj?.th || titleObj?.en || projLabel || "ทรัพย์ VCC Asset";
      const slug = String(prop.slug || details.meta_data?.slug || prop.id);

      return {
        id: String(prop.id),
        title,
        price: activePrice,
        bedrooms,
        sizeSqm,
        area: propArea,
        minMonths: propMinMonths,
        url: `${siteUrl}/properties/${slug}`,
        score,
        locTag,
        reasons,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  if (matchedProps.length === 0) return { matchedCount: 0, notified: false };

  const identity = Array.isArray((lead as any).identity) ? (lead as any).identity[0] : (lead as any).identity;
  const customerName = decrypt(identity?.display_name) || "ลูกค้าใหม่";
  const phone = decrypt(identity?.phone) || null;
  const shortlistIds = matchedProps.map((m) => m.id).join(",");
  const shortlistUrl = `${siteUrl}/shortlist?ids=${encodeURIComponent(shortlistIds)}&title=${encodeURIComponent(`ห้องคัดพิเศษสำหรับคุณ ${customerName}`)}`;

  const listBlock = matchedProps
    .map((m, i) => {
      const priceTxt = m.price
        ? criteria.listingType === "SALE"
          ? `฿${(m.price / 1_000_000).toFixed(2).replace(/\.00$/, "")} ลบ.`
          : `฿${m.price.toLocaleString()}/ด.`
        : "สอบถามราคา";
      const meta = [m.locTag, ...m.reasons].filter(Boolean).join(" • ");
      return (
        `<b>${i + 1}. ${escapeHtml(m.title)}</b>\n` +
        `   💰 ${escapeHtml(priceTxt)}${m.sizeSqm ? ` | 📐 ${m.sizeSqm} ตร.ม.` : ""}\n` +
        `   ${escapeHtml(meta)}\n` +
        `   🔗 <a href="${m.url}">เปิดดูห้อง</a>`
      );
    })
    .join("\n\n");

  const message =
    `⚡ <b>Lead ใหม่มีห้องว่างพร้อมเสนอทันที! (${matchedProps.length} ห้อง)</b>\n\n` +
    `👤 <b>${escapeHtml(customerName)}</b>${phone ? ` (${escapeHtml(phone)})` : ""}\n` +
    `${criteria.budgetMax ? `💰 งบ ≤ ฿${criteria.budgetMax.toLocaleString()}\n` : ""}` +
    `${criteria.locations.length > 0 ? `📍 ทำเล: ${escapeHtml(criteria.locations.join(", "))}\n` : ""}` +
    `${criteria.requestedLeaseMonths ? `📅 สัญญา: ${criteria.requestedLeaseMonths} เดือน\n` : ""}\n` +
    `🏠 <b>ห้องที่ตรงสเปก:</b>\n${listBlock}\n\n` +
    `✨ <a href="${shortlistUrl}">ส่งลิงก์ Shortlist รวม ${matchedProps.length} ห้องให้ลูกค้า (1 ลิงก์เดียว)</a>`;

  await sendAdminNotification(message, { parseMode: "HTML" });

  if (redis) {
    try {
      await redis.set(dedupeKey, "1", { ex: ALERT_DEDUPE_TTL_SEC });
    } catch {
      // Ignore
    }
  }

  return { matchedCount: matchedProps.length, notified: true };
}
