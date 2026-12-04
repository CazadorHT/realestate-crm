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

/**
 * ⚡ On-Demand Lazy Action for Advanced Filter Metadata.
 * Queries lightweight `properties_core` + `properties_details` directly (avoids heavy `public.properties` view).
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
        "status, property_type, listing_type, sale_price, rent_price, bedrooms, bathrooms, assigned_to, details:properties_details(address_info, pricing_details, amenities, transit_info, meta_data)"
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
      const details = Array.isArray(row.details) ? row.details[0] : row.details;
      const addr = details?.address_info || {};
      const pricing = details?.pricing_details || {};
      const amenities = details?.amenities || {};
      const transit = details?.transit_info || {};
      const meta = details?.meta_data || {};

      return {
        status: getStatusFromDb(row.status),
        property_type: getPropertyTypeFromDb(row.property_type),
        listing_type: getListingTypeFromDb(row.listing_type),
        price: row.sale_price ?? null,
        rental_price: row.rent_price ?? null,
        original_price: toNumberOrNull(pricing.original_price),
        original_rental_price: toNumberOrNull(pricing.original_rental_price),
        bedrooms: row.bedrooms ?? null,
        bathrooms: row.bathrooms ?? null,
        province: addr.province ?? null,
        district: addr.district ?? null,
        popular_area: addr.popular_area ?? null,
        near_transit: Boolean(transit.near_transit),
        is_pet_friendly: Boolean(amenities.is_pet_friendly),
        is_fully_furnished: Boolean(amenities.is_fully_furnished),
        requires_ai_review: meta.requires_ai_review === true || meta.requires_ai_review === "true",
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
