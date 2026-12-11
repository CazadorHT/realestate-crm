-- RPC function to refresh mv_station_property_stats materialized view concurrently (0 downtime)
-- Uses SECURITY DEFINER so service_role can refresh the MV without ownership errors.
CREATE OR REPLACE FUNCTION public.refresh_station_property_stats()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_station_property_stats;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_station_property_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refresh_station_property_stats() TO service_role;
