-- Performance & Egress Optimization Migration
-- Targets the top slow queries from pg_stat_statements:
-- 1. Dashboard stats RPC (replaces 3 full-view scans on `public.properties` with 1 ~400-byte JSONB aggregate)
--    Hardened against dirty/empty JSONB string values (e.g. '', 'N/A') via regex guards before numeric casts.
-- 2. GIN index on `properties_details.address_info` for `@>` containment queries (39k+ calls)
-- 3. Composite index on `ref_master_data(type, is_active, sort_order)` (88k+ calls)
-- 4. Partial indexes on `properties_core`, `properties_details`, and `property_media_v3`

CREATE OR REPLACE FUNCTION public.get_properties_dashboard_stats(
    p_tenant_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
WITH scoped AS (
    SELECT
        c.status,
        c.property_type,
        c.listing_type,
        COALESCE(
            NULLIF(c.sale_price, 0),
            CASE
                WHEN (d.pricing_details->>'original_price') ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN NULLIF((d.pricing_details->>'original_price')::numeric, 0)
                ELSE NULL
            END,
            0
        ) AS eff_sale_price,
        COALESCE(
            NULLIF(c.rent_price, 0),
            CASE
                WHEN (d.pricing_details->>'original_rental_price') ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN NULLIF((d.pricing_details->>'original_rental_price')::numeric, 0)
                ELSE NULL
            END,
            0
        ) AS eff_rent_price,
        COALESCE(
            CASE
                WHEN (d.meta_data->>'commission_sale_percentage') ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN NULLIF((d.meta_data->>'commission_sale_percentage')::numeric, 0)
                ELSE NULL
            END,
            3
        ) AS sale_comm_pct,
        COALESCE(
            CASE
                WHEN (d.meta_data->>'co_agent_sale_commission_percent') ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN (d.meta_data->>'co_agent_sale_commission_percent')::numeric
                ELSE NULL
            END,
            0
        ) AS co_agent_comm_pct,
        COALESCE(
            CASE
                WHEN (d.pricing_details->>'commission_rent_months') ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN NULLIF((d.pricing_details->>'commission_rent_months')::numeric, 0)
                ELSE NULL
            END,
            1
        ) AS rent_comm_months,
        (LOWER(COALESCE(d.meta_data->>'requires_ai_review', '')) = 'true') AS requires_ai_review
    FROM public.properties_core c
    LEFT JOIN public.properties_details d ON d.property_id = c.id
    WHERE c.deleted_at IS NULL
      AND (p_tenant_id IS NULL OR c.tenant_id = p_tenant_id)
),
mapped AS (
    SELECT
        CASE status
            WHEN 0 THEN 'DRAFT'
            WHEN 1 THEN 'ACTIVE'
            WHEN 2 THEN 'UNDER_OFFER'
            WHEN 3 THEN 'RESERVED'
            WHEN 4 THEN 'SOLD'
            WHEN 5 THEN 'RENTED'
            WHEN 6 THEN 'ARCHIVED'
            ELSE 'DRAFT'
        END AS status_name,
        CASE property_type
            WHEN 1 THEN 'CONDO'
            WHEN 2 THEN 'HOUSE'
            WHEN 3 THEN 'TOWNHOME'
            WHEN 4 THEN 'LAND'
            WHEN 5 THEN 'COMMERCIAL_BUILDING'
            WHEN 6 THEN 'WAREHOUSE'
            WHEN 7 THEN 'OFFICE_BUILDING'
            WHEN 8 THEN 'VILLA'
            WHEN 9 THEN 'POOL_VILLA'
            WHEN 11 THEN 'HOME_OFFICE'
            ELSE 'OTHER'
        END AS type_name,
        listing_type,
        eff_sale_price,
        eff_rent_price,
        sale_comm_pct,
        GREATEST(0, sale_comm_pct - co_agent_comm_pct) AS net_sale_comm_pct,
        rent_comm_months,
        requires_ai_review
    FROM scoped
),
summary AS (
    SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status_name = 'ACTIVE')::int AS available,
        COUNT(*) FILTER (WHERE status_name IN ('SOLD', 'RENTED'))::int AS sold_or_rented,
        COUNT(*) FILTER (WHERE requires_ai_review)::int AS ai_review_count,
        COALESCE(SUM(eff_sale_price) FILTER (WHERE status_name = 'ACTIVE'), 0)::numeric AS total_value,
        COALESCE(
            SUM((eff_sale_price * sale_comm_pct) / 100.0)
            FILTER (WHERE status_name = 'ACTIVE' AND listing_type IN (0, 2) AND eff_sale_price > 0),
            0
        )::numeric AS total_sale_commission,
        COALESCE(
            SUM((eff_sale_price * net_sale_comm_pct) / 100.0)
            FILTER (WHERE status_name = 'ACTIVE' AND listing_type IN (0, 2) AND eff_sale_price > 0),
            0
        )::numeric AS total_net_sale_commission,
        COALESCE(
            SUM(eff_rent_price * rent_comm_months)
            FILTER (WHERE status_name = 'ACTIVE' AND listing_type IN (1, 2) AND eff_rent_price > 0),
            0
        )::numeric AS total_rent_commission
    FROM mapped
),
by_type AS (
    SELECT COALESCE(
        jsonb_agg(jsonb_build_object('name', type_name, 'value', cnt) ORDER BY cnt DESC),
        '[]'::jsonb
    ) AS arr
    FROM (
        SELECT type_name, COUNT(*)::int AS cnt
        FROM mapped
        GROUP BY type_name
    ) t
),
by_status AS (
    SELECT COALESCE(
        jsonb_agg(jsonb_build_object('name', status_name, 'value', cnt) ORDER BY cnt DESC),
        '[]'::jsonb
    ) AS arr
    FROM (
        SELECT status_name, COUNT(*)::int AS cnt
        FROM mapped
        GROUP BY status_name
    ) s
)
SELECT jsonb_build_object(
    'total', summary.total,
    'available', summary.available,
    'soldOrRented', summary.sold_or_rented,
    'aiReviewCount', summary.ai_review_count,
    'totalValue', summary.total_value,
    'totalSaleCommission', summary.total_sale_commission,
    'totalNetSaleCommission', summary.total_net_sale_commission,
    'totalRentCommission', summary.total_rent_commission,
    'byType', by_type.arr,
    'byStatus', by_status.arr
)
FROM summary, by_type, by_status;
$$;

