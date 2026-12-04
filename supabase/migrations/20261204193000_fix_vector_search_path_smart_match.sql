-- Fix pgvector cosine distance operator (<=>) resolution in SECURITY DEFINER RPCs.
-- Previously these functions used `SET search_path = ''`, which prevented PostgreSQL
-- from resolving `extensions.vector <=> extensions.vector` (pgvector lives in `extensions`).

ALTER FUNCTION public.match_properties_hardened(
    extensions.vector,
    double precision,
    integer,
    uuid
) SET search_path = public, extensions;

ALTER FUNCTION public.match_properties(
    extensions.vector,
    double precision,
    integer,
    uuid
) SET search_path = public, extensions;

ALTER FUNCTION public.match_properties_v3(
    extensions.vector,
    double precision,
    integer,
    uuid
) SET search_path = public, extensions;
