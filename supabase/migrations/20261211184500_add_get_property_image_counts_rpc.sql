-- Migration: Add lightweight RPC `get_property_image_counts(p_ids uuid[])`
-- Purpose: Allows listing cards to fetch only cover + first 4 images (maxSortOrder: 4)
--          while still showing the exact "+N more photos" slide count (~60 bytes/property
--          instead of pulling 15-36 full image rows per property over PostgREST).

CREATE OR REPLACE FUNCTION public.get_property_image_counts(p_ids uuid[])
RETURNS TABLE(property_id uuid, total_images integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pi.property_id, COUNT(*)::integer AS total_images
  FROM public.property_images pi
  WHERE pi.property_id = ANY(p_ids)
  GROUP BY pi.property_id;
$$;

GRANT EXECUTE ON FUNCTION public.get_property_image_counts(uuid[]) TO anon, authenticated, service_role;