REVOKE ALL ON FUNCTION public.get_properties_dashboard_stats(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_properties_dashboard_stats(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_properties_dashboard_stats(uuid) TO service_role;

-- 2. GIN index for JSONB containment (`address_info @> ...`) queries
CREATE INDEX IF NOT EXISTS idx_properties_details_address_info_gin
    ON public.properties_details USING gin (address_info jsonb_path_ops);

-- 3. Composite index for `ref_master_data` lookup (type + is_active + sort_order)
CREATE INDEX IF NOT EXISTS idx_ref_master_data_type_active_sort
    ON public.ref_master_data (type, is_active, sort_order);

-- 4. Partial index for admin table pagination & counts on `properties_core`
CREATE INDEX IF NOT EXISTS idx_properties_core_active_tenant_created
    ON public.properties_core (tenant_id, created_at DESC)
    WHERE deleted_at IS NULL;

-- 5. Partial index for AI review badge count (text comparison avoids boolean cast crash on empty strings)
CREATE INDEX IF NOT EXISTS idx_properties_details_requires_ai_review
    ON public.properties_details (property_id)
    WHERE (meta_data->>'requires_ai_review' = 'true');

-- 6. Cover image lookup index on `property_media_v3`
CREATE INDEX IF NOT EXISTS idx_property_media_v3_prop_cover_sort
    ON public.property_media_v3 (property_id, is_cover DESC, sort_order ASC);
