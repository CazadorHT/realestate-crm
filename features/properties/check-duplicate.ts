/**
 * Duplicate check & audit scanner server actions
 */

"use server";

import { requireAuthContext } from "@/lib/authz";
import { getPublicImageUrl } from "./image-utils";
import {
  findSimilarProperties,
  findDuplicatePairs,
  type DuplicateCandidate,
  type DuplicateCheckData,
  type DuplicateMatch,
  type DuplicatePair,
} from "@/lib/duplicate-detection";

type PropertyRowForCheck = {
  id: string;
  title: string | null;
  slug: string | null;
  project_id: string | null;
  property_type: string | null;
  listing_type: string | null;
  status: string | null;
  address_line1: string | null;
  district: string | null;
  province: string | null;
  postal_code: string | null;
  price: number | null;
  rental_price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  size_sqm: number | null;
  land_size_sqwah: number | null;
  floor: number | null;
  main_image: string | null;
  images: string | string[] | null;
  owner_id: string | null;
  created_at: string | null;
};

const DUPLICATE_SELECT_COLUMNS =
  "id, title, slug, project_id, property_type, listing_type, status, address_line1, district, province, postal_code, price, rental_price, bedrooms, bathrooms, size_sqm, land_size_sqwah, floor, main_image, images, owner_id, created_at";

function resolveCoverImage(
  mainImage: string | null,
  images: string | string[] | null,
): string | null {
  if (mainImage) {
    return getPublicImageUrl(mainImage) || null;
  }
  if (!images) return null;
  if (Array.isArray(images) && images.length > 0 && typeof images[0] === "string") {
    return getPublicImageUrl(images[0]) || null;
  }
  if (typeof images === "string") {
    try {
      const parsed = JSON.parse(images);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const first = typeof parsed[0] === "string" ? parsed[0] : parsed[0]?.image_url;
        if (first) return getPublicImageUrl(first) || null;
      }
    } catch {
      return getPublicImageUrl(images) || null;
    }
  }
  return null;
}

function mapRowToCandidate(p: PropertyRowForCheck): DuplicateCandidate {
  return {
    id: p.id,
    title: p.title || "Untitled",
    slug: p.slug,
    project_id: p.project_id,
    property_type: p.property_type,
    listing_type: p.listing_type,
    status: p.status,
    address_line1: p.address_line1,
    district: p.district,
    province: p.province,
    postal_code: p.postal_code,
    price: p.price,
    rental_price: p.rental_price,
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    size_sqm: p.size_sqm,
    land_size_sqwah: p.land_size_sqwah,
    floor: p.floor,
    main_image: resolveCoverImage(p.main_image, p.images),
    owner_id: p.owner_id,
    created_at: p.created_at,
  };
}

function extractProjectName(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === "string") return raw;
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.th === "string" && obj.th.trim()) return obj.th.trim();
    if (typeof obj.en === "string" && obj.en.trim()) return obj.en.trim();
  }
  return null;
}

async function fetchMetadataMaps(
  supabase: any,
  ownerIds: string[],
  projectIds: string[],
): Promise<{
  ownerMap: Map<string, string>;
  projectMap: Map<string, string>;
}> {
  const ownerMap = new Map<string, string>();
  const projectMap = new Map<string, string>();

  const uniqueOwnerIds = Array.from(new Set(ownerIds.filter(Boolean)));
  const uniqueProjectIds = Array.from(new Set(projectIds.filter(Boolean)));

  const [ownersRes, projectsRes] = await Promise.all([
    uniqueOwnerIds.length > 0
      ? supabase
          .from("owners")
          .select("id, full_name")
          .in("id", uniqueOwnerIds)
      : Promise.resolve({ data: null }),
    uniqueProjectIds.length > 0
      ? supabase
          .from("projects")
          .select("id, name")
          .in("id", uniqueProjectIds)
      : Promise.resolve({ data: null }),
  ]);

  if (Array.isArray(ownersRes?.data)) {
    for (const row of ownersRes.data) {
      if (row.id && row.full_name) {
        ownerMap.set(row.id, row.full_name);
      }
    }
  }

  if (Array.isArray(projectsRes?.data)) {
    for (const row of projectsRes.data) {
      const name = extractProjectName(row.name);
      if (row.id && name) {
        projectMap.set(row.id, name);
      }
    }
  }

  return { ownerMap, projectMap };
}

/**
 * Check if a property being created/edited is similar to existing listings.
 * Queries by project_id first (ignoring province to catch border-zone mismatches),
 * then falls back to district / province when no project_id is set.
 */
