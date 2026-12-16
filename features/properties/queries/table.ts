import { createClient } from "@/lib/supabase/server";
import { requireAuthContext, assertStaff } from "@/lib/authz";
import { getSystemConfig } from "@/lib/actions/system-config";
import { decrypt } from "@/lib/crypto";
import { PropertyTableData, PropertyStatus, PropertyType, ListingType } from "../types";
import {
  PROPERTY_STATUS_DB_VALUE,
  PROPERTY_TYPE_DB_VALUE,
  LISTING_TYPE_DB_VALUE,
} from "../labels";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import {
  normalizeSearchKey,
  compactSearchKey,
  tokenizeSearchKey,
  buildFuzzyIlikePattern,
} from "@/lib/search-normalize";
import { cache } from "react";
import { parseSortParams, resolveAgeDaysCutoff } from "../table-sort";

export interface PropertyAgeCounts {
  ALL: number;
  "7": number;
  "14": number;
  "30": number;
  "60": number;
  "90": number;
  "90+": number;
}

const ageCountsMemoryCache = new Map<string, { data: PropertyAgeCounts; timestamp: number }>();
const AGE_COUNTS_TTL_MS = 60 * 1000; // 60 seconds

export function invalidateAgeCountsCache() {
  ageCountsMemoryCache.clear();
}

export const getPropertiesAgeCounts = cache(async (params: {
  projectId?: string;
  status?: string;
  type?: string;
  listing?: string;
  allBranches?: string;
  assignedToMe?: string;
}): Promise<PropertyAgeCounts> => {
  const empty: PropertyAgeCounts = {
    ALL: 0,
    "7": 0,
    "14": 0,
    "30": 0,
    "60": 0,
    "90": 0,
    "90+": 0,
  };
  try {
    const { supabase, role, tenantId, user } = await requireAuthContext();
    assertStaff(role);
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;

    const cacheKey = JSON.stringify([
      role,
      tenantId || "default",
      params.allBranches || "",
      params.assignedToMe === "true" ? user?.id || "" : "",
      params.projectId?.trim() || "",
      params.status || "ALL",
      params.type || "ALL",
      params.listing || "ALL",
    ]);

    const now = Date.now();
    const cached = ageCountsMemoryCache.get(cacheKey);
    if (cached && now - cached.timestamp < AGE_COUNTS_TTL_MS) {
      return cached.data;
    }

    const buildHeadCountQuery = (gteIso?: string) => {
      let q = supabase
        .from("properties_core")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null);

      if (isMultiTenant && !(params.allBranches === "true" || tenantId === "ALL" || !tenantId)) {
        q = q.eq("tenant_id", tenantId);
      }
      if (params.projectId?.trim()) {
        q = q.eq("project_id", params.projectId.trim());
      }
      if (params.status && params.status !== "ALL") {
        const dbStatus = PROPERTY_STATUS_DB_VALUE[params.status as PropertyStatus];
        if (dbStatus !== undefined) q = q.eq("status", dbStatus);
      }
      if (params.type && params.type !== "ALL") {
        const dbType = PROPERTY_TYPE_DB_VALUE[params.type as PropertyType];
        if (dbType !== undefined) q = q.eq("property_type", dbType);
      }
      if (params.listing && params.listing !== "ALL") {
        if (params.listing === "SALE" || params.listing === "RENT") {
          const dbVals = [
            LISTING_TYPE_DB_VALUE[params.listing as ListingType],
            LISTING_TYPE_DB_VALUE["SALE_AND_RENT"],
          ].filter((v): v is number => v !== undefined);
          if (dbVals.length > 0) q = q.in("listing_type", dbVals);
        } else {
          const dbListing = LISTING_TYPE_DB_VALUE[params.listing as ListingType];
          if (dbListing !== undefined) q = q.eq("listing_type", dbListing);
        }
      }
      if (params.assignedToMe === "true" && user?.id) {
        q = q.or(
          `assigned_to.eq.${user.id},and(assigned_to.is.null,created_by.eq.${user.id})`,
        );
      }
      if (gteIso) {
        q = q.gte("updated_at", gteIso);
      }
      return q;
    };

    const dayMs = 24 * 60 * 60 * 1000;
    const iso7 = new Date(now - 7 * dayMs).toISOString();
    const iso14 = new Date(now - 14 * dayMs).toISOString();
    const iso30 = new Date(now - 30 * dayMs).toISOString();
    const iso60 = new Date(now - 60 * dayMs).toISOString();
    const iso90 = new Date(now - 90 * dayMs).toISOString();

    const [resAll, res7, res14, res30, res60, res90] = await Promise.all([
      buildHeadCountQuery(),
      buildHeadCountQuery(iso7),
      buildHeadCountQuery(iso14),
      buildHeadCountQuery(iso30),
      buildHeadCountQuery(iso60),
      buildHeadCountQuery(iso90),
    ]);

    if (resAll.error) return cached?.data || empty;

    const allCount = resAll.count ?? 0;
    const count90 = res90.count ?? 0;
    const counts: PropertyAgeCounts = {
      ALL: allCount,
      "7": res7.count ?? 0,
      "14": res14.count ?? 0,
      "30": res30.count ?? 0,
      "60": res60.count ?? 0,
      "90": count90,
      "90+": Math.max(0, allCount - count90),
    };

    if (ageCountsMemoryCache.size > 200) ageCountsMemoryCache.clear();
    ageCountsMemoryCache.set(cacheKey, { data: counts, timestamp: now });

    return counts;
  } catch (err) {
    console.error("getPropertiesAgeCounts error:", err);
    return empty;
  }
});

