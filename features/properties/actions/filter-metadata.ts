"use server";

import { requireAuthContext } from "@/lib/authz";
import { getSystemConfig } from "@/lib/actions/system-config";
import {
  getStatusFromDb,
  getPropertyTypeFromDb,
  getListingTypeFromDb,
} from "../labels";

// 5-minute memory cache for filter metadata on the server
const filterMetadataMemoryCache = new Map<string, { data: any[]; timestamp: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function invalidateFilterMetadataCache() {
  filterMetadataMemoryCache.clear();
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toBool(val: unknown): boolean {
  return val === true || val === "true" || val === 1 || val === "1";
}

/**
 * ⚡ On-Demand Lazy Action for Advanced Filter Metadata.
 * Queries lightweight `properties_core` + only required JSONB scalar keys via PostgREST `->>`
 * (avoids transferring full JSONB blobs from `properties_details` and cuts egress ~85-90%).
 * Protected by 5-minute in-memory cache to prevent Supabase egress spikes.
 */
export async function getPropertiesFilterMetadataAction(allBranches?: string): Promise<any[]> {
  try {
    const { supabase, role, tenantId } = await requireAuthContext();
    const config = await getSystemConfig();
    const isMultiTenant = config.multi_tenant_enabled;

    const cacheKey = `${role}-${tenantId || "default"}-${allBranches || "false"}`;
    const now = Date.now();
    const cached = filterMetadataMemoryCache.get(cacheKey);
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    let q = supabase
      .from("properties_core")
      .select(
        "status, property_type, listing_type, sale_price, rent_price, bedrooms, bathrooms, assigned_to, details:properties_details(province:address_info->>province, district:address_info->>district, popular_area:address_info->>popular_area, original_price:pricing_details->>original_price, original_rental_price:pricing_details->>original_rental_price, is_pet_friendly:amenities->>is_pet_friendly, is_fully_furnished:amenities->>is_fully_furnished, near_transit:transit_info->>near_transit, transit_station_name:transit_info->>transit_station_name, requires_ai_review:meta_data->>requires_ai_review)"
      )
      .is("deleted_at", null);

    if (isMultiTenant) {
      const isSuperAdmin = role === "ADMIN";
      const wantsAllBranches = allBranches === "true" || tenantId === "ALL" || !tenantId;
      if (!(wantsAllBranches && isSuperAdmin)) {
        if (tenantId && tenantId !== "ALL") {
          q = q.eq("tenant_id", tenantId);
        }
      }
    }

    const { data, error } = await q;
    if (error) {
      console.error("[getPropertiesFilterMetadataAction] Query error:", error);
      return cached?.data || [];
    }

    const result = (data || []).map((row: any) => {
      const d = Array.isArray(row.details) ? row.details[0] : row.details;

      return {
        status: getStatusFromDb(row.status),
        property_type: getPropertyTypeFromDb(row.property_type),
        listing_type: getListingTypeFromDb(row.listing_type),
        price: row.sale_price ?? null,
        rental_price: row.rent_price ?? null,
        original_price: toNumberOrNull(d?.original_price),
        original_rental_price: toNumberOrNull(d?.original_rental_price),
        bedrooms: row.bedrooms ?? null,
        bathrooms: row.bathrooms ?? null,
        province: d?.province ?? null,
        district: d?.district ?? null,
        popular_area: d?.popular_area ?? null,
        near_transit: toBool(d?.near_transit) || Boolean(d?.transit_station_name),
        transit_station_name: d?.transit_station_name ?? null,
        is_pet_friendly: toBool(d?.is_pet_friendly),
        is_fully_furnished: toBool(d?.is_fully_furnished),
        requires_ai_review: toBool(d?.requires_ai_review),
        assigned_to: row.assigned_to ?? null,
      };
    });

    if (filterMetadataMemoryCache.size > 100) filterMetadataMemoryCache.clear();
    filterMetadataMemoryCache.set(cacheKey, { data: result, timestamp: now });
    return result;
  } catch (err) {
    console.error("[getPropertiesFilterMetadataAction] Action error:", err);
    return [];
  }
}
