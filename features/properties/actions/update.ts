"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { type Database } from "@/lib/database.types.generated";
import {
  requireAuthContext,
  assertAuthenticated,
  assertStaff,
  authzFail,
  isAdmin,
} from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { getPublicImageUrl } from "../image-utils";
import { FormSchema, type PropertyFormValues } from "../schema";
import { inngest } from "@/lib/inngest/client";
import { PROPERTY_STATUS_ENUM } from "../labels";
import {
  PropertyStatus,
  PropertyUpdate,
  CreatePropertyResult,
  UpdatePropertyStatusResult,
} from "../types";
import {
  PROPERTY_STATUS_DB_VALUE,
  LISTING_TYPE_DB_VALUE,
  PROPERTY_TYPE_DB_VALUE,
  getStatusFromDb,
  getListingTypeFromDb,
  getPropertyTypeFromDb,
} from "../labels";
import { purgeCloudflareCache } from "@/lib/cloudflare";
import { refreshProjectStatsView } from "./refresh-stats";
import { revalidatePropertyPublicCache } from "./revalidate-property-cache";
import { notifyMatchingLeadsForNewProperty } from "@/lib/services/property-lead-alert";
import {
  finalizeUploadSession,
  validatePropertyImagePaths,
  PROPERTY_IMAGES_BUCKET,
} from "../logic/images";
import { generateKeywords, prepareSEOData } from "../logic/seo";
import {
  sendStatusUpdateNotification,
  sendPriceDropNotification,
} from "../logic/notifications";
import { mapDbError } from "@/lib/db-error";
import { encrypt, generateBlindIndex } from "@/lib/crypto";
import { isCbdProperty } from "@/lib/property-utils";


/**
 * Update property with images
 */
import { getPropertyDiff } from "../logic/diff";
import {
  resolveAndExtractCoordinates,
  sanitizeGoogleMapsInput,
} from "@/lib/utils/google-maps-coords";

