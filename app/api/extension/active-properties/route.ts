import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { redis } from "@/lib/redis";
import { getPublicImageUrl, getThumbnailUrl } from "@/features/properties/image-utils";
import {
  getListingTypeFromDb,
  getPropertyTypeFromDb,
  PROPERTY_STATUS_DB_VALUE,
} from "@/features/properties/labels";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
  "Access-Control-Expose-Headers": "ETag, X-VCC-Cache",
};

const ACTIVE_PROPS_CACHE_KEY = "vcc_ext_active_props_v6:all";
const ACTIVE_PROPS_CACHE_TTL_SEC = 21600; // 6 hours (invalidated via Inngest 3m debounced purge on property CRUD; manual ?refresh=1 always bypasses)

function computePropertiesEtag(properties: Array<{ id?: string; updatedAt?: string }>, closedIds: string[]): string {
  const latest = properties[0]?.updatedAt || "0";
  const firstId = properties[0]?.id || "none";
  const closedHead = closedIds[0] || "none";
  return `"v6-${properties.length}-${closedIds.length}-${firstId.slice(0, 8)}-${closedHead.slice(0, 8)}-${latest.replace(/[^0-9]/g, "").slice(0, 14)}"`;
}

function toSafeString(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (val && typeof val === "object") {
    const rec = val as Record<string, unknown>;
    if (typeof rec.th === "string") return rec.th;
    if (typeof rec.en === "string") return rec.en;
    if (typeof rec.text === "string") return rec.text;
  }
  return "";
}

