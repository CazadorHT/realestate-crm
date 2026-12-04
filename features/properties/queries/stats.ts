import { requireAuthContext, assertStaff } from "@/lib/authz";
import { getSystemConfig } from "@/lib/actions/system-config";
import { getScopedRevenueClient } from "@/features/deals/logic/scoped-client";
import {
  getStatusFromDb,
  getPropertyTypeFromDb,
  getListingTypeFromDb,
} from "../labels";
import { PropertyStats } from "./types";
import { cache } from "react";

// 🚀 In-Memory Cache for Dashboard Stats (3-min TTL) — invalidated on mutations via invalidateDashboardStatsCache()
const statsMemoryCache = new Map<string, { stats: PropertyStats; timestamp: number }>();
const STATS_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

export function invalidateDashboardStatsCache() {
  statsMemoryCache.clear();
}

function resolveEffectiveTenantId(
  isMultiTenant: boolean,
  role: string,
  tenantId: string | null | undefined,
  allBranches?: string,
): string | null {
  if (!isMultiTenant) return null;
  const isSuperAdmin = role === "ADMIN";
  const wantsAllBranches = allBranches === "true" || tenantId === "ALL" || !tenantId;
  if (wantsAllBranches && isSuperAdmin) return null;
  if (tenantId && tenantId !== "ALL") return tenantId;
  return null;
}

type RpcDashboardStatsPayload = {
  total: number;
  available: number;
  soldOrRented: number;
  aiReviewCount: number;
  totalValue: number;
  totalSaleCommission: number;
  totalRentCommission: number;
  totalNetSaleCommission: number;
  byType: { name: string; value: number }[];
  byStatus: { name: string; value: number }[];
};

export const getPropertiesDashboardStatsQuery = cache(async (
  allBranches?: string,
): Promise<PropertyStats> => {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);

  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  const cacheKey = `${role}-${tenantId || "default"}-${allBranches || "false"}`;
  const now = Date.now();
  const cached = statsMemoryCache.get(cacheKey);
  if (cached && now - cached.timestamp < STATS_CACHE_TTL_MS) {
    return cached.stats;
  }

  const effectiveTenantId = resolveEffectiveTenantId(
    isMultiTenant,
    role,
    tenantId,
    allBranches,
  );
  const scoped = getScopedRevenueClient(supabase, tenantId);

  // 🚀 Execute lightweight SQL RPC + closed deals in parallel (avoids heavy `public.properties` view)
  const [rpcRes, closedDealsRes] = await Promise.all([
    (supabase as any).rpc("get_properties_dashboard_stats", {
      p_tenant_id: effectiveTenantId,
    }),
    scoped
      .deals()
      .select("id, commission_total, commissions:crm_deal_commissions_v3(recipient_role, amount)")
      .eq("status", "CLOSED_WIN"),
  ]);

  let totalRealizedCommission = 0;
  let totalNetRealizedCommission = 0;

  const closedDeals = (closedDealsRes as any)?.data as any[] | null;
  closedDeals?.forEach((d: any) => {
    const gross = Number(d.commission_total) || 0;
    const commissions = (d as any).commissions || [];
    const coAgentSum = commissions
      .filter((c: any) => c.recipient_role === "CO_AGENT")
      .reduce((sum: number, c: any) => sum + (Number(c.amount) || 0), 0);

    totalRealizedCommission += Math.max(0, gross - coAgentSum);

    const agencyComm = commissions.find((c: any) => c.recipient_role === "AGENCY");
    if (agencyComm) {
      totalNetRealizedCommission += Number(agencyComm.net_amount ?? agencyComm.amount) || 0;
    } else {
      const agentSplits = commissions
        .filter((c: any) => c.recipient_role !== "AGENCY")
        .reduce((sum: number, c: any) => sum + (Number(c.amount) || 0), 0);
      totalNetRealizedCommission += Math.max(0, gross - agentSplits);
    }
  });

  if (!rpcRes.error && rpcRes.data) {
    const data = rpcRes.data as RpcDashboardStatsPayload;
    const result: PropertyStats = {
      total: Number(data.total) || 0,
      available: Number(data.available) || 0,
      soldOrRented: Number(data.soldOrRented) || 0,
      totalValue: Number(data.totalValue) || 0,
      totalSaleCommission: Number(data.totalSaleCommission) || 0,
      totalRentCommission: Number(data.totalRentCommission) || 0,
      totalRealizedCommission,
      totalNetRealizedCommission,
      totalNetSaleCommission: Number(data.totalNetSaleCommission) || 0,
      byType: Array.isArray(data.byType) ? data.byType : [],
      byStatus: Array.isArray(data.byStatus) ? data.byStatus : [],
      aiReviewCount: Number(data.aiReviewCount) || 0,
    };

    if (statsMemoryCache.size > 100) statsMemoryCache.clear();
    statsMemoryCache.set(cacheKey, { stats: result, timestamp: now });
    return result;
  }

  // Fallback (before SQL RPC migration is applied): query lightweight `properties_core` directly
  let coreQuery = supabase
    .from("properties_core")
    .select("status, property_type, listing_type, sale_price, rent_price")
    .is("deleted_at", null);

  let aiCountQuery = supabase
    .from("properties_core")
    .select("id, properties_details!inner(property_id)", { count: "exact", head: true })
    .is("deleted_at", null)
    .eq("properties_details.meta_data->>requires_ai_review", "true");

  if (effectiveTenantId) {
    coreQuery = coreQuery.eq("tenant_id", effectiveTenantId);
    aiCountQuery = aiCountQuery.eq("tenant_id", effectiveTenantId);
  }

  const [{ data: coreRows }, { count: aiReviewCount }] = await Promise.all([
    coreQuery,
    aiCountQuery,
  ]);

  const typeMap = new Map<string, number>();
  const statusMap = new Map<string, number>();
  let totalCount = 0;
  let activeCount = 0;
  let soldOrRentedCount = 0;
  let totalValue = 0;
  let totalSaleCommission = 0;
  let totalRentCommission = 0;
  let totalNetSaleCommission = 0;

  (coreRows || []).forEach((p: any) => {
    totalCount++;
    const statusStr = getStatusFromDb(p.status);
    const typeStr = getPropertyTypeFromDb(p.property_type);
    const listingStr = getListingTypeFromDb(p.listing_type);

    statusMap.set(statusStr, (statusMap.get(statusStr) || 0) + 1);
    typeMap.set(typeStr, (typeMap.get(typeStr) || 0) + 1);

    if (statusStr === "ACTIVE") {
      activeCount++;
      const salePrice = Number(p.sale_price) || 0;
      const rentPrice = Number(p.rent_price) || 0;
      totalValue += salePrice;
      if ((listingStr === "SALE" || listingStr === "SALE_AND_RENT") && salePrice > 0) {
        totalSaleCommission += (salePrice * 3) / 100;
        totalNetSaleCommission += (salePrice * 3) / 100;
      }
      if ((listingStr === "RENT" || listingStr === "SALE_AND_RENT") && rentPrice > 0) {
        totalRentCommission += rentPrice;
      }
    } else if (statusStr === "SOLD" || statusStr === "RENTED") {
      soldOrRentedCount++;
    }
  });

  const result: PropertyStats = {
    total: totalCount,
    available: activeCount,
    soldOrRented: soldOrRentedCount,
    totalValue,
    totalSaleCommission,
    totalRentCommission,
    totalRealizedCommission,
    totalNetRealizedCommission,
    totalNetSaleCommission,
    byType: Array.from(typeMap.entries()).map(([name, value]) => ({ name, value })),
    byStatus: Array.from(statusMap.entries()).map(([name, value]) => ({ name, value })),
    aiReviewCount: aiReviewCount || 0,
  };

  if (statsMemoryCache.size > 100) statsMemoryCache.clear();
  statsMemoryCache.set(cacheKey, { stats: result, timestamp: now });
  return result;
});