export async function checkDuplicateProperties(
  propertyData: DuplicateCheckData,
): Promise<DuplicateMatch[]> {
  try {
    const { supabase, tenantId } = await requireAuthContext();

    let query = supabase
      .from("properties")
      .select(DUPLICATE_SELECT_COLUMNS)
      .is("deleted_at", null)
      .limit(500);

    if (tenantId) {
      query = query.eq("tenant_id", tenantId);
    }

    if (propertyData.id) {
      query = query.neq("id", propertyData.id);
    }

    if (propertyData.project_id) {
      // Query by project_id only (do NOT filter by province — catches e.g. Bangna Samut Prakan vs Bangkok)
      query = query.eq("project_id", propertyData.project_id);
    } else if (propertyData.district) {
      // Query by district without locking province
      query = query.eq("district", propertyData.district);
    } else if (propertyData.province) {
      query = query.eq("province", propertyData.province);
    } else {
      return [];
    }

    const { data: properties, error } = await query;

    if (error || !properties) {
      console.error("Error fetching properties for duplicate check:", error);
      return [];
    }

    const candidates = (properties as PropertyRowForCheck[]).map(mapRowToCandidate);
    const matches = await findSimilarProperties(propertyData, candidates, 65);

    if (matches.length === 0) return [];

    const topMatches = matches.slice(0, 10);
    const { ownerMap, projectMap } = await fetchMetadataMaps(
      supabase,
      topMatches.map((m) => m.owner_id || ""),
      topMatches.map((m) => m.project_id || ""),
    );

    return topMatches.map((m) => ({
      ...m,
      owner_name: m.owner_id ? ownerMap.get(m.owner_id) ?? null : null,
      project_name: m.project_id ? projectMap.get(m.project_id) ?? null : null,
    }));
  } catch (err) {
    console.error("checkDuplicateProperties failed:", err);
    return [];
  }
}

export interface DuplicateScanResult {
  pairs: DuplicatePair[];
  totalScanned: number;
  error?: string;
}

/**
 * Scan existing properties in the current tenant to find already-duplicated listings.
 */
export async function scanDuplicatePropertiesAction(options?: {
  minScore?: number;
  includeArchived?: boolean;
}): Promise<DuplicateScanResult> {
  try {
    const { supabase, tenantId } = await requireAuthContext();
    const minScore = options?.minScore ?? 70;

    let query = supabase
      .from("properties")
      .select(DUPLICATE_SELECT_COLUMNS)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1500);

    if (tenantId) {
      query = query.eq("tenant_id", tenantId);
    }

    if (!options?.includeArchived) {
      query = query.neq("status", "ARCHIVED");
    }

    const { data: properties, error } = await query;

    if (error || !properties) {
      console.error("Error scanning duplicate properties:", error);
      return { pairs: [], totalScanned: 0, error: "ไม่สามารถดึงข้อมูลทรัพย์เพื่อตรวจสอบได้" };
    }

    const candidates = (properties as PropertyRowForCheck[]).map(mapRowToCandidate);
    const rawPairs = await findDuplicatePairs(candidates, minScore);
    const topPairs = rawPairs.slice(0, 100);

    if (topPairs.length === 0) {
      return { pairs: [], totalScanned: candidates.length };
    }

    const ownerIds: string[] = [];
    const projectIds: string[] = [];
    for (const pair of topPairs) {
      if (pair.propertyA.owner_id) ownerIds.push(pair.propertyA.owner_id);
      if (pair.propertyB.owner_id) ownerIds.push(pair.propertyB.owner_id);
      if (pair.propertyA.project_id) projectIds.push(pair.propertyA.project_id);
      if (pair.propertyB.project_id) projectIds.push(pair.propertyB.project_id);
    }

    const { ownerMap, projectMap } = await fetchMetadataMaps(
      supabase,
      ownerIds,
      projectIds,
    );

    const enrichedPairs: DuplicatePair[] = topPairs.map((pair) => ({
      ...pair,
      propertyA: {
        ...pair.propertyA,
        owner_name: pair.propertyA.owner_id
          ? ownerMap.get(pair.propertyA.owner_id) ?? null
          : null,
        project_name: pair.propertyA.project_id
          ? projectMap.get(pair.propertyA.project_id) ?? null
          : null,
      },
      propertyB: {
        ...pair.propertyB,
        owner_name: pair.propertyB.owner_id
          ? ownerMap.get(pair.propertyB.owner_id) ?? null
          : null,
        project_name: pair.propertyB.project_id
          ? projectMap.get(pair.propertyB.project_id) ?? null
          : null,
      },
    }));

    return {
      pairs: enrichedPairs,
      totalScanned: candidates.length,
    };
  } catch (err) {
    console.error("scanDuplicatePropertiesAction failed:", err);
    return {
      pairs: [],
      totalScanned: 0,
      error: "เกิดข้อผิดพลาดระหว่างการสแกนหาทรัพย์ซ้ำ",
    };
  }
}