function stripHtml(html: unknown): string {
  const safe = toSafeString(html);
  if (!safe) return "";
  return safe
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeFbPostUrlForMobile(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return trimmed;
    const multi = u.searchParams.get("multi_permalinks");
    const groupMatch = u.pathname.match(/^\/groups\/([^/]+)\/?$/i);
    if (multi && groupMatch?.[1]) {
      const firstPostId = multi.split(",")[0]?.replace(/\D/g, "");
      if (firstPostId) {
        return `https://www.facebook.com/groups/${groupMatch[1]}/permalink/${firstPostId}/`;
      }
    }
    const postsMatch = u.pathname.match(/^\/groups\/([^/]+)\/posts\/(\d+)\/?/i);
    if (postsMatch?.[1] && postsMatch?.[2]) {
      return `https://www.facebook.com/groups/${postsMatch[1]}/permalink/${postsMatch[2]}/`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

function normalizeFbProfileUrlForMobile(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return trimmed;
    const groupUserMatch = u.pathname.match(/^\/groups\/[^/]+\/user\/(\d+)\/?/i);
    if (groupUserMatch?.[1]) {
      return `https://www.facebook.com/profile.php?id=${groupUserMatch[1]}`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: กรุณาตั้งค่า Extension API Token ในแท็บ CRM" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") || 500), 1), 1000);
    const ifNoneMatch = (req.headers.get("if-none-match") || "").trim();

    // Serve from single canonical Upstash Redis cache (1-hour TTL, invalidated on property CRUD)
    if (!q && !forceRefresh && redis) {
      try {
        const cached = await redis.get<{
          ok: true;
          properties: Array<{ id?: string; updatedAt?: string }>;
          closedPropertyIds: string[];
          etag?: string;
        }>(ACTIVE_PROPS_CACHE_KEY);
        if (cached && Array.isArray(cached.properties)) {
          const slicedProperties = cached.properties.slice(0, limit);
          const closedPropertyIds = cached.closedPropertyIds || [];
          const etag = computePropertiesEtag(slicedProperties, closedPropertyIds);
          if (ifNoneMatch && ifNoneMatch === etag) {
            return new NextResponse(null, {
              status: 304,
              headers: {
                ...CORS_HEADERS,
                ETag: etag,
                "Cache-Control": "private, max-age=120",
                "X-VCC-Cache": "HIT-304",
              },
            });
          }
          return NextResponse.json(
            { ok: true as const, properties: slicedProperties, closedPropertyIds, etag },
            {
              headers: {
                ...CORS_HEADERS,
                ETag: etag,
                "Cache-Control": "private, max-age=120",
                "X-VCC-Cache": "HIT",
              },
            },
          );
        }
      } catch {
        // Fallback to Supabase if Redis read fails
      }
    }

    const supabase = createAdminClient();
    const { data, error } = await (supabase as any)
      .from("properties_core")
      .select(
        `
        id,
        slug,
        status,
        owner_id,
        listing_type,
        property_type,
        sale_price,
        rent_price,
        bedrooms,
        bathrooms,
        floor_area,
        land_area,
        updated_at,
        last_verified_at,
        next_check_at,
        check_attempt_count,
        projects (
          name
        ),
        properties_details (
          title,
          description,
          address_info,
          transit_info,
          meta_data,
          amenities,
          pricing_details
        ),
        property_images (
          image_url,
          storage_path,
          is_cover,
          sort_order
        )
      `,
      )
      .eq("status", PROPERTY_STATUS_DB_VALUE.ACTIVE)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(1000);

    if (error) {
      throw error;
    }

    const rows = (data || []) as Array<Record<string, unknown>>;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");

    // Batch-fetch owner contact info from identities_v3
    const ownerIds = Array.from(
      new Set(
        rows
          .map((r) => (typeof r.owner_id === "string" ? r.owner_id : ""))
          .filter(Boolean),
      ),
    );
    const ownerMap = new Map<
      string,
      { name?: string; phone?: string; line?: string; facebookUrl?: string }
    >();
    if (ownerIds.length > 0) {
      for (let i = 0; i < ownerIds.length; i += 200) {
        const chunk = ownerIds.slice(i, i + 200);
        const { data: owners } = await supabase
          .from("identities_v3")
          .select("id, display_name, nickname, phone, line_id, fb_url:social_links->>facebook_url")
          .in("id", chunk);
        for (const o of (owners || []) as Array<{
          id: string;
          display_name?: string | null;
          nickname?: string | null;
          phone?: string | null;
          line_id?: string | null;
          fb_url?: string | null;
        }>) {
          const name = (decrypt(o.display_name) || o.display_name || o.nickname || "").trim();
          const phone = (decrypt(o.phone) || o.phone || "").trim();
          const line = (decrypt(o.line_id) || o.line_id || "").trim();
          const fbRaw = typeof o.fb_url === "string" ? o.fb_url : "";
          const facebookUrl = normalizeFbProfileUrlForMobile((decrypt(fbRaw) || fbRaw || "").trim());
          ownerMap.set(o.id, {
            ...(name ? { name } : {}),
            ...(phone ? { phone } : {}),
            ...(line ? { line } : {}),
            ...(facebookUrl ? { facebookUrl } : {}),
          });
        }
      }
    }

    const properties = rows
      .map((row) => {
        const detailsRaw = Array.isArray(row.properties_details)
          ? row.properties_details[0]
          : row.properties_details;
        const details = (detailsRaw || {}) as {
          title?: { th?: string; en?: string; cn?: string } | string;
          description?: { th?: string; en?: string; cn?: string } | string;
          address_info?: {
            province?: string;
            province_en?: string;
            province_cn?: string;
            district?: string;
            district_en?: string;
            district_cn?: string;
            subdistrict?: string;
            popular_area?: string;
            popular_area_en?: string;
            popular_area_cn?: string;
          };
          transit_info?: {
            transits?: Array<{
              type?: string;
              transit_type?: string;
              station_name?: string;
              station_name_en?: string;
              station_name_cn?: string;
              distance_meters?: number | null;
            }>;
            places?: Array<{
              category?: string;
              name?: string;
              name_en?: string;
              name_cn?: string;
              distance_meters?: number | null;
            }>;
          } | Array<{
            type?: string;
            transit_type?: string;
            station_name?: string;
            station_name_en?: string;
            station_name_cn?: string;
            distance_meters?: number | null;
          }>;
          meta_data?: {
            slug?: string;
            project_name?: string;
            project_name_en?: string;
            view_count?: number | null;
            property_source?: string | null;
            availability_status?: string | null;
            available_from?: string | null;
          };
          amenities?: {
            floor?: number | string | null;
            unit_layout?: string | null;
            parking_slots?: number | string | null;
            parking_spaces?: number | string | null;
            maid_rooms?: number | string | null;
            is_pet_friendly?: boolean;
            allow_airbnb?: boolean;
            has_flexible_lease?: boolean;
            airbnb_min_contract?: string | null;
            is_fully_furnished?: boolean;
            is_bare_shell?: boolean;
            is_renovated?: boolean;
            is_never_lived_in?: boolean;
            is_corner_unit?: boolean;
            is_high_ceiling?: boolean;
            has_private_pool?: boolean;
            has_private_elevator?: boolean;
            is_smart_home?: boolean;
            has_city_view?: boolean;
            has_river_view?: boolean;
            has_unblocked_view?: boolean;
            is_tax_registered?: boolean;
            is_foreigner_quota?: boolean;
          };
          pricing_details?: {
            min_contract_months?: number | null;
            deposit_months?: number | null;
            advance_months?: number | null;
            original_price?: number | null;
            original_rental_price?: number | null;
          };
        };

        const projectRaw = Array.isArray(row.projects) ? row.projects[0] : row.projects;
        const projectObj = (projectRaw || {}) as { name?: string | { th?: string; en?: string } };
        const joinedProjectName =
          typeof projectObj.name === "string"
            ? projectObj.name
            : toSafeString(projectObj.name?.en) || toSafeString(projectObj.name?.th);
        const projectName = (
          toSafeString(details.meta_data?.project_name_en) ||
          joinedProjectName ||
          toSafeString(details.meta_data?.project_name)
        ).trim();

        const titleTh = toSafeString(details.title) || "ทรัพย์ VCC Asset";
        const titleEn =
          typeof details.title === "object" && details.title ? toSafeString(details.title.en) : "";
        const titleCn =
          typeof details.title === "object" && details.title ? toSafeString(details.title.cn) : "";
        const descRaw = details.description;
        const descCn =
          typeof descRaw === "object" && descRaw ? stripHtml(descRaw.cn).slice(0, 1200) : "";

        const rawTransits = Array.isArray(details.transit_info)
          ? details.transit_info
          : Array.isArray(details.transit_info?.transits)
            ? details.transit_info.transits
            : [];
        const transitStationsCn = rawTransits
          .map((t) => {
            if (!t) return null;
            const prefix = (t.type || t.transit_type || "").toUpperCase();
            const en = (t.station_name_en || "").trim();
            const cn = (t.station_name_cn || "").trim();
            const name = en && cn ? `${en}（${cn}）` : cn || en;
            if (!name) return null;
            return prefix ? `${prefix} ${name}` : name;
          })
          .filter((x): x is string => Boolean(x))
          .slice(0, 3);

        const transitHighlights = rawTransits
          .map((t) => {
            if (!t) return null;
            const prefix = (t.type || t.transit_type || "").toUpperCase();
            const label = (t.station_name || t.station_name_en || "").trim();
            if (!label) return null;
            const dist =
              typeof t.distance_meters === "number" && t.distance_meters > 0
                ? t.distance_meters >= 1000
                  ? ` ${(t.distance_meters / 1000).toFixed(1)} กม.`
                  : ` ${t.distance_meters} ม.`
                : "";
            return `${prefix ? `${prefix} ` : ""}${label}${dist}`.trim();
          })
          .filter((x): x is string => Boolean(x))
          .slice(0, 3);

        const transitHighlightsEn = rawTransits
          .map((t) => {
            if (!t) return null;
            const prefix = (t.type || t.transit_type || "").toUpperCase();
            const label = (t.station_name_en || "").trim();
            if (!label) return null;
            const dist =
              typeof t.distance_meters === "number" && t.distance_meters > 0
                ? t.distance_meters >= 1000
                  ? ` ${(t.distance_meters / 1000).toFixed(1)} km`
                  : ` ${t.distance_meters} m`
                : "";
            return `${prefix ? `${prefix} ` : ""}${label}${dist}`.trim();
          })
          .filter((x): x is string => Boolean(x))
          .slice(0, 3);

        const rawPlaces =
          !Array.isArray(details.transit_info) && Array.isArray(details.transit_info?.places)
            ? details.transit_info.places
            : [];
        const nearbyPlaces = rawPlaces
          .map((p) => {
            if (!p) return null;
            const name = (p.name || p.name_en || p.name_cn || "").trim();
            if (!name) return null;
            return {
              cat: p.category || undefined,
              name,
              nameEn: p.name_en?.trim() || undefined,
              nameCn: p.name_cn?.trim() || undefined,
              dist: typeof p.distance_meters === "number" && p.distance_meters > 0 ? p.distance_meters : undefined,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .slice(0, 6);

        const rawImages = (Array.isArray(row.property_images) ? row.property_images : []) as Array<{
          image_url?: string | null;
          storage_path?: string | null;
          is_cover?: boolean | null;
          sort_order?: number | null;
        }>;

        const sortedImages = [...rawImages].sort((a, b) => {
          if (a.is_cover && !b.is_cover) return -1;
          if (!a.is_cover && b.is_cover) return 1;
          return (a.sort_order ?? 999) - (b.sort_order ?? 999);
        });

        const images = sortedImages
          .map((img) => {
            const raw = img.image_url || img.storage_path;
            return raw ? getPublicImageUrl(raw) : null;
          })
          .filter((u): u is string => Boolean(u));

        const thumbnailUrl = images[0] ? getThumbnailUrl(images[0]) || images[0] : undefined;

        const salePrice = row.sale_price ? Number(row.sale_price) : null;
        const rentPrice = row.rent_price ? Number(row.rent_price) : null;
        const listingType =
          getListingTypeFromDb(row.listing_type as number) ||
          (salePrice && rentPrice ? "SALE_AND_RENT" : salePrice ? "SALE" : "RENT");

        const propertyType = getPropertyTypeFromDb(row.property_type as number) || "CONDO";

        const slug = String(row.slug || details.meta_data?.slug || row.id);

        const minContractMonths =
          details.pricing_details?.min_contract_months &&
          Number(details.pricing_details.min_contract_months) > 0
            ? Number(details.pricing_details.min_contract_months)
            : null;
        const depositMonths =
          details.pricing_details?.deposit_months &&
          Number(details.pricing_details.deposit_months) > 0
            ? Number(details.pricing_details.deposit_months)
            : null;
        const advanceMonths =
          details.pricing_details?.advance_months &&
          Number(details.pricing_details.advance_months) > 0
            ? Number(details.pricing_details.advance_months)
            : null;
        const originalSalePrice =
          details.pricing_details?.original_price &&
          Number(details.pricing_details.original_price) > 0
            ? Number(details.pricing_details.original_price)
            : null;
        const originalRentPrice =
          details.pricing_details?.original_rental_price &&
          Number(details.pricing_details.original_rental_price) > 0
            ? Number(details.pricing_details.original_rental_price)
            : null;

        let priceDropPct: number | null = null;
        if (originalRentPrice && rentPrice && originalRentPrice > rentPrice) {
          priceDropPct = Math.round(((originalRentPrice - rentPrice) / originalRentPrice) * 100);
        } else if (originalSalePrice && salePrice && originalSalePrice > salePrice) {
          priceDropPct = Math.round(((originalSalePrice - salePrice) / originalSalePrice) * 100);
        }
        if (priceDropPct !== null && (priceDropPct < 2 || priceDropPct > 80)) {
          priceDropPct = null;
        }
        const viewCount =
          details.meta_data?.view_count && Number(details.meta_data.view_count) > 0
            ? Number(details.meta_data.view_count)
            : null;

        const am = details.amenities || {};
        const isPetFriendly = Boolean(am.is_pet_friendly);
        const allowShortTerm = Boolean(
          am.has_flexible_lease ||
            am.allow_airbnb ||
            (minContractMonths !== null && minContractMonths < 12),
        );
        const floorNum = am.floor != null && am.floor !== "" && !Number.isNaN(Number(am.floor))
          ? Number(am.floor)
          : null;
        const rawParking = am.parking_slots ?? am.parking_spaces;
        const parkingSlots = rawParking != null && rawParking !== "" && !Number.isNaN(Number(rawParking))
          ? Number(rawParking)
          : null;
        const maidRooms = am.maid_rooms != null && am.maid_rooms !== "" && !Number.isNaN(Number(am.maid_rooms))
          ? Number(am.maid_rooms)
          : null;

        const amenityFlagEntries: Array<[boolean | undefined, string]> = [
          [am.is_fully_furnished, "fully_furnished"],
          [am.is_bare_shell, "bare_shell"],
          [am.is_renovated, "renovated"],
          [am.is_never_lived_in, "never_lived_in"],
          [am.is_corner_unit, "corner_unit"],
          [am.is_high_ceiling, "high_ceiling"],
          [am.has_private_pool, "private_pool"],
          [am.has_private_elevator, "private_elevator"],
          [am.is_smart_home, "smart_home"],
          [am.has_city_view, "city_view"],
          [am.has_river_view, "river_view"],
          [am.has_unblocked_view, "unblocked_view"],
          [am.is_tax_registered, "tax_registered"],
          [am.is_foreigner_quota, "foreigner_quota"],
        ];
        const amenityFlags = amenityFlagEntries
          .filter(([v]) => Boolean(v))
          .map(([, k]) => k);

        const ownerInfo = typeof row.owner_id === "string" ? ownerMap.get(row.owner_id) : undefined;
        const rawSource =
          typeof details.meta_data?.property_source === "string"
            ? details.meta_data.property_source.trim()
            : "";
        const sourceUrl = /^https?:\/\//i.test(rawSource)
          ? normalizeFbPostUrlForMobile(rawSource)
          : undefined;
        const sourceLabel = rawSource && !sourceUrl ? rawSource : undefined;
        const availabilityStatus =
          typeof details.meta_data?.availability_status === "string" &&
          details.meta_data.availability_status.trim()
            ? details.meta_data.availability_status.trim()
            : "VACANT";
        const availableFrom =
          typeof details.meta_data?.available_from === "string" &&
          details.meta_data.available_from.trim()
            ? details.meta_data.available_from.trim()
            : undefined;

        return {
          id: String(row.id),
          title: titleTh,
          titleEn,
          titleCn: titleCn || undefined,
          projectName,
          description: stripHtml(descRaw).slice(0, 3000),
          descriptionCn: descCn || undefined,
          listingType,
          propertyType,
          salePrice,
          rentPrice,
          originalSalePrice,
          originalRentPrice,
          priceDropPct,
          viewCount,
          availabilityStatus,
          availableFrom,
          ownerName: ownerInfo?.name,
          ownerPhone: ownerInfo?.phone,
          ownerLine: ownerInfo?.line,
          ownerFacebookUrl: ownerInfo?.facebookUrl,
          sourceUrl,
          sourceLabel,
          bedrooms: row.bedrooms ? Number(row.bedrooms) : null,
          bathrooms: row.bathrooms ? Number(row.bathrooms) : null,
          sizeSqm: row.floor_area ? Number(row.floor_area) : null,
          landAreaSqw: row.land_area ? Number(row.land_area) : null,
          floor: floorNum,
          unitLayout: typeof am.unit_layout === "string" && am.unit_layout.trim() ? am.unit_layout.trim() : undefined,
          parkingSlots,
          maidRooms,
          isPetFriendly,
          minContractMonths,
          depositMonths,
          advanceMonths,
          allowShortTerm,
          amenityFlags: amenityFlags.length > 0 ? amenityFlags : undefined,
          district: details.address_info?.district || "",
          districtEn: details.address_info?.district_en || undefined,
          districtCn: details.address_info?.district_cn || undefined,
          province: details.address_info?.province || "",
          provinceEn: details.address_info?.province_en || undefined,
          provinceCn: details.address_info?.province_cn || undefined,
          popularArea: details.address_info?.popular_area || "",
          popularAreaEn: details.address_info?.popular_area_en || undefined,
          popularAreaCn: details.address_info?.popular_area_cn || undefined,
          transitStationsCn: transitStationsCn.length > 0 ? transitStationsCn : undefined,
          transitHighlights: transitHighlights.length > 0 ? transitHighlights : undefined,
          transitHighlightsEn: transitHighlightsEn.length > 0 ? transitHighlightsEn : undefined,
          nearbyPlaces: nearbyPlaces.length > 0 ? nearbyPlaces : undefined,
          images,
          thumbnailUrl,
          publicUrl: `${siteUrl}/properties/${slug}`,
          updatedAt: String(row.updated_at || ""),
          lastVerifiedAt: row.last_verified_at ? String(row.last_verified_at) : undefined,
          nextCheckAt: row.next_check_at ? String(row.next_check_at) : undefined,
          checkAttemptCount:
            typeof row.check_attempt_count === "number" ? row.check_attempt_count : 0,
        };
      })
      .filter((item) => {
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.titleEn.toLowerCase().includes(q) ||
          item.district.toLowerCase().includes(q) ||
          item.popularArea.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      });

    // Also fetch recently closed (SOLD/RENTED/ARCHIVED) property IDs for Phase 3 Lead Recycle alerts
    const { data: closedRows } = await supabase
      .from("properties_core")
      .select("id")
      .in("status", [
        PROPERTY_STATUS_DB_VALUE.SOLD,
        PROPERTY_STATUS_DB_VALUE.RENTED,
        PROPERTY_STATUS_DB_VALUE.ARCHIVED,
      ])
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(200);

    const closedPropertyIds = (closedRows || []).map((r: { id: string }) => String(r.id));

    if (!q && redis) {
      try {
        const fullEtag = computePropertiesEtag(properties, closedPropertyIds);
        await redis.set(
          ACTIVE_PROPS_CACHE_KEY,
          { ok: true as const, properties, closedPropertyIds, etag: fullEtag },
          { ex: ACTIVE_PROPS_CACHE_TTL_SEC },
        );
      } catch {
        // Ignore Redis write failure
      }
    }

    const slicedProperties = properties.slice(0, limit);
    const etag = computePropertiesEtag(slicedProperties, closedPropertyIds);
    const payload = { ok: true as const, properties: slicedProperties, closedPropertyIds, etag };

    if (!q && ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          "Cache-Control": "private, max-age=120",
          "X-VCC-Cache": "MISS-304",
        },
      });
    }

    return NextResponse.json(payload, {
      headers: {
        ...CORS_HEADERS,
        ETag: etag,
        "Cache-Control": "private, max-age=120",
        "X-VCC-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("[ActiveProperties] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load active properties" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
