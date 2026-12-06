-- Idempotent Public Performance & Egress Optimization Migration
-- 1. Scope admin/staff/modify RLS policies to `TO authenticated` + initPlan `(SELECT ...)`
--    so `anon` traffic never runs per-row admin/tenant/isolation functions.
-- 2. Rewrite `get_public_property_facets_v2` to query `properties_core + properties_details`
--    with a single-pass `COUNT(*) FILTER (WHERE ...)` instead of `public.properties` + 29 subqueries.
-- 3. Add lightweight public summary RPCs: `get_public_area_stats` & `get_public_province_counts`
--    to eliminate full-table scans on `properties_details` and `property_media_v3`.
-- 4. Add B-tree, expression, GIN, and pg_trgm indexes for slug lookups and `properties_public_list`.

-- ============================================================================
-- 1. RLS OPTIMIZATION (properties_core, properties_details, property_media_v3)
-- ============================================================================

-- 1.1 properties_core
DROP POLICY IF EXISTS "Properties RLS Restrictive Isolation" ON public.properties_core;
CREATE POLICY "Properties RLS Restrictive Isolation"
    ON public.properties_core
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (
        (SELECT public.is_system_admin())
        OR NOT (SELECT public.get_isolation_setting('isolation_properties_enabled'))
        OR public.is_tenant_manager_or_admin(tenant_id)
        OR created_by = (SELECT auth.uid())
        OR assigned_to = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Staff Manage: Properties" ON public.properties_core;
CREATE POLICY "Staff Manage: Properties"
    ON public.properties_core
    FOR ALL
    TO authenticated
    USING (
        public.is_tenant_staff(tenant_id)
        OR ((SELECT profiles.role FROM public.profiles WHERE profiles.id = (SELECT auth.uid())) = 'ADMIN'::text)
    );

DROP POLICY IF EXISTS "properties_core_modify" ON public.properties_core;
CREATE POLICY "properties_core_modify"
    ON public.properties_core
    FOR ALL
    TO authenticated
    USING (
        (SELECT public.is_system_admin())
        OR (tenant_id = ANY ((SELECT public.get_user_tenants())::uuid[]))
    );

DROP POLICY IF EXISTS "properties_core_select_anon" ON public.properties_core;
CREATE POLICY "properties_core_select_anon"
    ON public.properties_core
    FOR SELECT
    TO anon
    USING ((status = 1) AND (deleted_at IS NULL));

DROP POLICY IF EXISTS "properties_core_select" ON public.properties_core;
CREATE POLICY "properties_core_select"
    ON public.properties_core
    FOR SELECT
    TO authenticated
    USING (
        ((status = 1) AND (deleted_at IS NULL))
        OR (SELECT public.is_system_admin())
        OR (tenant_id = ANY ((SELECT public.get_user_tenants())::uuid[]))
    );

-- 1.2 properties_details
DROP POLICY IF EXISTS "properties_details_modify" ON public.properties_details;
CREATE POLICY "properties_details_modify"
    ON public.properties_details
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.properties_core p
            WHERE p.id = properties_details.property_id
              AND (
                  (SELECT public.is_system_admin())
                  OR (p.tenant_id = ANY ((SELECT public.get_user_tenants())::uuid[]))
              )
        )
    );

DROP POLICY IF EXISTS "properties_details_select_anon" ON public.properties_details;
CREATE POLICY "properties_details_select_anon"
    ON public.properties_details
    FOR SELECT
    TO anon
    USING (
        EXISTS (
            SELECT 1
            FROM public.properties_core p
            WHERE p.id = properties_details.property_id
              AND p.status = 1
              AND p.deleted_at IS NULL
        )
    );

DROP POLICY IF EXISTS "properties_details_select" ON public.properties_details;
CREATE POLICY "properties_details_select"
    ON public.properties_details
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.properties_core p
            WHERE p.id = properties_details.property_id
              AND (
                  (p.status = 1 AND p.deleted_at IS NULL)
                  OR (SELECT public.is_system_admin())
                  OR (p.tenant_id = ANY ((SELECT public.get_user_tenants())::uuid[]))
              )
        )
    );

-- 1.3 property_media_v3
DROP POLICY IF EXISTS "Admin Manage: V3 Media" ON public.property_media_v3;
CREATE POLICY "Admin Manage: V3 Media"
    ON public.property_media_v3
    FOR ALL
    TO authenticated
    USING ((SELECT public.is_system_admin()));