interface TableQueryResult {
  id: string;
  slug: string | null;
  title: string;
  description: string | null;
  status: PropertyStatus;
  property_type: PropertyType;
  listing_type: ListingType;
  price: number | null;
  rental_price: number | null;
  original_price: number | null;
  original_rental_price: number | null;
  updated_at: string;
  created_at: string;
  bedrooms: number | null;
  bathrooms: number | null;
  size_sqm: number | null;
  land_size_sqwah: number | null;
  office_capacity: number | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  popular_area: string | null;
  view_count: number | null;
  address_line1: string | null;
  images: any; // Legacy JSONB field
  total_units: number | null;
  sold_units: number | null;
  posted_to_facebook_at: string | null;
  posted_to_instagram_at: string | null;
  posted_to_line_at: string | null;
  posted_to_tiktok_at: string | null;
  assigned_to: string | null;
  agent: { full_name: string | null; role: string | null; email: string | null }[] | { full_name: string | null; role: string | null; email: string | null } | null;
  tenant_id: string | null;
  tenants: { name: string } | null;
  project_id: string | null;
  projects: { name: { th?: string; en?: string } | string | null } | null;
  requires_ai_review: boolean | null;
  near_transit?: boolean | null;
  is_pet_friendly?: boolean | null;
  is_fully_furnished?: boolean | null;
}

// ⚡ High-speed in-memory project & profile catalog cache (5 min TTL)
// Avoids repeated network roundtrips to Supabase on every search keystroke
interface CachedProjectEntry {
  id: string;
  th: string;
  en: string;
  raw: string;
  slug: string;
  normTh: string;
  normEn: string;
  normRaw: string;
  normSlug: string;
  compactTh: string;
  compactEn: string;
  compactRaw: string;
  compactSlug: string;
}

let cachedProjects: CachedProjectEntry[] | null = null;
let projectsCacheTime = 0;
let cachedProfiles: { id: string; name: string }[] | null = null;
let profilesCacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

async function getCachedProjects(supabase: any): Promise<CachedProjectEntry[]> {
  const now = Date.now();
  if (cachedProjects && now - projectsCacheTime < CACHE_TTL_MS) {
    return cachedProjects;
  }
  try {
    const { data } = await supabase
      .from("projects")
      .select("id, name, slug");
    const mapped: CachedProjectEntry[] = (data || []).map((p: any) => {
      let th = "";
      let en = "";
      let raw = "";
      if (typeof p.name === "string") {
        th = p.name.toLowerCase();
        en = p.name.toLowerCase();
        raw = p.name.toLowerCase();
      } else if (p.name && typeof p.name === "object") {
        th = (p.name.th || "").toLowerCase();
        en = (p.name.en || "").toLowerCase();
        raw = Object.values(p.name)
          .filter((v) => typeof v === "string")
          .join(" ")
          .toLowerCase();
      }
      const slug = (p.slug || "").toLowerCase();
      return {
        id: p.id,
        th,
        en,
        raw,
        slug,
        normTh: normalizeSearchKey(th),
        normEn: normalizeSearchKey(en),
        normRaw: normalizeSearchKey(raw),
        normSlug: normalizeSearchKey(slug),
        compactTh: compactSearchKey(th),
        compactEn: compactSearchKey(en),
        compactRaw: compactSearchKey(raw),
        compactSlug: compactSearchKey(slug),
      };
    });
    cachedProjects = mapped;
    projectsCacheTime = now;
    return mapped;
  } catch {
    return cachedProjects || [];
  }
}