async function syncProjectAddress(supabase: any, projectId: string | null | undefined, values: any) {
  if (!projectId) return;
  try {
    const { data: project } = await supabase
      .from("projects")
      .select("name, province, district, subdistrict, latitude, longitude, google_maps_url")
      .eq("id", projectId)
      .maybeSingle();

    if (!project) return;

    const updates: any = {};
    if (values.province && project.province !== values.province) {
      updates.province = values.province;
    }
    if (values.district && project.district !== values.district) {
      updates.district = values.district;
    }
    if (values.subdistrict && project.subdistrict !== values.subdistrict) {
      updates.subdistrict = values.subdistrict;
    }

    // Sync project name translations if missing
    const currentName = (project.name as any) || {};
    const newName: any = { ...currentName };
    let nameChanged = false;

    if (values.address_line1 && !currentName.th) {
      newName.th = values.address_line1;
      nameChanged = true;
    }
    if (values.address_line1_en && !currentName.en) {
      newName.en = values.address_line1_en;
      nameChanged = true;
    }
    if (values.address_line1_cn && !currentName.cn) {
      newName.cn = values.address_line1_cn;
      nameChanged = true;
    }
    if (values.address_line1_ru && !currentName.ru) {
      newName.ru = values.address_line1_ru;
      nameChanged = true;
    }

    if (nameChanged) {
      updates.name = newName;
    }

    // Sync google maps link and update coordinates (auto-resolves shortened maps.app.goo.gl links)
    const cleanMapsLink = sanitizeGoogleMapsInput(values.google_maps_link);
    if (cleanMapsLink) {
      const isAiFallbackUrl = !project.google_maps_url || /\/maps\/place\/-?\d+\.\d+,-?\d+\.\d+/.test(project.google_maps_url);
      const linkChanged = project.google_maps_url !== cleanMapsLink;
      const missingCoords = project.latitude == null || project.longitude == null;
      const shouldUpdateProjectUrl = linkChanged && isAiFallbackUrl;

      if (shouldUpdateProjectUrl) {
        updates.google_maps_url = cleanMapsLink;
      }
      if (missingCoords || shouldUpdateProjectUrl) {
        const coords = await resolveAndExtractCoordinates(cleanMapsLink);
        if (coords) {
          updates.latitude = coords.lat;
          updates.longitude = coords.lng;
          updates.location = `POINT(${coords.lng} ${coords.lat})`;
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await supabase
        .from("projects")
        .update(updates)
        .eq("id", projectId);
    }
  } catch (error) {
    console.error("Failed to sync project address:", error);
  }
}

/**
 * Update property with images (Elite Orchestrator Pattern)
 * Uses atomic RPC for data integrity and semantic diffing for audit transparency.
 */
export async function updatePropertyAction(
  id: string,
  values: PropertyFormValues,
  sessionId: string,
): Promise<CreatePropertyResult> {
  try {
    const { supabase, user, role, tenantId: contextTenantId } = await requireAuthContext();
    assertStaff(role);

    // 1) Validate form data
    const parsed = FormSchema.safeParse(values);
    if (!parsed.success) {
      return { success: false, message: parsed.error.issues[0].message };
    }
    const safeValues = parsed.data;
    const { images, agent_ids, feature_ids, ...propertyData } = safeValues;

    // 2) Fetch current state (V3 joined fetch)
    const { data, error: findErr } = await supabase
      .from("properties_core")
      .select(`
        id, slug, tenant_id, status, listing_type, property_type, sale_price, rent_price, 
        bedrooms, bathrooms, floor_area, land_area, branch_id, owner_id, assigned_to, 
        is_exclusive, verified, h3_index_res8, created_by,
        properties_details (
          title, description, amenities, address_info, pricing_details, transit_info, meta_data
        )
      `)
      .eq("id", id)
      .single();
      
    if (findErr || !data) return { success: false, message: "Property not found" };

    const tenantId = data.tenant_id;
    if (!tenantId) return { success: false, message: "ข้อมูลทรัพย์ไม่มีข้อมูลสาขาประกอบอยู่" };

    // Verify membership if not admin and context tenant does not match the property's tenant
    if (role !== "ADMIN" && contextTenantId !== tenantId) {
      const { data: member } = await supabase
        .from("tenant_members_v3")
        .select("role")
        .eq("tenant_id", tenantId)
        .eq("identity_id", user.id)
        .maybeSingle();

      if (!member) {
        return { success: false, message: "คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้" };
      }
    }

    const details = data.properties_details as Database["public"]["Tables"]["properties_details"]["Row"] | null;
    const existingMeta = details?.meta_data as Record<string, unknown> | null;
    const createdBy = existingMeta?.created_by as string | undefined;

    type MultiLang = { th?: string; en?: string; cn?: string; ru?: string };
    type AddressInfoV3 = { 
      th?: string; 
      en?: string;
      cn?: string;
      ru?: string;
      district?: string; 
      province?: string; 
      subdistrict?: string; 
      maps_link?: string;
      latitude?: number | null;
      longitude?: number | null;
      slug?: string;
      popular_area?: string;
      popular_area_en?: string;
      popular_area_cn?: string;
      popular_area_ru?: string;
    };
    
    // Hardened JSONB Extraction
    const title = (details?.title || {}) as MultiLang;
    const description = (details?.description || {}) as MultiLang;
    const addressInfo = (details?.address_info || {}) as AddressInfoV3;

    const existing: Partial<PropertyFormValues> = {
      title: title?.th || "",
      title_en: title?.en || "",
      title_cn: title?.cn || "",
      title_ru: title?.ru || "",
      description: description?.th || "",
      description_en: description?.en || "",
      description_cn: description?.cn || "",
      description_ru: description?.ru || "",
      property_type: getPropertyTypeFromDb(data.property_type),
      listing_type: getListingTypeFromDb(data.listing_type),
      status: getStatusFromDb(data.status),
      branch_id: data.branch_id || "",
      owner_id: data.owner_id || undefined,
      assigned_to: data.assigned_to || undefined,
      is_exclusive: !!data.is_exclusive,
      verified: !!data.verified,
      h3_index_res8: data.h3_index_res8 || undefined,
      price: data.sale_price,
      rental_price: data.rent_price,
      bedrooms: data.bedrooms || 0,
      bathrooms: data.bathrooms || 0,
      size_sqm: data.floor_area,
      land_size_sqwah: data.land_area,
      address_line1: addressInfo?.th || "",
      district: addressInfo?.district || "",
      province: addressInfo?.province || "",
      subdistrict: addressInfo?.subdistrict || "",
      popular_area: addressInfo?.popular_area || "",
      popular_area_en: addressInfo?.popular_area_en || "",
      popular_area_cn: addressInfo?.popular_area_cn || "",
      popular_area_ru: addressInfo?.popular_area_ru || "",
      currency: "THB",
      requires_ai_review: !!existingMeta?.requires_ai_review,
      agent_ids: (existingMeta?.agent_ids as string[]) || [],
      feature_ids: (existingMeta?.feature_ids as string[]) || [],
      orientation: (existingMeta?.orientation as PropertyFormValues["orientation"]) || undefined,
      parking_type: (existingMeta?.parking_type as PropertyFormValues["parking_type"]) || undefined,
      google_maps_link: addressInfo?.maps_link || "",
      images: (existingMeta?.images as string[]) || [],
      property_source: (existingMeta?.property_source as string) || "",
      office_capacity: (details?.amenities as Record<string, any>)?.office_capacity || undefined,
      maid_rooms: (details?.amenities as Record<string, any>)?.maid_rooms || undefined,
      halls: (details?.amenities as Record<string, any>)?.halls || undefined,
      dining_rooms: (details?.amenities as Record<string, any>)?.dining_rooms || undefined,
      is_total_floors: !!(details?.amenities as Record<string, any>)?.is_total_floors,
    };

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const isCreator = (createdBy && createdBy === user.id) || (data.created_by === user.id);
    const isAssigned = data.assigned_to === user.id;

    if (!isCreator && !isAssigned && !canBypassOwnership) {
      return { success: false, message: "Forbidden: You can only update your own properties" };
    }

    assertAuthenticated({ userId: user.id, role });
    // 🛡️ Expert: Auto-Status & AI Review Logic (V3)
    let metaUpdates: Record<string, unknown> = {};
    
    if (canBypassOwnership) {
      const significantFields: (keyof PropertyFormValues)[] = [
        "title", "description", "price", "rental_price",
        "original_price", "original_rental_price",
        "status", "listing_type", "property_type"
      ];
      
      const hasChanged = significantFields.some(key => {
        const newVal = propertyData[key as keyof typeof propertyData];
        const oldVal = existing[key as keyof PropertyFormValues];
        return newVal !== undefined && newVal !== oldVal;
      });

      if (hasChanged) {
        metaUpdates = {
          requires_ai_review: false,
          ai_reviewed_at: new Date().toISOString(),
          ai_reviewed_by: user.id
        };
      }
    }

    const currentRequiresAiReview = metaUpdates.requires_ai_review !== undefined 
      ? (metaUpdates.requires_ai_review as boolean)
      : (propertyData as PropertyFormValues).requires_ai_review;

    if (currentRequiresAiReview) {
      propertyData.status = "DRAFT";
    }

    // 3) --- SEO & KEYWORDS ---
    const existingImages = (existingMeta?.images as string[]) || [];
    const mainImageUrl = images?.[0] ? getPublicImageUrl(images[0]) : (existingImages[0] || "");
    const finalKeywords = generateKeywords(safeValues, (existingMeta?.keywords as string[]) || []);
    const seoData = prepareSEOData({ ...propertyData, main_image: mainImageUrl } as Record<string, unknown>, safeValues);
    const mergedKeywords = Array.from(new Set([...((existingMeta?.keywords as string[]) || []), ...finalKeywords]));

    // 4) --- V3 SMART ORCHESTRATOR: ATOMIC UPDATE ---
    
    const hasSaleDiscount = !!(safeValues.price && safeValues.original_price && Number(safeValues.price) < Number(safeValues.original_price));
    const hasRentDiscount = !!(safeValues.rental_price && safeValues.original_rental_price && Number(safeValues.rental_price) < Number(safeValues.original_rental_price));

    const finalSalePrice = hasSaleDiscount
      ? Number(safeValues.price)
      : (safeValues.original_price != null && Number(safeValues.original_price) > 0
          ? Number(safeValues.original_price)
          : (safeValues.price != null ? Number(safeValues.price) : null));

    const finalRentPrice = hasRentDiscount
      ? Number(safeValues.rental_price)
      : (safeValues.original_rental_price != null && Number(safeValues.original_rental_price) > 0
          ? Number(safeValues.original_rental_price)
          : (safeValues.rental_price != null ? Number(safeValues.rental_price) : null));

    const finalOriginalSalePrice = hasSaleDiscount
      ? Number(safeValues.original_price)
      : finalSalePrice;

    const finalOriginalRentPrice = hasRentDiscount
      ? Number(safeValues.original_rental_price)
      : finalRentPrice;

    // Calculate is_hot_deal status
    const isHotDeal = !!(
      hasSaleDiscount ||
      hasRentDiscount ||
      (mergedKeywords && mergedKeywords.some((k: string) => ["hot deal", "hotdeal", "hot_deal"].includes(k.toLowerCase().trim())))
    );

    // Record slug history if slug changes (SEO 301 Permanent Redirect System)
    const oldSlug = (addressInfo.slug || existingMeta?.slug || (data as Record<string, unknown>).slug) as string | undefined;
    if (oldSlug && seoData.slug && oldSlug !== seoData.slug) {
      try {
        await supabase
          .from("property_slug_history")
          .insert({
            property_id: id,
            old_slug: oldSlug,
          });
      } catch (err) {
        console.error("Error recording property slug history:", err);
      }
    }

    // 4.1 Update properties_core (Hot Table)
    const { error: coreUpdateError } = await supabase
      .from("properties_core")
      .update({
        branch_id: safeValues.branch_id,
        project_id: safeValues.project_id || null,
        status: PROPERTY_STATUS_DB_VALUE[safeValues.status || "DRAFT"],
        listing_type: LISTING_TYPE_DB_VALUE[safeValues.listing_type || "SALE"],
        property_type: PROPERTY_TYPE_DB_VALUE[safeValues.property_type || "CONDO"],
        sale_price: finalSalePrice,
        rent_price: finalRentPrice,
        bedrooms: safeValues.bedrooms,
        bathrooms: safeValues.bathrooms,
        floor_area: safeValues.size_sqm,
        land_area: safeValues.land_size_sqwah,
        owner_id: safeValues.owner_id,
        assigned_to: safeValues.assigned_to || data.created_by || user.id,
        is_exclusive: !!safeValues.is_exclusive,
        is_hot_deal: isHotDeal,
        verified: !!safeValues.verified,
        h3_index_res8: safeValues.h3_index_res8,
        price_per_sqm: safeValues.price_per_sqm,
        slug: seoData.slug,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (coreUpdateError) return { success: false, message: mapDbError(coreUpdateError) };

    // Enrich Popular Area Translations from master table if missing or matching Thai
    let popularAreaEn = safeValues.popular_area_en;
    let popularAreaCn = safeValues.popular_area_cn;
    let popularAreaRu = safeValues.popular_area_ru;

    if (safeValues.popular_area) {
      const { data: areaV3 } = await supabase
        .from("popular_areas_v3")
        .select("name")
        .eq("name->>th", safeValues.popular_area)
        .maybeSingle();

      if (areaV3?.name && typeof areaV3.name === "object") {
        const n = areaV3.name as any;
        if (!popularAreaEn || popularAreaEn === safeValues.popular_area) popularAreaEn = n.en || popularAreaEn;
        if (!popularAreaCn || popularAreaCn === safeValues.popular_area) popularAreaCn = n.cn || popularAreaCn;
        if (!popularAreaRu || popularAreaRu === safeValues.popular_area) popularAreaRu = n.ru || popularAreaRu;
      } else {
        const { data: areaData } = await supabase
          .from("popular_areas")
          .select("name_en, name_cn, name_ru")
          .eq("name", safeValues.popular_area)
          .maybeSingle();

        if (areaData) {
          if (!popularAreaEn || popularAreaEn === safeValues.popular_area) popularAreaEn = areaData.name_en || popularAreaEn;
          if (!popularAreaCn || popularAreaCn === safeValues.popular_area) popularAreaCn = areaData.name_cn || popularAreaCn;
          if (!popularAreaRu || popularAreaRu === safeValues.popular_area) popularAreaRu = areaData.name_ru || popularAreaRu;
        }
      }
    }

    // Resolve coordinates only when maps_link changed or coordinates are not yet stored
    const sanitizedMapsLink = sanitizeGoogleMapsInput(safeValues.google_maps_link) || safeValues.google_maps_link;
    const prevMapsLink = typeof addressInfo?.maps_link === "string" ? addressInfo.maps_link : "";
    const prevLat = typeof addressInfo?.latitude === "number" ? addressInfo.latitude : null;
    const prevLng = typeof addressInfo?.longitude === "number" ? addressInfo.longitude : null;

    let finalLat: number | null = prevLat;
    let finalLng: number | null = prevLng;

    if (!sanitizedMapsLink) {
      finalLat = null;
      finalLng = null;
    } else if (sanitizedMapsLink !== prevMapsLink || prevLat == null || prevLng == null) {
      const extracted = await resolveAndExtractCoordinates(sanitizedMapsLink);
      if (extracted) {
        finalLat = extracted.lat;
        finalLng = extracted.lng;
      }
    }

    // 4.2 Update properties_details (Warm Layer / JSONB)
    const { error: detailsUpdateError } = await supabase
      .from("properties_details")
      .upsert({
        property_id: id,
        title: {
          th: safeValues.title,
          en: safeValues.title_en,
          cn: safeValues.title_cn,
          ru: safeValues.title_ru,
        },
        description: {
          th: safeValues.description,
          en: safeValues.description_en,
          cn: safeValues.description_cn,
          ru: safeValues.description_ru,
        },
        address_info: {
          ...addressInfo,
          th: safeValues.address_line1,
          en: safeValues.address_line1_en ?? addressInfo?.en,
          cn: safeValues.address_line1_cn ?? addressInfo?.cn,
          ru: safeValues.address_line1_ru ?? addressInfo?.ru,
          province: safeValues.province,
          district: safeValues.district,
          subdistrict: safeValues.subdistrict,
          postal_code: safeValues.postal_code,
          maps_link: sanitizedMapsLink,
          latitude: finalLat,
          longitude: finalLng,
          popular_area: safeValues.popular_area,
          popular_area_en: popularAreaEn,
          popular_area_cn: popularAreaCn,
          popular_area_ru: popularAreaRu,
          nearby_places: safeValues.nearby_places || [],
          slug: seoData.slug || addressInfo?.slug,
        },
        amenities: {
          floor: safeValues.floor,
          is_total_floors: safeValues.is_total_floors,
          unit_layout: safeValues.unit_layout || null,
          parking_slots: safeValues.parking_slots,
          is_pet_friendly: safeValues.is_pet_friendly,
          is_fully_furnished: safeValues.is_fully_furnished,
          is_foreigner_quota: safeValues.is_foreigner_quota,
          allow_airbnb: safeValues.allow_airbnb,
          airbnb_daily_price: safeValues.airbnb_daily_price,
          airbnb_monthly_price: safeValues.airbnb_monthly_price,
          airbnb_min_contract: safeValues.airbnb_min_contract,
          is_renovated: safeValues.is_renovated,
          has_private_pool: safeValues.has_private_pool,
          is_exclusive: safeValues.is_exclusive,
          is_fully_fitted: safeValues.is_fully_fitted,
          is_green_building: safeValues.is_green_building,
          has_flexible_lease: safeValues.has_flexible_lease,
          is_cbd: safeValues.is_cbd ?? isCbdProperty({ popular_area: safeValues.popular_area }),
          is_smart_home: safeValues.is_smart_home,
          has_private_elevator: safeValues.has_private_elevator,
          is_handicapped_friendly: safeValues.is_handicapped_friendly,
          is_high_floor: safeValues.is_high_floor,
          is_never_lived_in: safeValues.is_never_lived_in,
          is_grade_a: safeValues.is_grade_a,
          is_grade_b: safeValues.is_grade_b,
          is_grade_c: safeValues.is_grade_c,
          is_column_free: safeValues.is_column_free,
          is_central_air: safeValues.is_central_air,
          is_split_air: safeValues.is_split_air,
          has_247_access: safeValues.has_247_access,
          has_fiber_optic: safeValues.has_fiber_optic,
          is_tax_registered: safeValues.is_tax_registered,
          has_raised_floor: safeValues.has_raised_floor,
          is_high_ceiling: safeValues.is_high_ceiling,
          ceiling_height: safeValues.ceiling_height,
          office_capacity: safeValues.office_capacity,
          orientation: safeValues.orientation,
          parking_type: safeValues.parking_type,
          maid_rooms: safeValues.maid_rooms,
          halls: safeValues.halls,
          dining_rooms: safeValues.dining_rooms,
          // Luxury / Premium Features
          has_large_kitchen: safeValues.has_large_kitchen,
          has_western_kitchen: safeValues.has_western_kitchen,
          has_separate_thai_kitchen: safeValues.has_separate_thai_kitchen,
          has_bar_counter: safeValues.has_bar_counter,
          has_bathtub: safeValues.has_bathtub,
          has_walk_in_closet: safeValues.has_walk_in_closet,
          has_private_garden: safeValues.has_private_garden,
          has_garage: safeValues.has_garage,
          has_bbq_area: safeValues.has_bbq_area,
          has_home_theatre: safeValues.has_home_theatre,
          has_private_gym: safeValues.has_private_gym,
          has_wine_cellar: safeValues.has_wine_cellar,
        },
        pricing_details: {
          maintenance_fee: safeValues.maintenance_fee,
          parking_fee: safeValues.parking_fee_additional,
          min_contract_months: safeValues.min_contract_months,
          electricity_charge: safeValues.electricity_charge,
          water_charge: safeValues.water_charge,
          commission_sale: safeValues.commission_sale_percentage,
          commission_rent: safeValues.commission_rent_months,
          original_price: finalOriginalSalePrice,
          original_rental_price: finalOriginalRentPrice,
        },
        transit_info: (() => {
          const transits = safeValues.nearby_transits || [];
          const transitCandidates = transits.filter(
            (t: any) => t && t.type !== "EXPRESSWAY" && t.type !== "MAIN_ROAD" && t.station_name
          );

          let primaryTransit: any = null;
          if (transitCandidates.length > 0) {
            const sorted = [...transitCandidates].sort((a: any, b: any) => {
              const distA = a.distance_meters ?? Infinity;
              const distB = b.distance_meters ?? Infinity;
              return distA - distB;
            });
            primaryTransit = sorted[0];
          }

          return {
            places: safeValues.nearby_places || [],
            transits: transits,
            near_transit: transits.length > 0,
            transit_station_name: primaryTransit?.station_name || "",
            transit_station_name_en: primaryTransit?.station_name_en || "",
            transit_station_name_cn: primaryTransit?.station_name_cn || "",
            transit_station_name_ru: primaryTransit?.station_name_ru || "",
            transit_type: primaryTransit?.type || "BTS",
            transit_distance_meters: primaryTransit?.distance_meters !== undefined && primaryTransit?.distance_meters !== null ? primaryTransit.distance_meters : null,
          };
        })(),
        meta_data: {
          ...existingMeta,
          slug: seoData.slug,
          meta_title: seoData.metaTitle,
          meta_description: seoData.metaDescription,
          keywords: mergedKeywords,
          agent_ids: agent_ids,
          feature_ids: feature_ids,
          co_agent: {
            is_co_agent: safeValues.is_co_agent,
            name: safeValues.co_agent_name,
            phone: safeValues.co_agent_phone,
            contact_id: safeValues.co_agent_contact_id,
          },
          property_source: safeValues.property_source,
          catalog_target_listing_type:
            safeValues.listing_type === "SALE"
              ? "SALE"
              : safeValues.listing_type === "RENT"
                ? "RENT"
                : safeValues.catalog_target_listing_type || (existingMeta?.catalog_target_listing_type as any) || "ALL",
          requires_ai_review: currentRequiresAiReview,
          video_url: safeValues.video_url,
          floor_plan_url: safeValues.floor_plan_url,
          version: ((existingMeta?.version as number) || 0) + 1,
        },
      });

    if (detailsUpdateError) return { success: false, message: mapDbError(detailsUpdateError) };

    // 4.3 Update property_media_v3 (Full sync)
    if (images !== undefined) {
      await supabase.from("property_media_v3").delete().eq("property_id", id);
      
      const mediaRows = images.map((storagePath, index) => ({
        property_id: id,
        storage_path: storagePath,
        url: getPublicImageUrl(storagePath),
        is_cover: index === 0,
        sort_order: index,
        media_type: "image",
      }));

      await supabase.from("property_media_v3").insert(mediaRows);
    }

    // 4.4 Update Relations (Agents/Features)
    if (agent_ids) {
      await supabase.from("property_agents").delete().eq("property_id", id);
      if (agent_ids.length > 0) {
        await supabase.from("property_agents").insert(agent_ids.map(aId => ({ property_id: id, agent_id: aId })));
      }
    }

    if (feature_ids) {
      await supabase.from("property_features").delete().eq("property_id", id);
      if (feature_ids.length > 0) {
        await supabase.from("property_features").insert(feature_ids.map(fId => ({ property_id: id, feature_id: fId })));
      }
    }

    // 5) GRANULAR AUDIT (Diffing)
    const oldAgents = (existingMeta?.agent_ids as string[]) || [];
    const oldFeatures = (existingMeta?.feature_ids as string[]) || [];
    
    interface FeatureLabel { id: string; label: string }
    
    let agentLabels: { id: string; full_name: string }[] = [];
    let featureLabels: FeatureLabel[] = [];
    const normalizedAgentIds = (agent_ids || []).map((id: string) => String(id));
    const normalizedFeatureIds = (feature_ids || []).map((id: string) => String(id));
    const needsLabels = JSON.stringify(oldAgents.sort()) !== JSON.stringify(normalizedAgentIds.sort()) || 
                        JSON.stringify(oldFeatures.sort()) !== JSON.stringify(normalizedFeatureIds.sort());

    if (needsLabels) {
      const [{ data: agents }, { data: features }] = await Promise.all([
        supabase.from("identities_v3").select("id, display_name").in("id", [...new Set([...oldAgents, ...normalizedAgentIds])]),
        supabase.from("ref_master_data").select("code, label").eq("type", "FEATURE").in("code", [...new Set([...oldFeatures, ...normalizedFeatureIds])])
      ]);
      agentLabels = (agents || []).map((a) => ({ id: String(a.id), full_name: a.display_name || "Unknown Agent" }));
      featureLabels = (features || []).map((f) => ({ id: String(f.code), label: (f.label as Record<string, string>)?.th || f.code }));
    }

    const diff = getPropertyDiff(
      { ...existing, agent_ids: oldAgents, feature_ids: oldFeatures } as any,
      { ...safeValues, agent_ids, feature_ids } as any,
      { allAgents: agentLabels, allFeatures: featureLabels }
    );

    await logAudit(
      { supabase, user, role },
      {
        action: "property.update",
        entity: "properties_core",
        entityId: id,
        summary: diff.summary.join(", "),
        metadata: {
          diff: diff.summary,
          changes: diff.details,
          old_state: diff.oldState,
          new_state: diff.newState,
          sessionId,
        },
      },
    );

    // 6) POST-UPDATE SIDE EFFECTS (Wrapped in try-catch to prevent failure of main action)
    try {
      // Sync project address if property is linked to a project
      await syncProjectAddress(supabase, safeValues.project_id, safeValues);

      if (images !== undefined) {
        await finalizeUploadSession({ supabase, userId: user.id, sessionId, propertyId: id, usedPaths: images });
        const { data: currentMedia } = await supabase.from("property_media_v3").select("id, storage_path").eq("property_id", id);
        if (currentMedia && currentMedia.length > 0) {
          const scanEvents = currentMedia.map((img) => ({
            name: "app/property.image.created",
            data: { imageId: img.id, storagePath: img.storage_path },
          }));
          await inngest.send(scanEvents).catch(e => console.warn("Inngest image scan skip:", e.message));
        }
      }
      
      // Notifications
      const updatedStatus = safeValues.status;
      const displayTitle = existing.title || "Property";
      if ((updatedStatus === "SOLD" || updatedStatus === "RENTED") && existing.status !== updatedStatus) {
        await sendStatusUpdateNotification({ id, title: displayTitle }, updatedStatus as "SOLD" | "RENTED").catch(e => console.warn("Notification skip:", e.message));
      }

      // 🔔 Instant Telegram Lead-Match Alert post-response via Next.js after() when becoming ACTIVE
      if (updatedStatus === "ACTIVE" && existing.status !== "ACTIVE") {
        try {
          after(async () => {
            await notifyMatchingLeadsForNewProperty({
              propertyId: id,
              tenantId,
            }).catch((e) => console.warn("Lead-Match TG alert skip:", e?.message || e));
          });
        } catch {
          // Safely ignored outside a Next.js HTTP request scope
        }
      }
      
      // Price Drop Logic (Sale & Rent)
      const currentSalePrice = Number(safeValues.price || safeValues.original_price || 0);
      const oldSalePrice = Number(existing.price || existing.original_price || 0);
      const currentRentPrice = Number(safeValues.rental_price || safeValues.original_rental_price || 0);
      const oldRentPrice = Number(existing.rental_price || existing.original_rental_price || 0);
  
      if (currentSalePrice > 0 && oldSalePrice > 0 && currentSalePrice < oldSalePrice) {
        await sendPriceDropNotification({ id, title: displayTitle }, oldSalePrice, currentSalePrice, "SALE").catch(e => console.warn("Price Drop Notif skip:", e.message));
        await inngest.send({
          name: "property.price_dropped",
          data: {
            propertyId: id,
            title: displayTitle,
            priceType: "SALE",
            oldPrice: oldSalePrice,
            newPrice: currentSalePrice,
            popularArea: safeValues.popular_area || existing.popular_area || null,
            tenantId,
          },
        }).catch(e => console.warn("Inngest price_dropped skip:", e.message));
      } else if (currentRentPrice > 0 && oldRentPrice > 0 && currentRentPrice < oldRentPrice) {
        await sendPriceDropNotification({ id, title: displayTitle }, oldRentPrice, currentRentPrice, "RENT").catch(e => console.warn("Price Drop Notif skip:", e.message));
        await inngest.send({
          name: "property.price_dropped",
          data: {
            propertyId: id,
            title: displayTitle,
            priceType: "RENT",
            oldPrice: oldRentPrice,
            newPrice: currentRentPrice,
            popularArea: safeValues.popular_area || existing.popular_area || null,
            tenantId,
          },
        }).catch(e => console.warn("Inngest price_dropped skip:", e.message));
      }
  
      if (safeValues.requires_ai_review) {
        await inngest.send({ name: "property.created", data: { propertyId: id, userId: user.id, tenantId } }).catch(e => console.warn("Inngest AI review skip:", e.message));
      }
    } catch (sideEffectError) {
      console.warn("Post-update side effects partially failed (non-critical):", sideEffectError);
    }

    revalidatePath("/protected/properties");
    await refreshProjectStatsView(supabase);

    const oldProjectId = (data as any)?.project_id;
    const newProjectId = safeValues.project_id;
    let projectSlug: string | null = null;
    let oldProjectSlug: string | null = null;

    if (newProjectId) {
      const { data: proj } = await supabase
        .from("projects")
        .select("slug")
        .eq("id", newProjectId)
        .maybeSingle();
      projectSlug = proj?.slug || null;
    }

    if (oldProjectId && oldProjectId !== newProjectId) {
      const { data: oldProj } = await supabase
        .from("projects")
        .select("slug")
        .eq("id", oldProjectId)
        .maybeSingle();
      oldProjectSlug = oldProj?.slug || null;
    }

    await revalidatePropertyPublicCache({ 
      slug: seoData.slug, 
      oldSlug: data.slug, 
      projectId: newProjectId,
      oldProjectId,
      projectSlug,
      oldProjectSlug,
      tenantId,
    });

    return { success: true, message: "อัปเดตข้อมูลสำเร็จ", propertyId: id, slug: seoData.slug };
  } catch (err: unknown) {
    console.error("updatePropertyAction error:", err);
    if ((err as any)?.name === "AuthzError" || (err as any)?.code === "AUTHZ_ERROR") {
      return authzFail(err);
    }
    return { success: false, message: mapDbError(err) };
  }
}

/**
 * Update property status (Hardened V3)
 */
export async function updatePropertyStatusAction(input: {
  id: string;
  status: PropertyStatus;
}): Promise<UpdatePropertyStatusResult> {
  try {
    const { supabase, user, role, tenantId } = await requireAuthContext();
    assertStaff(role);

    const { data: existing, error: fetchErr } = await supabase
      .from("properties_core")
      .select(`
        id, slug, tenant_id, status, created_by, assigned_to, project_id,
        properties_details ( title, meta_data )
      `)
      .eq("id", input.id)
      .single();

    if (fetchErr || !existing) return { success: false, message: "ไม่พบข้อมูลทรัพย์" };
    
    const propertyTenantId = existing.tenant_id;
    if (!propertyTenantId) return { success: false, message: "ข้อมูลทรัพย์ไม่มีข้อมูลสาขาประกอบอยู่" };

    // 🛡️ Elite Hardening: Verify tenant access for non-admins
    if (role !== "ADMIN") {
      // If user has a specific active tenant context, ensure it matches the property's tenant
      if (tenantId && tenantId !== propertyTenantId) {
        return { success: false, message: "Unauthorized: You do not have access to this branch" };
      }

      // If user has cross-branch context (tenantId is undefined due to "ALL" cookie),
      // we must verify they are a member of the property's tenant
      if (!tenantId) {
        const { data: member } = await supabase
          .from("tenant_members_v3")
          .select("role")
          .eq("tenant_id", propertyTenantId)
          .eq("identity_id", user.id)
          .maybeSingle();

        if (!member) {
          return { success: false, message: "Unauthorized: You are not a member of this branch" };
        }
      }
    }

    type MultiLang = { th?: string; en?: string; cn?: string; ru?: string };
    const details = existing.properties_details as unknown as { title: MultiLang; meta_data: Record<string, unknown> } | null;
    const meta = details?.meta_data;

    const canBypassOwnership = role === "ADMIN" || role === "MANAGER";
    const createdBy = existing.created_by || (meta?.created_by as string | undefined);
    const isOwner = (createdBy && createdBy === user.id) || (existing.assigned_to === user.id);

    if (!isOwner && !canBypassOwnership) {
      return { success: false, message: "คุณไม่มีสิทธิ์เปลี่ยนสถานะทรัพย์สินของผู้อื่น" };
    }
    
    if (meta?.requires_ai_review && input.status !== "DRAFT") {
      return { success: false, message: "กรุณาตรวจสอบข้อมูล AI ในหน้าแก้ไขก่อนเปลี่ยนสถานะ" };
    }

    const oldStatusStr = getStatusFromDb(existing.status);

    // 1. Update status directly to properties_core
    const { error: directError } = await supabase
      .from("properties_core")
      .update({ status: PROPERTY_STATUS_DB_VALUE[input.status as PropertyStatus] })
      .eq("id", input.id);
    
    if (directError) return { success: false, message: mapDbError(directError) };

    // 2. Sync inventory if transitioning into or out of SOLD/RENTED
    if (input.status === "SOLD" || input.status === "RENTED" || oldStatusStr === "SOLD" || oldStatusStr === "RENTED") {
      const isEntering = input.status === "SOLD" || input.status === "RENTED";
      const targetDealType = (input.status === "RENTED" || oldStatusStr === "RENTED") ? "RENT" : "SALE";
      
      await supabase.rpc("sync_property_inventory_atomic", {
        p_property_id: input.id,
        p_adjustment: isEntering ? 1 : -1,
        p_deal_type: targetDealType,
        p_tenant_id: propertyTenantId
      });
    }

    await logAudit({ supabase, user, role }, {
      action: "property.status_update",
      entity: "properties_core",
      entityId: input.id,
      summary: `Changed status from ${oldStatusStr} to ${input.status}`,
      metadata: { old_status: oldStatusStr, new_status: input.status }
    });

    if ((input.status === "SOLD" || input.status === "RENTED") && oldStatusStr !== (input.status as string)) {
      const title = details?.title?.th || "Property";
      await sendStatusUpdateNotification({ id: input.id, title }, input.status as "SOLD" | "RENTED");
    }

    // 🔔 Instant Telegram Lead-Match Alert post-response via Next.js after() when toggled -> ACTIVE
    if (input.status === "ACTIVE" && oldStatusStr !== "ACTIVE") {
      try {
        after(async () => {
          await notifyMatchingLeadsForNewProperty({
            propertyId: input.id,
            tenantId: existing.tenant_id,
          }).catch((e) => console.warn("Lead-Match TG alert skip:", e?.message || e));
        });
      } catch {
        // Safely ignored outside a Next.js HTTP request scope
      }
    }

    revalidatePath("/protected/properties");
    await refreshProjectStatsView(supabase);

    let statusProjectSlug: string | null = null;
    if (existing.project_id) {
      const { data: proj } = await supabase
        .from("projects")
        .select("slug")
        .eq("id", existing.project_id)
        .maybeSingle();
      statusProjectSlug = proj?.slug || null;
    }
    await revalidatePropertyPublicCache({ slug: existing.slug, projectId: existing.project_id, projectSlug: statusProjectSlug, tenantId: existing.tenant_id });
    return { success: true, message: "อัปเดตสถานะสำเร็จ" };
  } catch (err) {
    return { success: false, message: mapDbError(err) };
  }
}

/**
 * 🚀 Elite Tool: Manual AI Review Trigger
 */
export async function triggerPropertyAiReviewAction(propertyId: string) {
  try {
    const { supabase, user, role, tenantId: contextTenantId } = await requireAuthContext();
    assertStaff(role);

    // Resolve tenantId from the property record
    const { data: existing, error: findErr } = await supabase
      .from("properties_core")
      .select("tenant_id")
      .eq("id", propertyId)
      .single();

    if (findErr || !existing) throw new Error("Property not found");
    const tenantId = existing.tenant_id;
    if (!tenantId) throw new Error("ไม่พบข้อมูลสาขาในระบบ");

    // Verify membership if not admin and context tenant does not match the property's tenant
    if (role !== "ADMIN" && contextTenantId !== tenantId) {
      const { data: member } = await supabase
        .from("tenant_members_v3")
        .select("role")
        .eq("tenant_id", tenantId)
        .eq("identity_id", user.id)
        .maybeSingle();
      if (!member) throw new Error("คุณไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลของสาขานี้");
    }

    const { error } = await supabase.from("properties_core").update({ status: PROPERTY_STATUS_DB_VALUE["DRAFT"] }).eq("id", propertyId).eq("tenant_id", tenantId);
    if (error) throw error;

    await inngest.send({ name: "property.created", data: { propertyId, userId: user.id, tenantId } }).catch(e => console.warn("Inngest skip:", e.message));
    await logAudit({ supabase, user, role }, { action: "property.ai_refresh", entity: "properties_core", entityId: propertyId });
    revalidatePath("/protected/properties");
    return { success: true, message: "กำลังเริ่มการประมวลผล AI หลังบ้าน..." };
  } catch (e: unknown) {
    console.error("triggerPropertyAiReviewAction error:", e);
    return { success: false, message: mapDbError(e) };
  }
}