DROP POLICY IF EXISTS "Staff Manage: V3 Media" ON public.property_media_v3;
CREATE POLICY "Staff Manage: V3 Media"
    ON public.property_media_v3
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.properties_core p
            WHERE p.id = property_media_v3.property_id
              AND public.is_tenant_member(p.tenant_id)
        )
    );

DROP POLICY IF EXISTS "Public Select: V3 Media" ON public.property_media_v3;
CREATE POLICY "Public Select: V3 Media"
    ON public.property_media_v3
    FOR SELECT
    TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.properties_core p
            WHERE p.id = property_media_v3.property_id
              AND p.status = 1
              AND p.deleted_at IS NULL
        )
    );

-- ============================================================================
-- 2. REWRITE get_public_property_facets_v2 (properties_core + single-pass FILTER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_property_facets_v2(
  p_q TEXT DEFAULT NULL,
  p_province TEXT DEFAULT NULL,
  p_property_type TEXT DEFAULT NULL,
  p_listing_type TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
  v_q TEXT;
BEGIN
  v_q := CASE WHEN p_q IS NULL OR p_q = '' THEN NULL ELSE '%' || p_q || '%' END;

  WITH base_props AS (
    SELECT
      c.id,
      COALESCE(d.address_info, '{}'::jsonb) ->> 'province' AS province,
      CASE c.property_type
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
      END AS property_type,
      CASE c.listing_type
        WHEN 0 THEN 'SALE'
        WHEN 1 THEN 'RENT'
        WHEN 2 THEN 'SALE_AND_RENT'
        ELSE 'SALE'
      END AS listing_type,
      COALESCE(d.address_info, '{}'::jsonb) ->> 'popular_area' AS popular_area,
      c.sale_price AS price,
      c.rent_price AS rental_price,
      c.floor_area AS size_sqm,
      c.bedrooms,
      (LOWER(COALESCE(d.transit_info ->> 'near_transit', '')) = 'true') AS near_transit,
      (LOWER(COALESCE(d.amenities ->> 'is_pet_friendly', '')) = 'true') AS is_pet_friendly,
      (LOWER(COALESCE(d.amenities ->> 'is_fully_furnished', '')) = 'true') AS is_fully_furnished,
      (LOWER(COALESCE(d.amenities ->> 'is_foreigner_quota', '')) = 'true') AS is_foreigner_quota,
      (LOWER(COALESCE(d.amenities ->> 'is_tax_registered', '')) = 'true') AS is_tax_registered,
      COALESCE(c.is_hot_deal, false) AS is_hot_deal,
      (LOWER(COALESCE(d.amenities ->> 'allow_airbnb', '')) = 'true') AS allow_airbnb,
      (LOWER(COALESCE(d.amenities ->> 'is_cbd', '')) = 'true') AS is_cbd,
      d.title,
      d.description,
      d.meta_data
    FROM public.properties_core c
    LEFT JOIN public.properties_details d ON d.property_id = c.id
    WHERE c.status = 1
      AND c.deleted_at IS NULL
  ),
  filtered_props AS (
    SELECT
      b.id,
      b.province,
      b.property_type,
      b.listing_type,
      b.popular_area,
      b.price,
      b.rental_price,
      b.size_sqm,
      b.bedrooms,
      b.near_transit,
      b.is_pet_friendly,
      b.is_fully_furnished,
      b.is_foreigner_quota,
      b.is_tax_registered,
      b.is_hot_deal,
      b.allow_airbnb,
      b.is_cbd
    FROM base_props b
    WHERE (p_province IS NULL OR p_province = 'ALL' OR b.province = p_province)
      AND (p_property_type IS NULL OR p_property_type = 'ALL' OR b.property_type = ANY(string_to_array(p_property_type, ',')))
      AND (
        p_listing_type IS NULL OR p_listing_type = 'ALL'
        OR (p_listing_type = 'SALE' AND b.listing_type IN ('SALE', 'SALE_AND_RENT'))
        OR (p_listing_type = 'RENT' AND b.listing_type IN ('RENT', 'SALE_AND_RENT'))
        OR (p_listing_type = 'SALE_AND_RENT' AND b.listing_type = 'SALE_AND_RENT')
      )
      AND (
        v_q IS NULL OR (
          COALESCE(b.title ->> 'th', '') ILIKE v_q OR
          COALESCE(b.title ->> 'en', '') ILIKE v_q OR
          COALESCE(b.title ->> 'cn', '') ILIKE v_q OR
          COALESCE(b.title ->> 'ru', '') ILIKE v_q OR
          COALESCE(b.description ->> 'th', '') ILIKE v_q OR
          COALESCE(b.description ->> 'en', '') ILIKE v_q OR
          COALESCE(b.description ->> 'cn', '') ILIKE v_q OR
          COALESCE(b.description ->> 'ru', '') ILIKE v_q OR
          COALESCE(b.popular_area, '') ILIKE v_q OR
          COALESCE(b.province, '') ILIKE v_q OR
          to_tsvector('simple', COALESCE(b.meta_data ->> 'ai_summary_content', '')) @@ plainto_tsquery('simple', p_q)
        )
      )
  ),
  agg AS (
    SELECT
      COUNT(*) AS total_count,
      COUNT(*) FILTER (WHERE listing_type IN ('SALE', 'SALE_AND_RENT')) AS cnt_sale,
      COUNT(*) FILTER (WHERE listing_type IN ('RENT', 'SALE_AND_RENT')) AS cnt_rent,
      COUNT(*) FILTER (WHERE listing_type = 'SALE_AND_RENT') AS cnt_sale_and_rent,

      COUNT(*) FILTER (WHERE price > 0 AND price <= 2000000) AS p_sale_1,
      COUNT(*) FILTER (WHERE price > 2000000 AND price <= 5000000) AS p_sale_2,
      COUNT(*) FILTER (WHERE price > 5000000 AND price <= 10000000) AS p_sale_3,
      COUNT(*) FILTER (WHERE price > 10000000 AND price <= 20000000) AS p_sale_4,
      COUNT(*) FILTER (WHERE price > 20000000) AS p_sale_5,

      COUNT(*) FILTER (WHERE rental_price > 0 AND rental_price <= 15000) AS p_rent_1,
      COUNT(*) FILTER (WHERE rental_price >= 15000 AND rental_price <= 20000) AS p_rent_2,
      COUNT(*) FILTER (WHERE rental_price >= 20000 AND rental_price <= 30000) AS p_rent_3,
      COUNT(*) FILTER (WHERE rental_price >= 30000 AND rental_price <= 45000) AS p_rent_4,
      COUNT(*) FILTER (WHERE rental_price >= 45000 AND rental_price <= 70000) AS p_rent_5,
      COUNT(*) FILTER (WHERE rental_price >= 70000 AND rental_price <= 100000) AS p_rent_6,
      COUNT(*) FILTER (WHERE rental_price >= 100000) AS p_rent_7,

      COUNT(*) FILTER (WHERE size_sqm > 0 AND size_sqm <= 30.99) AS sz_1,
      COUNT(*) FILTER (WHERE size_sqm >= 31 AND size_sqm <= 50.99) AS sz_2,
      COUNT(*) FILTER (WHERE size_sqm >= 51 AND size_sqm <= 100.99) AS sz_3,
      COUNT(*) FILTER (WHERE size_sqm >= 101 AND size_sqm <= 200.99) AS sz_4,
      COUNT(*) FILTER (WHERE size_sqm >= 201) AS sz_5,

      COUNT(*) FILTER (WHERE near_transit) AS qf_near_train,
      COUNT(*) FILTER (WHERE is_pet_friendly) AS qf_pet_friendly,
      COUNT(*) FILTER (WHERE is_fully_furnished) AS qf_fully_furnished,
      COUNT(*) FILTER (WHERE is_foreigner_quota) AS qf_is_foreigner,
      COUNT(*) FILTER (WHERE is_tax_registered) AS qf_company_registered,
      COUNT(*) FILTER (WHERE is_hot_deal) AS qf_is_hot_deal,
      COUNT(*) FILTER (WHERE allow_airbnb) AS qf_allow_airbnb,
      COUNT(*) FILTER (
        WHERE is_cbd OR popular_area IN (
          'สุขุมวิท','สาทร','สีลม','ทองหล่อ','พร้อมพงษ์','พระราม 9','เพลินจิต',
          'ชิดลม - เพลินจิต','ชิดลม','อโศก','เอกมัย','วิทยุ','หลังสวน - ลุมพินี',
          'หลังสวน','ลุมพินี','ราชดำริ','นานา','ช่องนนทรี','ศาลาแดง','สุรศักดิ์',
          'รัชดา','รัชดาภิเษก'
        )
      ) AS qf_cbd
    FROM filtered_props
  )
  SELECT jsonb_build_object(
    'availableProvinces', (
      SELECT COALESCE(jsonb_object_agg(province, count), '{}'::jsonb)
      FROM (
        SELECT province, count(*) AS count
        FROM filtered_props
        WHERE province IS NOT NULL
        GROUP BY 1
      ) p
    ),
    'availableTypes', (
      SELECT COALESCE(jsonb_object_agg(property_type, count), '{}'::jsonb)
      FROM (
        SELECT property_type, count(*) AS count
        FROM filtered_props
        GROUP BY 1
      ) t
    ),
    'availableListingTypes', jsonb_build_object(
      'SALE', agg.cnt_sale,
      'RENT', agg.cnt_rent,
      'SALE_AND_RENT', agg.cnt_sale_and_rent,
      'ALL', agg.total_count
    ),
    'availablePrices', jsonb_build_object(
      '0-2000000-SALE', agg.p_sale_1,
      '2000000-5000000-SALE', agg.p_sale_2,
      '5000000-10000000-SALE', agg.p_sale_3,
      '10000000-20000000-SALE', agg.p_sale_4,
      '20000000--SALE', agg.p_sale_5,
      '0-15000-RENT', agg.p_rent_1,
      '15000-20000-RENT', agg.p_rent_2,
      '20000-30000-RENT', agg.p_rent_3,
      '30000-45000-RENT', agg.p_rent_4,
      '45000-70000-RENT', agg.p_rent_5,
      '70000-100000-RENT', agg.p_rent_6,
      '100000--RENT', agg.p_rent_7
    ),
    'availableSizes', jsonb_build_object(
      '0-30.99', agg.sz_1,
      '31-50.99', agg.sz_2,
      '51-100.99', agg.sz_3,
      '101-200.99', agg.sz_4,
      '201-', agg.sz_5
    ),
    'availableQuickFilters', jsonb_build_object(
      'nearTrain', agg.qf_near_train,
      'petFriendly', agg.qf_pet_friendly,
      'fullyFurnished', agg.qf_fully_furnished,
      'isForeigner', agg.qf_is_foreigner,
      'companyRegistered', agg.qf_company_registered,
      'isHotDeal', agg.qf_is_hot_deal,
      'allowAirbnb', agg.qf_allow_airbnb,
      'cbd', agg.qf_cbd
    ),
    'availableBedrooms', (
      SELECT COALESCE(jsonb_object_agg(bedrooms, count), '{}'::jsonb)
      FROM (
        SELECT bedrooms, count(*) AS count
        FROM filtered_props
        WHERE bedrooms IS NOT NULL
        GROUP BY 1
      ) b
    ),
    'availableAreas', (
      SELECT COALESCE(jsonb_object_agg(popular_area, details), '{}'::jsonb)
      FROM (
        SELECT
          fp.popular_area,
          jsonb_build_object(
            'count', count(*),
            'name_en', COALESCE(NULLIF(MAX(pa.name_en), ''), fp.popular_area),
            'name_cn', COALESCE(NULLIF(MAX(pa.name_cn), ''), fp.popular_area),
            'name_ru', COALESCE(NULLIF(MAX(pa.name_ru), ''), fp.popular_area)
          ) AS details
        FROM filtered_props fp
        LEFT JOIN (
          SELECT
            name,
            MAX(NULLIF(name_en, '')) AS name_en,
            MAX(NULLIF(name_cn, '')) AS name_cn,
            MAX(NULLIF(name_ru, '')) AS name_ru
          FROM public.popular_areas
          GROUP BY name
        ) pa ON pa.name = fp.popular_area
        WHERE fp.popular_area IS NOT NULL AND trim(fp.popular_area) <> ''
        GROUP BY fp.popular_area
      ) a
    ),
    'availableStations', (
      SELECT COALESCE(jsonb_object_agg(station_name, details), '{}'::jsonb)
      FROM (
        SELECT
          pts.station_name,
          jsonb_build_object(
            'count', count(DISTINCT pts.property_id),
            'name_en', MIN(pts.station_name_en),
            'name_cn', MIN(pts.station_name_cn),
            'name_ru', MIN(pts.station_name_ru),
            'type', MIN(pts.type)
          ) AS details
        FROM public.property_transit_stations pts
        JOIN filtered_props fp ON fp.id = pts.property_id
        GROUP BY 1
      ) s
    )
  ) INTO v_result
  FROM agg;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_property_facets_v2(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_property_facets_v2(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- ============================================================================
-- 3. LIGHTWEIGHT PUBLIC SUMMARY RPCs (Areas & Provinces — eliminates full scans)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_area_stats(
  p_provinces TEXT[] DEFAULT NULL
)
RETURNS TABLE (
  popular_area TEXT,
  province TEXT,
  property_count INTEGER,
  cover_image TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH active_props AS (
    SELECT
      c.id,
      c.created_at,
      NULLIF(TRIM(COALESCE(d.address_info, '{}'::jsonb) ->> 'popular_area'), '') AS area_name,
      NULLIF(TRIM(COALESCE(d.address_info, '{}'::jsonb) ->> 'province'), '') AS prov_name
    FROM public.properties_core c
    JOIN public.properties_details d ON d.property_id = c.id
    WHERE c.status = 1
      AND c.deleted_at IS NULL
  ),
  filtered AS (
    SELECT *
    FROM active_props
    WHERE area_name IS NOT NULL
      AND (p_provinces IS NULL OR prov_name = ANY(p_provinces))
  ),
  area_counts AS (
    SELECT
      area_name,
      MIN(prov_name) AS prov_name,
      COUNT(*)::int AS property_count
    FROM filtered
    GROUP BY area_name
  ),
  area_covers AS (
    SELECT DISTINCT ON (f.area_name)
      f.area_name,
      COALESCE(NULLIF(m.url, ''), NULLIF(m.storage_path, '')) AS cover_image
    FROM filtered f
    JOIN public.property_media_v3 m ON m.property_id = f.id AND m.is_cover = true
    WHERE COALESCE(NULLIF(m.url, ''), NULLIF(m.storage_path, '')) IS NOT NULL
    ORDER BY f.area_name, f.created_at DESC NULLS LAST, m.sort_order ASC
  )
  SELECT
    ac.area_name AS popular_area,
    ac.prov_name AS province,
    ac.property_count,
    cv.cover_image
  FROM area_counts ac
  LEFT JOIN area_covers cv ON cv.area_name = ac.area_name
  ORDER BY ac.property_count DESC;
$$;

REVOKE ALL ON FUNCTION public.get_public_area_stats(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_area_stats(TEXT[]) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_province_counts()
RETURNS TABLE (
  province TEXT,
  property_count INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    TRIM(d.address_info ->> 'province') AS province,
    COUNT(*)::int AS property_count
  FROM public.properties_core c
  JOIN public.properties_details d ON d.property_id = c.id
  WHERE c.status = 1
    AND c.deleted_at IS NULL
    AND NULLIF(TRIM(d.address_info ->> 'province'), '') IS NOT NULL
  GROUP BY 1
  ORDER BY 2 DESC;
$$;

REVOKE ALL ON FUNCTION public.get_public_province_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_province_counts() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_property_sitemap()
RETURNS TABLE (
  slug TEXT,
  updated_at TIMESTAMPTZ,
  cover_image TEXT,
  has_en BOOLEAN,
  has_zh BOOLEAN,
  has_ru BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.slug,
    COALESCE(c.updated_at, c.created_at, now()) AS updated_at,
    m.cover_image,
    (NULLIF(TRIM(COALESCE(d.title ->> 'en', '')), '') IS NOT NULL) AS has_en,
    (NULLIF(TRIM(COALESCE(d.title ->> 'cn', '')), '') IS NOT NULL) AS has_zh,
    (NULLIF(TRIM(COALESCE(d.title ->> 'ru', '')), '') IS NOT NULL) AS has_ru
  FROM public.properties_core c
  LEFT JOIN public.properties_details d ON d.property_id = c.id
  LEFT JOIN LATERAL (
    SELECT COALESCE(NULLIF(pm.url, ''), NULLIF(pm.storage_path, '')) AS cover_image
    FROM public.property_media_v3 pm
    WHERE pm.property_id = c.id
      AND COALESCE(NULLIF(pm.url, ''), NULLIF(pm.storage_path, '')) IS NOT NULL
    ORDER BY pm.is_cover DESC NULLS LAST, pm.sort_order ASC NULLS LAST
    LIMIT 1
  ) m ON true
  WHERE c.status = 1
    AND c.deleted_at IS NULL
    AND c.slug IS NOT NULL
    AND TRIM(c.slug) <> ''
  ORDER BY c.updated_at DESC NULLS LAST, c.id;
$$;

REVOKE ALL ON FUNCTION public.get_public_property_sitemap() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_property_sitemap() TO anon, authenticated, service_role;

-- ============================================================================
-- 4. INDEXES FOR SLUG LOOKUP & properties_public_list
-- ============================================================================

-- 4.1 Active slug lookup on properties_core
CREATE INDEX IF NOT EXISTS idx_properties_core_active_slug
    ON public.properties_core (slug)
    WHERE status = 1 AND deleted_at IS NULL AND slug IS NOT NULL;

-- 4.2 Fallback slug lookup on properties_details.meta_data->>'slug'
CREATE INDEX IF NOT EXISTS idx_properties_details_meta_slug
    ON public.properties_details ((meta_data ->> 'slug'))
    WHERE (meta_data ->> 'slug') IS NOT NULL;

-- 4.3 Expression B-tree indexes matching properties_public_list definitions
CREATE INDEX IF NOT EXISTS idx_properties_details_popular_area_expr
    ON public.properties_details ((COALESCE(address_info, '{}'::jsonb) ->> 'popular_area'));

CREATE INDEX IF NOT EXISTS idx_properties_details_province_expr
    ON public.properties_details ((COALESCE(address_info, '{}'::jsonb) ->> 'province'));

CREATE INDEX IF NOT EXISTS idx_properties_details_transit_station_th_expr
    ON public.properties_details ((COALESCE(transit_info, '{}'::jsonb) ->> 'transit_station_name'));

CREATE INDEX IF NOT EXISTS idx_properties_details_transit_station_en_expr
    ON public.properties_details ((COALESCE(transit_info, '{}'::jsonb) ->> 'transit_station_name_en'));

-- 4.4 GIN index matching nearby_transits JSONB containment (@>) in properties_public_list
CREATE INDEX IF NOT EXISTS idx_properties_details_nearby_transits_gin
    ON public.properties_details USING gin (
        (COALESCE(transit_info -> 'transits', transit_info -> 'nearby_transits', '[]'::jsonb))
        jsonb_path_ops
    );

-- 4.5 Trigram GIN indexes for all 5 ILIKE OR-branches on subdistrict & popular_area*
--     (Postgres BitmapOr requires every OR branch to have an index; otherwise it falls back to Seq Scan)
CREATE INDEX IF NOT EXISTS idx_properties_details_subdistrict_trgm
    ON public.properties_details USING gin (
        ((COALESCE(address_info, '{}'::jsonb) ->> 'subdistrict')) public.gin_trgm_ops
    );

CREATE INDEX IF NOT EXISTS idx_properties_details_popular_area_trgm
    ON public.properties_details USING gin (
        ((COALESCE(address_info, '{}'::jsonb) ->> 'popular_area')) public.gin_trgm_ops
    );

CREATE INDEX IF NOT EXISTS idx_properties_details_popular_area_en_trgm
    ON public.properties_details USING gin (
        ((COALESCE(address_info, '{}'::jsonb) ->> 'popular_area_en')) public.gin_trgm_ops
    );

CREATE INDEX IF NOT EXISTS idx_properties_details_popular_area_cn_trgm
    ON public.properties_details USING gin (
        ((COALESCE(address_info, '{}'::jsonb) ->> 'popular_area_cn')) public.gin_trgm_ops
    );

CREATE INDEX IF NOT EXISTS idx_properties_details_popular_area_ru_trgm
    ON public.properties_details USING gin (
        ((COALESCE(address_info, '{}'::jsonb) ->> 'popular_area_ru')) public.gin_trgm_ops
    );

-- Refresh PostgREST schema cache so new RPCs are immediately callable
NOTIFY pgrst, 'reload schema';