/**
 * ⚡ FAST COUNT: Returns only the total number of properties for the header.
 * Queries `properties_core` directly with `head: true` (0 bytes egress, <5ms).
 */
export async function getPropertiesFastCountQuery(allBranches?: string): Promise<number> {
  const { supabase, role, tenantId } = await requireAuthContext();
  const config = await getSystemConfig();
  const effectiveTenantId = resolveEffectiveTenantId(
    config.multi_tenant_enabled,
    role,
    tenantId,
    allBranches,
  );

  let query = supabase
    .from("properties_core")
    .select("id", { count: "exact", head: true })
    .is("deleted_at", null);

  if (effectiveTenantId) {
    query = query.eq("tenant_id", effectiveTenantId);
  }

  const { count } = await query;
  return count || 0;
}

// 🚀 Memory Cache for AI Review Count Badge (3-minute TTL) to prevent repeated HEAD queries during CRM navigation
const aiReviewMemoryCache = new Map<string, { count: number; timestamp: number }>();
const AI_REVIEW_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

export function invalidateAiReviewCountCache() {
  aiReviewMemoryCache.clear();
}

/**
 * ⚡ FAST COUNT: Returns only the count of properties requiring AI review for sidebar badge.
 * Queries `properties_core` + `properties_details` directly with `head: true` (0 bytes egress).
 */
export async function getAiReviewCountQuery(allBranches?: string): Promise<number> {
  const { supabase, role, tenantId } = await requireAuthContext();
  const config = await getSystemConfig();

  const cacheKey = `${role}-${tenantId || "default"}-${allBranches || "false"}`;
  const now = Date.now();
  const cached = aiReviewMemoryCache.get(cacheKey);
  if (cached && now - cached.timestamp < AI_REVIEW_CACHE_TTL_MS) {
    return cached.count;
  }

  const effectiveTenantId = resolveEffectiveTenantId(
    config.multi_tenant_enabled,
    role,
    tenantId,
    allBranches,
  );

  let query = supabase
    .from("properties_core")
    .select("id, properties_details!inner(property_id)", { count: "exact", head: true })
    .is("deleted_at", null)
    .eq("properties_details.meta_data->>requires_ai_review", "true");

  if (effectiveTenantId) {
    query = query.eq("tenant_id", effectiveTenantId);
  }

  const { count } = await query;
  const total = count || 0;
  if (aiReviewMemoryCache.size > 100) aiReviewMemoryCache.clear();
  aiReviewMemoryCache.set(cacheKey, { count: total, timestamp: now });
  return total;
}
