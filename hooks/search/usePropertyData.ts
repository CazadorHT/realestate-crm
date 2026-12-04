"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { pushToDataLayer, GTM_EVENTS } from "@/lib/gtm";
import { PropertyCardProps } from "@/components/public/PropertyCard";
import { PropertyFacets, PropertySearchResponse } from "@/features/properties/types/search";

type ApiProperty = PropertyCardProps;

/**
 * 🛡️ Fortress-Ready Data Hook
 * Performs server-side searching, filtering, and pagination.
 */
export function usePropertyData(
  initialProperties?: ApiProperty[],
  initialFacets?: PropertyFacets | null,
  activeQueryString?: string,
  skipRefetch: boolean = false,
  initialLimit: number = 12
) {
  const { t } = useLanguage();
  const searchParams = useSearchParams();
  const [properties, setProperties] = useState<ApiProperty[]>(initialProperties || []);
  const [facets, setFacets] = useState<PropertyFacets | null>(initialFacets || null);
  const [isLoading, setIsLoading] = useState(properties.length === 0);
  const [isRefetching, setIsRefetching] = useState(false);
  const [limit, setLimit] = useState<number>(initialLimit);
  const [isFetchingMore, setIsFetchingMore] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isFirstLoadRef = useRef(true);

  // Effective query string (active state query or URL search params)
  const effectiveQuery = activeQueryString !== undefined ? activeQueryString : searchParams.toString();
  const prevQueryRef = useRef(effectiveQuery);

  useEffect(() => {
    if (prevQueryRef.current !== effectiveQuery) {
      prevQueryRef.current = effectiveQuery;
      if (limit !== initialLimit) {
        // Reset limit first and let the next render fetch cleanly with initialLimit (prevents double fetch)
        setLimit(initialLimit);
        return;
      }
    }

    if (isFirstLoadRef.current && initialProperties && initialProperties.length > 0 && limit === initialLimit) {
      isFirstLoadRef.current = false;
      return;
    }

    // ⚡ Zero-Egress Optimization: when full inventory (mapPins) is already loaded in RAM,
    // client-side filtering + on-demand ID hydration handles filter changes with 0 API / Supabase calls.
    if (skipRefetch) {
      isFirstLoadRef.current = false;
      setIsLoading(false);
      setIsRefetching(false);
      setIsFetchingMore(false);
      return;
    }

    async function load() {
      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch (e) {
          console.warn("usePropertyData: failed to abort previous fetch", e);
        }
      }
      
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        if (isFirstLoadRef.current && properties.length === 0) {
          setIsLoading(true);
        } else if (limit > initialLimit && properties.length > 0) {
          setIsFetchingMore(true);
        } else {
          setIsRefetching(true);
        }

        const params = new URLSearchParams(effectiveQuery);
        params.set("limit", String(limit));
        const query = params.toString();
        const url = `/api/public/properties${query ? `?${query}` : ""}`;

        const res = await fetch(url, {
          signal: controller.signal,
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to load properties");
        }

        const data = await res.json();
        
        // Handle New S-Tier Structure
        if (data && typeof data === 'object' && 'properties' in data) {
          const props = Array.isArray(data.properties) ? data.properties : [];
          setProperties(props);
          setFacets(data.facets || null);

          // 📊 Analytics Seal: Track results impression
          if (props.length > 0) {
            pushToDataLayer(GTM_EVENTS.VIEW_ITEM_LIST, {
              item_list_id: "public_search",
              item_list_name: "Public Search Results",
              items: props.map((p: any, index: number) => ({
                item_id: p.id,
                item_name: p.title,
                price: p.price || p.rental_price,
                item_category: p.property_type,
                index: index + 1
              }))
            });
          }
        } else {
          // Fallback for legacy calls
          const props = Array.isArray(data) ? data : [];
          setProperties(props);
        }
      } catch (err: any) {
        if (err.name === "AbortError" || err.message?.includes("aborted")) return;
        console.error("usePropertyData fetch error:", err);
        
        // 📊 Analytics Seal: Track system error
        pushToDataLayer(GTM_EVENTS.SYSTEM_ERROR, {
          error_message: err instanceof Error ? err.message : String(err),
          source: "usePropertyData",
        });

        toast.error(t("common.error") || "Error loading listings");
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsRefetching(false);
          setIsFetchingMore(false);
          isFirstLoadRef.current = false;
        }
      }
    }

    load();

    return () => {
      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch (e) {
          console.warn("usePropertyData: failed to abort fetch on cleanup", e);
        }
      }
    };
  }, [effectiveQuery, limit, t, skipRefetch]);

  const loadMoreProperties = useCallback((targetLimit?: number) => {
    setLimit((prev) => Math.max(prev + 12, targetLimit || 0));
  }, []);

  return { properties, facets, isLoading, isRefetching, isFetchingMore, loadMoreProperties };
}