async function getCachedProfiles(supabase: any): Promise<{ id: string; name: string }[]> {
  const now = Date.now();
  if (cachedProfiles && now - profilesCacheTime < CACHE_TTL_MS) {
    return cachedProfiles;
  }
  try {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name");
    const mapped = (data || []).map((p: any) => ({
      id: p.id,
      name: (p.full_name || "").toLowerCase(),
    }));
    cachedProfiles = mapped;
    profilesCacheTime = now;
    return mapped;
  } catch {
    return cachedProfiles || [];
  }
}

export const getPropertiesTableData = cache(async (params: {
  q?: string;
  projectId?: string;
  status?: string;
  type?: string;
  listing?: string;
  minPrice?: string;
  maxPrice?: string;
  bedrooms?: string;
  bathrooms?: string;
  province?: string;
  district?: string;
  popular_area?: string;
  sort?: string;
  sortBy?: string;
  sortOrder?: string;
  ageDays?: string;
  nearTransit?: string;
  petFriendly?: string;
  fullyFurnished?: string;
  allBranches?: string;
  needsAiReview?: string;
  assignedToMe?: string;
  page?: string;
}): Promise<{
  tableData: PropertyTableData[];
  count: number;
  filterMetadata: Partial<TableQueryResult>[];
}> => {
  const { supabase, role, tenantId, user } = await requireAuthContext();
  assertStaff(role);

  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  const {
    q,
    projectId,
    status,
    type,
    listing,
    minPrice,
    maxPrice,
    bedrooms,
    bathrooms,
    province,
    district,
    popular_area,
    sort,
    sortBy = "created_at",
    sortOrder = "desc",
    ageDays,
    nearTransit,
    petFriendly,
    fullyFurnished,
    allBranches,
    page,
  } = params;

  // Pagination Config
  const PAGE_SIZE = 10;
  const parsedPage = Number(page);
  const currentPage = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : 1;
  const from = (currentPage - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const TABLE_SELECT_COLUMNS = `
      id, slug, title, status, property_type, listing_type, 
      price, rental_price, original_price, original_rental_price, 
      updated_at, created_at, bedrooms, bathrooms, size_sqm, land_size_sqwah, office_capacity, province, district, subdistrict, 
      popular_area, view_count, address_line1, total_units, 
      sold_units, posted_to_facebook_at, posted_to_instagram_at, 
      posted_to_line_at, posted_to_tiktok_at, assigned_to, created_by,
      agent:profiles(full_name, role, email),
      tenant_id, tenants(name), project_id, projects(name), requires_ai_review
      `;

  const CORE_SORT_MAP: Record<string, string> = {
    created_at: "created_at",
    updated_at: "updated_at",
    price: listing === "RENT" ? "rent_price" : "sale_price",
    rental_price: "rent_price",
    bedrooms: "bedrooms",
    status: "status",
    property_type: "property_type",
  };

  const sortCriteria = parseSortParams({ sort, sortBy, sortOrder });
  const ageCutoff = resolveAgeDaysCutoff(ageDays);

  const cleanProjectId = projectId?.trim() || "";
  const canUseCoreFastPath =
    (Boolean(cleanProjectId) || !(q && q.trim())) &&
    !province &&
    !district &&
    !popular_area &&
    nearTransit !== "true" &&
    petFriendly !== "true" &&
    fullyFurnished !== "true" &&
    params.needsAiReview !== "true" &&
    !(minPrice && minPrice.trim() !== "") &&
    !(maxPrice && maxPrice.trim() !== "") &&
    sortCriteria.every((c) => c.field in CORE_SORT_MAP);

  let propertiesRaw: unknown[] | null = null;
  let error: any = null;
  let count: number | null = null;

  if (canUseCoreFastPath) {
    // ⚡ FAST PATH: Paginate + count directly on indexed `properties_core` (eliminates 2–7s full-view scan)
    let coreQuery = supabase
      .from("properties_core")
      .select("id", { count: "exact" })
      .is("deleted_at", null);

    if (isMultiTenant && !(allBranches === "true" || tenantId === "ALL" || !tenantId)) {
      coreQuery = coreQuery.eq("tenant_id", tenantId);
    }

    if (cleanProjectId) {
      coreQuery = coreQuery.eq("project_id", cleanProjectId);
    }

    if (status && status !== "ALL") {
      const dbStatus = PROPERTY_STATUS_DB_VALUE[status as PropertyStatus];
      if (dbStatus !== undefined) coreQuery = coreQuery.eq("status", dbStatus);
    }
    if (type && type !== "ALL") {
      const dbType = PROPERTY_TYPE_DB_VALUE[type as PropertyType];
      if (dbType !== undefined) coreQuery = coreQuery.eq("property_type", dbType);
    }
    if (listing && listing !== "ALL") {
      if (listing === "SALE" || listing === "RENT") {
        const dbVals = [
          LISTING_TYPE_DB_VALUE[listing as ListingType],
          LISTING_TYPE_DB_VALUE["SALE_AND_RENT"],
        ].filter((v): v is number => v !== undefined);
        if (dbVals.length > 0) coreQuery = coreQuery.in("listing_type", dbVals);
      } else {
        const dbListing = LISTING_TYPE_DB_VALUE[listing as ListingType];
        if (dbListing !== undefined) coreQuery = coreQuery.eq("listing_type", dbListing);
      }
    }
    if (ageCutoff) {
      if (ageCutoff.operator === "gte") {
        coreQuery = coreQuery.gte("updated_at", ageCutoff.iso);
      } else {
        coreQuery = coreQuery.lt("updated_at", ageCutoff.iso);
      }
    }
    if (bedrooms) {
      if (bedrooms === "4+" || bedrooms === "4") {
        coreQuery = coreQuery.gte("bedrooms", 4);
      } else {
        const bedsNum = Number(bedrooms);
        if (Number.isFinite(bedsNum)) coreQuery = coreQuery.eq("bedrooms", bedsNum);
      }
    }
    if (bathrooms) {
      if (bathrooms === "4+" || bathrooms === "4") {
        coreQuery = coreQuery.gte("bathrooms", 4);
      } else {
        const bathsNum = Number(bathrooms);
        if (Number.isFinite(bathsNum)) coreQuery = coreQuery.eq("bathrooms", bathsNum);
      }
    }
    if (params.assignedToMe === "true" && user?.id) {
      coreQuery = coreQuery.or(
        `assigned_to.eq.${user.id},and(assigned_to.is.null,created_by.eq.${user.id})`,
      );
    }

    for (const criterion of sortCriteria) {
      const coreSortField = CORE_SORT_MAP[criterion.field] || "created_at";
      coreQuery = coreQuery.order(coreSortField, {
        ascending: criterion.dir === "asc",
        nullsFirst: false,
      });
    }
    const coreRes = await coreQuery.range(from, to);

    if (coreRes.error) {
      error = coreRes.error;
    } else {
      count = coreRes.count ?? 0;
      const pageIds = (coreRes.data || []).map((r: { id: string }) => r.id);
      if (pageIds.length === 0) {
        propertiesRaw = [];
      } else {
        const detailRes = await supabase
          .from("properties")
          .select(TABLE_SELECT_COLUMNS)
          .in("id", pageIds);
        error = detailRes.error;
        if (!detailRes.error && detailRes.data) {
          const orderMap = new Map(pageIds.map((id, idx) => [id, idx]));
          propertiesRaw = [...detailRes.data].sort(
            (a: any, b: any) =>
              (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0),
          );
        }
      }
    }
  } else {
  // 1. Build Query (Full view path for text/detail filters)
  let query = supabase
    .from("properties")
    .select(TABLE_SELECT_COLUMNS, {
      count: "exact",
    })
    .is("deleted_at", null);

  if (isMultiTenant) {
    if (allBranches === "true" || tenantId === "ALL" || !tenantId) {
      // ALL Branches: include all
    } else {
      // Specific branch
      query = query.eq("tenant_id", tenantId);
    }
  }

  // [SMART SEARCH HARDENING] - Exact projectId fast filter OR Hyphen/Punctuation-tolerant TH/EN search
  if (cleanProjectId) {
    query = query.eq("project_id", cleanProjectId);
  } else if (q && q.trim()) {
    const searchTerm = q.trim();
    const tokens = searchTerm.split(/\s+/).filter(t => t.length > 0);
    const fuzzyQuery = buildFuzzyIlikePattern(searchTerm) || searchTerm.replace(/\s+/g, "%");
    const isHexFragment = /^[0-9a-fA-F-]{4,}$/.test(searchTerm);

    // [LIGHTNING FAST PROJECT & AGENT LOOKUP]
    // In-memory matching eliminates ~1.3s network waterfall to projects/profiles tables
    const [allProjects, allProfiles] = await Promise.all([
      getCachedProjects(supabase),
      getCachedProfiles(supabase),
    ]);

    const termLower = searchTerm.toLowerCase();
    const termNorm = normalizeSearchKey(searchTerm);
    const termCompact = compactSearchKey(searchTerm);
    const normTokens = tokenizeSearchKey(searchTerm);

    const matchingProjectIds = allProjects
      .filter((p) => {
        if (
          termNorm &&
          (p.normTh.includes(termNorm) ||
            p.normEn.includes(termNorm) ||
            p.normRaw.includes(termNorm) ||
            p.normSlug.includes(termNorm))
        ) {
          return true;
        }
        if (
          termCompact.length >= 2 &&
          (p.compactTh.includes(termCompact) ||
            p.compactEn.includes(termCompact) ||
            p.compactRaw.includes(termCompact) ||
            p.compactSlug.includes(termCompact))
        ) {
          return true;
        }
        if (
          normTokens.length > 1 &&
          normTokens.every(
            (tok) =>
              p.normTh.includes(tok) ||
              p.normEn.includes(tok) ||
              p.normRaw.includes(tok) ||
              p.normSlug.includes(tok),
          )
        ) {
          return true;
        }
        return false;
      })
      .slice(0, 80)
      .map((p) => p.id);

    const matchingAgentIds = allProfiles
      .filter((a) => a.name.includes(termLower))
      .slice(0, 20)
      .map((a) => a.id);
    
    // 1. Text Search Conditions (Base OR)
    // Removed description.ilike (causes heavy TOAST uncompression full scan on PostgreSQL)
    const textConditions = [
      `title.ilike.%${fuzzyQuery}%`,
      `title_en.ilike.%${fuzzyQuery}%`,
      `address_line1.ilike.%${fuzzyQuery}%`,
      `address_line1_en.ilike.%${fuzzyQuery}%`,
      `popular_area.ilike.%${fuzzyQuery}%`,
      `popular_area_en.ilike.%${fuzzyQuery}%`,
      `district.ilike.%${fuzzyQuery}%`,
      `province.ilike.%${fuzzyQuery}%`,
    ];
    if (isHexFragment) textConditions.unshift(`id.ilike.%${searchTerm}%`);
    if (matchingAgentIds.length > 0) {
      textConditions.push(`assigned_to.in.(${matchingAgentIds.map((id) => `"${id}"`).join(",")})`);
    }
    if (matchingProjectIds.length > 0) {
      textConditions.push(`project_id.in.(${matchingProjectIds.map((id) => `"${id}"`).join(",")})`);
    }

    // 2. Intelligent Mapping Conditions
    const smartFilters: string[] = [];
    
    // Map Listing Types
    const isSale = tokens.some(t => t.includes("ขาย"));
    const isRent = tokens.some(t => t.includes("เช่า"));
    if (isSale) smartFilters.push(`listing_type.in.("SALE","SALE_AND_RENT")`);
    if (isRent) smartFilters.push(`listing_type.in.("RENT","SALE_AND_RENT")`);

    // Map Statuses
    if (tokens.some(t => t.includes("ว่าง") || t.includes("ใช้งาน"))) smartFilters.push(`status.eq.ACTIVE`);
    if (tokens.some(t => t.includes("ขายแล้ว"))) smartFilters.push(`status.eq.SOLD`);
    if (tokens.some(t => t.includes("เช่าแล้ว"))) smartFilters.push(`status.eq.RENTED`);
    if (tokens.some(t => t.includes("จองแล้ว"))) smartFilters.push(`status.eq.RESERVED`);
    if (tokens.some(t => t.includes("ติดจอง") || t.includes("ข้อเสนอ"))) smartFilters.push(`status.eq.UNDER_OFFER`);
    if (tokens.some(t => t.includes("ร่าง"))) smartFilters.push(`status.eq.DRAFT`);
    if (tokens.some(t => t.includes("เก็บถาวร"))) smartFilters.push(`status.eq.ARCHIVED`);

    // Map Social Media (Posted)
    if (tokens.some(t => t.toLowerCase().includes("tiktok"))) smartFilters.push(`posted_to_tiktok_at.not.is.null`);
    if (tokens.some(t => t.toLowerCase().includes("facebook") || t.toLowerCase() === "fb")) smartFilters.push(`posted_to_facebook_at.not.is.null`);
    if (tokens.some(t => t.toLowerCase().includes("instagram") || t.toLowerCase() === "ig")) smartFilters.push(`posted_to_instagram_at.not.is.null`);
    if (tokens.some(t => t.toLowerCase().includes("line"))) smartFilters.push(`posted_to_line_at.not.is.null`);

    // Map Property Types
    if (tokens.some(t => t.includes("คอนโด"))) smartFilters.push(`property_type.eq.CONDO`);
    if (tokens.some(t => t.includes("บ้าน") || t.includes("เดี่ยว"))) smartFilters.push(`property_type.eq.HOUSE`);
    if (tokens.some(t => t.includes("ทาวน์"))) smartFilters.push(`property_type.eq.TOWNHOME`);
    if (tokens.some(t => t.includes("พูลวิลล่า"))) smartFilters.push(`property_type.eq.POOL_VILLA`);
    else if (tokens.some(t => t.includes("วิลล่า"))) smartFilters.push(`property_type.eq.VILLA`);
    
    if (tokens.some(t => t.includes("ที่ดิน"))) smartFilters.push(`property_type.eq.LAND`);
    if (tokens.some(t => t.includes("พาณิชย์") || t.includes("ตึกแถว") || t.includes("shophouse"))) smartFilters.push(`property_type.eq.COMMERCIAL_BUILDING`);
    if (tokens.some(t => t.includes("ออฟฟิศ") || t.includes("สำนักงาน") || t.includes("office"))) smartFilters.push(`property_type.eq.OFFICE_BUILDING`);
    if (tokens.some(t => t.includes("โกดัง") || t.includes("โรงงาน") || t.includes("warehouse"))) smartFilters.push(`property_type.eq.WAREHOUSE`);
    if (tokens.some(t => t.includes("อื่นๆ") || t.includes("other"))) smartFilters.push(`property_type.eq.OTHER`);

    // Map Agent Name (Profiles Join)
    // Note: Cross-table OR filters are not supported in basic PostgREST syntax
    // We will keep the join for display but remove it from the global OR search for now
    // to prevent query failure.

    // Map Room Counts
    tokens.forEach(t => {
      const numMatch = t.match(/(\d+)/);
      if (numMatch) {
        const num = numMatch[1];
        if (t.includes("นอน") || t.includes("bed")) smartFilters.push(`bedrooms.eq.${num}`);
        if (t.includes("น้ำ") || t.includes("bath")) smartFilters.push(`bathrooms.eq.${num}`);
      }
    });

    // 3. Final Assembly: (Text Search) OR (Smart Filters AND Group)
    if (smartFilters.length > 0) {
      const smartGroup = `and(${smartFilters.join(",")})`;
      query = query.or(`${textConditions.join(",")},${smartGroup}`);
    } else {
      query = query.or(textConditions.join(","));
    }
  }

  // Filters
  if (status && status !== "ALL") {
    query = query.eq("status", status as PropertyStatus);
  }
  if (type && type !== "ALL") {
    query = query.eq("property_type", type as PropertyType);
  }
  if (listing && listing !== "ALL") {
    if (listing === "SALE") {
      query = query.in("listing_type", ["SALE", "SALE_AND_RENT"] as ListingType[]);
    } else if (listing === "RENT") {
      query = query.in("listing_type", ["RENT", "SALE_AND_RENT"] as ListingType[]);
    } else {
      query = query.eq("listing_type", listing as ListingType);
    }
  }
  if (ageCutoff) {
    if (ageCutoff.operator === "gte") {
      query = query.gte("updated_at", ageCutoff.iso);
    } else {
      query = query.lt("updated_at", ageCutoff.iso);
    }
  }
  if (bedrooms) {
    if (bedrooms === "4+" || bedrooms === "4") {
      query = query.gte("bedrooms", 4);
    } else {
      query = query.eq("bedrooms", Number(bedrooms));
    }
  }
  if (bathrooms) {
    if (bathrooms === "4+" || bathrooms === "4") {
      query = query.gte("bathrooms", 4);
    } else {
      query = query.eq("bathrooms", Number(bathrooms));
    }
  }
  if (province) {
    query = query.ilike("province", `%${province}%`);
  }
  if (district) {
    query = query.ilike("district", `%${district}%`);
  }
  if (popular_area) {
    query = query.ilike("popular_area", `%${popular_area}%`);
  }
  if (nearTransit === "true") {
    query = query.eq("near_transit", true);
  }
  if (petFriendly === "true") {
    query = query.eq("is_pet_friendly", true);
  }
  if (fullyFurnished === "true") {
    query = query.eq("is_fully_furnished", true);
  }
  if (params.needsAiReview === "true") {
    query = query.eq("requires_ai_review", true);
  }
  if (params.assignedToMe === "true" && user?.id) {
    query = query.or(`assigned_to.eq.${user.id},and(assigned_to.is.null,created_by.eq.${user.id})`);
  }

  // Price Range with fallback
  const priceField = listing === "RENT" ? "rental_price" : "price";
  const fallbackField =
    listing === "RENT" ? "original_rental_price" : "original_price";

  if (
    (minPrice && minPrice.trim() !== "") ||
    (maxPrice && maxPrice.trim() !== "")
  ) {
    const min = minPrice && minPrice.trim() !== "" ? Number(minPrice) : 0;
    const maxStr = maxPrice && maxPrice.trim() !== "" ? maxPrice : null;

    if (maxStr !== null) {
      const max = Number(maxStr);
      query = query.or(
        `and(${priceField}.gte.${min},${priceField}.lte.${max}),and(${priceField}.is.null,${fallbackField}.gte.${min},${fallbackField}.lte.${max})`,
      );
    } else {
      query = query.or(
        `${priceField}.gte.${min},and(${priceField}.is.null,${fallbackField}.gte.${min})`,
      );
    }
  }

  // Multi-column Sorting
  for (const criterion of sortCriteria) {
    const viewField =
      criterion.field === "price" && listing === "RENT"
        ? "rental_price"
        : criterion.field;
    query = query.order(viewField, {
      ascending: criterion.dir === "asc",
      nullsFirst: false,
    });
  }
  query = query.range(from, to);

  const viewRes = await query;
  propertiesRaw = viewRes.data;
  error = viewRes.error;
  count = viewRes.count;
  }

  const properties = propertiesRaw as unknown as TableQueryResult[];

  if (error || !properties) {
    return { tableData: [], count: 0, filterMetadata: [] };
  }

  const propertyIds = properties.map((p) => p.id);
  const CLOSED_DEAL_STATUSES = ["SIGNED", "CLOSED_WIN"] as const;
  const soldOrRentedIds = properties
    .filter((p) => p.status === "SOLD" || p.status === "RENTED")
    .map((p) => p.id);

  const [imagesResult, leadsResult, closedLeadsResult] =
    await Promise.all([
      supabase
        .from("property_images")
        .select("property_id, image_url, storage_path, is_cover")
        .in("property_id", propertyIds)
        .eq("is_cover", true),

      supabase
        .from("crm_deals_v3")
        .select("property_id")
        .in("property_id", propertyIds),

      soldOrRentedIds.length > 0
        ? supabase
            .from("crm_deals_v3")
            .select(
              `
          property_id,
          deal_type,
          status,
          updated_at,
          lead:crm_leads_v3(identity:identities_v3!crm_leads_v3_identity_id_fkey(display_name))
        `,
            )
            .in("property_id", soldOrRentedIds)
            .in("status", [...CLOSED_DEAL_STATUSES])
            .order("updated_at", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

  const bestImageMap = new Map<string, string>();
  imagesResult.data?.forEach((img) => {
    if (!img.property_id) return;
    if (!bestImageMap.has(img.property_id)) {
      const rawTarget = img.image_url || img.storage_path || "";
      const bestUrl = getPublicImageUrl(rawTarget);
      if (bestUrl) bestImageMap.set(img.property_id, bestUrl);
    }
  });

  // Fallback only for rows without an explicit `is_cover = true` image (avoids pulling 15-30 images/property)
  const missingCoverIds = propertyIds.filter((id) => !bestImageMap.has(id));
  if (missingCoverIds.length > 0) {
    const { data: fallbackImgs } = await supabase
      .from("property_images")
      .select("property_id, image_url, storage_path, sort_order")
      .in("property_id", missingCoverIds)
      .lte("sort_order", 1)
      .order("sort_order", { ascending: true });
    fallbackImgs?.forEach((img) => {
      if (!img.property_id || bestImageMap.has(img.property_id)) return;
      const rawTarget = img.image_url || img.storage_path || "";
      const bestUrl = getPublicImageUrl(rawTarget);
      if (bestUrl) bestImageMap.set(img.property_id, bestUrl);
    });
  }

  const leadsCountMap = new Map<string, number>();
  leadsResult.data?.forEach((lead) => {
    if (lead.property_id) {
      leadsCountMap.set(
        lead.property_id,
        (leadsCountMap.get(lead.property_id) || 0) + 1,
      );
    }
  });

  const closedLeadNameMap = new Map<string, string>();
  closedLeadsResult.data?.forEach((d) => {
    const deal = d as unknown as {
      property_id: string;
      lead: { identity: { display_name: string } | null } | null;
    };
    const pid = deal?.property_id;
    const encryptedName = deal?.lead?.identity?.display_name;
    const name = encryptedName ? decrypt(encryptedName) : null;
    if (pid && !closedLeadNameMap.has(pid) && name) {
      closedLeadNameMap.set(pid, name);
    }
  });

  const tableData: PropertyTableData[] = properties.map((p) => {
    const isNew =
      new Date().getTime() - new Date(p.created_at).getTime() <
      7 * 24 * 60 * 60 * 1000;
    const locationHint =
      [p.district, p.province].filter(Boolean).join(", ") ||
      p.address_line1 ||
      "";

    let rawImageUrl: string | null = bestImageMap.get(p.id) || null;
    const legacyImages = (p as unknown as { images?: string[] | { url?: string; image_url?: string }[] }).images;
    if (!rawImageUrl && legacyImages) {
      if (Array.isArray(legacyImages) && legacyImages.length > 0) {
        const first = legacyImages[0];
        const extracted = typeof first === "string" ? first : first?.url || first?.image_url;
        if (extracted) rawImageUrl = extracted;
      }
    }

    const imageUrl = rawImageUrl ? getPublicImageUrl(rawImageUrl) : null;

    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      description: locationHint || p.description,
      image_url: imageUrl,
      property_type: p.property_type,
      listing_type: p.listing_type,
      price: p.price,
      rental_price: p.rental_price,
      status: p.status,
      requires_ai_review: p.requires_ai_review ?? false,
      leads_count: leadsCountMap.get(p.id) || 0,
      updated_at: p.updated_at,
      created_at: p.created_at,
      popular_area: p.popular_area,
      closed_lead_name: closedLeadNameMap.get(p.id) || null,
      original_price: p.original_price,
      original_rental_price: p.original_rental_price,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      size_sqm: p.size_sqm,
      land_size_sqwah: p.land_size_sqwah,
      office_capacity: p.office_capacity,
      is_new: isNew,
      view_count: p.view_count || 0,
      total_units: p.total_units || undefined,
      sold_units: p.sold_units || undefined,
      posted_to_facebook_at: p.posted_to_facebook_at ?? null,
      posted_to_instagram_at: p.posted_to_instagram_at ?? null,
      posted_to_line_at: p.posted_to_line_at ?? null,
      posted_to_tiktok_at: p.posted_to_tiktok_at ?? null,
      agent_name: Array.isArray(p.agent)
        ? (p.agent[0] as any)?.full_name || null
        : (p.agent as any)?.full_name || null,
      agent_role: Array.isArray(p.agent)
        ? (p.agent[0] as any)?.role || null
        : (p.agent as any)?.role || null,
      agent_email: Array.isArray(p.agent)
        ? (p.agent[0] as any)?.email || null
        : (p.agent as any)?.email || null,
      assigned_to: p.assigned_to,
      created_by: (p as any).created_by || null,
      tenant_id: p.tenant_id,
      tenant_name: p.tenants?.name || null,
      project_id: p.project_id || null,
      project_name: (() => {
        if (!p.projects?.name) return null;
        if (typeof p.projects.name === "string") return p.projects.name;
        if (typeof p.projects.name === "object") {
          return (p.projects.name as any).th || (p.projects.name as any).en || null;
        }
        return null;
      })(),
      project_name_en: (() => {
        if (!p.projects?.name) return null;
        if (typeof p.projects.name === "string") return null;
        if (typeof p.projects.name === "object") {
          return (p.projects.name as any).en || null;
        }
        return null;
      })(),
      province: p.province,
      district: p.district,
      subdistrict: p.subdistrict,
    };
  });

  return {
    tableData,
    count: count || 0,
    filterMetadata: [],
  };
});
