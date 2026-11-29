import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import {
  getListingTypeFromDb,
  getPropertyTypeFromDb,
  PROPERTY_STATUS_DB_VALUE,
} from "@/features/properties/labels";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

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
    const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") || 250), 300);
    const cacheKey = `vcc_ext_active_props_v2:${limit}`;

    // Serve from Upstash Redis cache (5-min TTL) to slash Supabase egress by >95%
    if (!q && !forceRefresh && redis) {
      try {
        const cached = await redis.get<{ ok: true; properties: unknown[]; closedPropertyIds: string[] }>(cacheKey);
        if (cached && Array.isArray(cached.properties)) {
          return NextResponse.json(cached, {
            headers: {
              ...CORS_HEADERS,
              "Cache-Control": "private, max-age=120",
              "X-VCC-Cache": "HIT",
            },
          });
        }
      } catch {
        // Fallback to Supabase if Redis read fails
      }
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("properties_core")
      .select(
        `
        id,
        slug,
        status,
        listing_type,
        property_type,
        sale_price,
        rent_price,
        bedrooms,
        bathrooms,
        floor_area,
        land_area,
        updated_at,
        projects (
          name
        ),
        properties_details (
          title,
          description,
          address_info,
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
      .limit(limit);

    if (error) {
      throw error;
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");

    const properties = (data || [])
      .map((row: Record<string, unknown>) => {
        const detailsRaw = Array.isArray(row.properties_details)
          ? row.properties_details[0]
          : row.properties_details;
        const details = (detailsRaw || {}) as {
          title?: { th?: string; en?: string } | string;
          description?: { th?: string; en?: string } | string;
          address_info?: {
            province?: string;
            district?: string;
            subdistrict?: string;
            popular_area?: string;
          };
          meta_data?: {
            slug?: string;
            project_name?: string;
            project_name_en?: string;
          };
          amenities?: {
            is_pet_friendly?: boolean;
            allow_airbnb?: boolean;
            has_flexible_lease?: boolean;
            airbnb_min_contract?: string | null;
          };
          pricing_details?: {
            min_contract_months?: number | null;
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
        const descRaw = details.description;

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
            if (img.image_url && /^https?:\/\//i.test(img.image_url)) return img.image_url;
            if (img.storage_path) {
              return getPublicImageUrl(img.storage_path);
            }
            return null;
          })
          .filter((u): u is string => Boolean(u));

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
        const isPetFriendly = Boolean(details.amenities?.is_pet_friendly);
        const allowShortTerm = Boolean(
          details.amenities?.has_flexible_lease ||
            details.amenities?.allow_airbnb ||
            (minContractMonths !== null && minContractMonths < 12),
        );

        return {
          id: String(row.id),
          title: titleTh,
          titleEn,
          projectName,
          description: stripHtml(descRaw).slice(0, 500),
          listingType,
          propertyType,
          salePrice,
          rentPrice,
          bedrooms: row.bedrooms ? Number(row.bedrooms) : null,
          bathrooms: row.bathrooms ? Number(row.bathrooms) : null,
          sizeSqm: row.floor_area ? Number(row.floor_area) : null,
          isPetFriendly,
          minContractMonths,
          allowShortTerm,
          district: details.address_info?.district || "",
          province: details.address_info?.province || "",
          popularArea: details.address_info?.popular_area || "",
          images,
          publicUrl: `${siteUrl}/properties/${slug}`,
          updatedAt: String(row.updated_at || ""),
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

    const payload = { ok: true as const, properties, closedPropertyIds };

    if (!q && redis) {
      try {
        await redis.set(cacheKey, payload, { ex: 300 });
      } catch {
        // Ignore Redis write failure
      }
    }

    return NextResponse.json(payload, {
      headers: {
        ...CORS_HEADERS,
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
