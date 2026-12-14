"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { type Database } from "@/lib/database.types.generated";
import { randomUUID } from "crypto";
import { inngest } from "@/lib/inngest/client";
import {
  requireAuthContext,
  assertStaff,
  authzFail,
  AuthzError,
} from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { getPublicImageUrl } from "../image-utils";
import { getSystemConfig } from "@/lib/actions/system-config";
import { PropertyFormValues } from "../schema";
import {
  CreatePropertyResult,
  DuplicatePropertyResult,
  PropertyRow,
} from "../types";
import { purgeCloudflareCache } from "@/lib/cloudflare";
import { refreshProjectStatsView } from "./refresh-stats";
import { revalidatePropertyPublicCache } from "./revalidate-property-cache";
import { notifyMatchingLeadsForNewProperty } from "@/lib/services/property-lead-alert";
import {
  PROPERTY_STATUS_DB_VALUE,
  LISTING_TYPE_DB_VALUE,
  PROPERTY_TYPE_DB_VALUE,
  getListingTypeFromDb,
  getPropertyTypeFromDb,
} from "../labels";
import {
  finalizeUploadSession,
  validatePropertyImagePaths,
  PROPERTY_IMAGES_BUCKET,
} from "../logic/images";
import { generateKeywords, prepareSEOData } from "../logic/seo";
import { FormSchema } from "../schema";
import { mapDbError } from "@/lib/db-error";
import { encrypt, generateBlindIndex } from "@/lib/crypto";
import { isCbdProperty } from "@/lib/property-utils";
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
 * Resolve tenant ID from context, member profile, or system config.
 * Throws an error if no tenant ID is found to prevent cross-tenant data leaks.
 */
async function resolveTenantId(
  supabase: any,
  userId: string,
  contextTenantId?: string,
  branchId?: string
): Promise<string> {
  if (contextTenantId) return contextTenantId;

  // 1. Resolve from branch selection if provided
  if (branchId) {
    const { data: branch } = await supabase
      .from("branches_v3")
      .select("tenant_id")
      .eq("id", branchId)
      .maybeSingle();
    if (branch?.tenant_id) {
      return branch.tenant_id;
    }
  }

  // 2. Fallback to user membership
  const { data: member } = await supabase
    .from("tenant_members_v3")
    .select("tenant_id")
    .eq("identity_id", userId)
    .limit(1)
    .maybeSingle();

  if (member?.tenant_id) {
    return member.tenant_id;
  }

  const { default_tenant_id } = await getSystemConfig();
  if (default_tenant_id) {
    return default_tenant_id;
  }

  // Fallback to the first tenant registered in the system (Bulletproof for global admins / single-tenant layout)
  const { data: fallbackTenant } = await supabase
    .from("tenants_v3")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (fallbackTenant?.id) {
    return fallbackTenant.id;
  }

  throw new Error("Unauthorized: Tenant ID is required but missing");
}

/**
 * Create property with images
 */
export async function createPropertyAction(
  values: PropertyFormValues,
  sessionId: string,
): Promise<CreatePropertyResult> {
  try {
    // ✅ Step 1.2: require auth context (แทน getUser แบบเดิม)
    const { supabase, user, role, tenantId: contextTenantId } = await requireAuthContext();
    assertStaff(role);
    
    const tenantId = await resolveTenantId(supabase, user.id, contextTenantId, values.branch_id);
    if (!sessionId)
      return { success: false, message: "Missing upload session" };

    // 1) Validate form data คือ การตรวจสอบความถูกต้องของข้อมูลฟอร์ม
    const parsed = FormSchema.safeParse(values);
    if (!parsed.success) {
      return {
        success: false,
        message: parsed.error.issues[0].message,
      };
    }
    const safeValues = parsed.data;

    const {
      images,
      agent_ids,
      feature_ids,
      video_url,
      co_agent_name,
      co_agent_phone,
      co_agent_contact_id,
      ...propertyData
    } = safeValues;

    // 🧠 Auto-Status Logic: AI Draft Enforcement
    // Skip review for staff manual creation
    if (role === "ADMIN" || role === "MANAGER") {
      propertyData.requires_ai_review = false;
    }

    if (propertyData.requires_ai_review) {
      propertyData.status = "DRAFT";
    }

    // ✅ image paths ต้องอยู่ภายใต้ properties/ หรือ tenant_id/properties/ หรือ tenant_id อื่นๆ ที่ผู้ใช้สังกัดอยู่ (ADMIN สามารถข้ามได้)
    if (images?.length && role !== "ADMIN") {
      const { data: memberships } = await supabase
        .from("tenant_members_v3")
        .select("tenant_id")
        .eq("identity_id", user.id);
      const userTenantIds = memberships?.map((m: any) => m.tenant_id) || [];

      const invalid = images.find((p) => {
        if (p.startsWith("properties/")) return false;
        if (p.startsWith(`${tenantId}/properties/`)) return false;
        if (userTenantIds.some((utId: string) => utId && p.startsWith(`${utId}/properties/`))) return false;
        return true;
      });
      if (invalid) {
        return {
          success: false,
          message: "Invalid image path (ownership mismatch)",
        };
      }
    }

    // SEO & Keywords
    const mainImageUrl = images?.[0] ? getPublicImageUrl(images[0]) : undefined;
    const finalKeywords = generateKeywords(safeValues);
    const seoData = prepareSEOData(
      {
        ...propertyData,
        main_image: mainImageUrl,
      },
      safeValues,
    );

    const mergedKeywords = Array.from(
      new Set([...(seoData.metaKeywords || []), ...finalKeywords]),
    );

    const hasSaleDiscount = !!(propertyData.price && propertyData.original_price && Number(propertyData.price) < Number(propertyData.original_price));
    const hasRentDiscount = !!(propertyData.rental_price && propertyData.original_rental_price && Number(propertyData.rental_price) < Number(propertyData.original_rental_price));

    const finalSalePrice = hasSaleDiscount
      ? Number(propertyData.price)
      : (propertyData.original_price != null && Number(propertyData.original_price) > 0
          ? Number(propertyData.original_price)
          : (propertyData.price != null ? Number(propertyData.price) : null));

    const finalRentPrice = hasRentDiscount
      ? Number(propertyData.rental_price)
      : (propertyData.original_rental_price != null && Number(propertyData.original_rental_price) > 0
          ? Number(propertyData.original_rental_price)
          : (propertyData.rental_price != null ? Number(propertyData.rental_price) : null));

    const finalOriginalSalePrice = hasSaleDiscount
      ? Number(propertyData.original_price)
      : finalSalePrice;

    const finalOriginalRentPrice = hasRentDiscount
      ? Number(propertyData.original_rental_price)
      : finalRentPrice;

    // Calculate is_hot_deal status
    const isHotDeal = !!(
      hasSaleDiscount ||
      hasRentDiscount ||
      (mergedKeywords && mergedKeywords.some((k: string) => ["hot deal", "hotdeal", "hot_deal"].includes(k.toLowerCase().trim())))
    );

    // 1. Insert into properties_core (Hot Table)
    const { data: core, error: coreError } = await supabase
      .from("properties_core")
      .insert({
        tenant_id: tenantId,
        branch_id: safeValues.branch_id,
        project_id: safeValues.project_id || null,
        status: PROPERTY_STATUS_DB_VALUE[propertyData.status || "DRAFT"],
        listing_type: LISTING_TYPE_DB_VALUE[propertyData.listing_type || "SALE"],
        property_type: PROPERTY_TYPE_DB_VALUE[propertyData.property_type || "CONDO"],
        sale_price: finalSalePrice,
        rent_price: finalRentPrice,
        currency: propertyData.currency || "THB",
        bedrooms: propertyData.bedrooms,
        bathrooms: propertyData.bathrooms,
        floor_area: propertyData.size_sqm,
        land_area: propertyData.land_size_sqwah,
        owner_id: safeValues.owner_id,
        assigned_to: safeValues.assigned_to || user.id,
        created_by: user.id,
        is_exclusive: !!safeValues.is_exclusive,
        is_hot_deal: isHotDeal,
        verified: !!safeValues.verified,
        h3_index_res8: safeValues.h3_index_res8,
        price_per_sqm: safeValues.price_per_sqm,
        slug: seoData.slug,
      })
      .select("id")
      .single();

    if (coreError || !core) {
      return { success: false, message: mapDbError(coreError) };
    }

    // Enrich Popular Area Translations from master table if missing or matching Thai
    let popularAreaEn = propertyData.popular_area_en;
    let popularAreaCn = propertyData.popular_area_cn;
    let popularAreaRu = propertyData.popular_area_ru;

    if (propertyData.popular_area) {
      const { data: areaV3 } = await supabase
        .from("popular_areas_v3")
        .select("name")
        .eq("name->>th", propertyData.popular_area)
        .maybeSingle();

      if (areaV3?.name && typeof areaV3.name === "object") {
        const n = areaV3.name as any;
        if (!popularAreaEn || popularAreaEn === propertyData.popular_area) popularAreaEn = n.en || popularAreaEn;
        if (!popularAreaCn || popularAreaCn === propertyData.popular_area) popularAreaCn = n.cn || popularAreaCn;
        if (!popularAreaRu || popularAreaRu === propertyData.popular_area) popularAreaRu = n.ru || popularAreaRu;
      } else {
        const { data: areaData } = await supabase
          .from("popular_areas")
          .select("name_en, name_cn, name_ru")
          .eq("name", propertyData.popular_area)
          .maybeSingle();

        if (areaData) {
          if (!popularAreaEn || popularAreaEn === propertyData.popular_area) popularAreaEn = areaData.name_en || popularAreaEn;
          if (!popularAreaCn || popularAreaCn === propertyData.popular_area) popularAreaCn = areaData.name_cn || popularAreaCn;
          if (!popularAreaRu || popularAreaRu === propertyData.popular_area) popularAreaRu = areaData.name_ru || popularAreaRu;
        }
      }
    }

    // Resolve coordinates once on save from shortened/full Google Maps link (3s fail-safe)
    const sanitizedMapsLink = sanitizeGoogleMapsInput(propertyData.google_maps_link) || propertyData.google_maps_link;
    const extractedMapCoords = sanitizedMapsLink
      ? await resolveAndExtractCoordinates(sanitizedMapsLink)
      : null;

    // 2. Insert into properties_details (Warm Layer / JSONB)
    const { error: detailsError } = await supabase
      .from("properties_details")
      .insert({
        property_id: core.id,
        title: {
          th: propertyData.title,
          en: propertyData.title_en,
          cn: propertyData.title_cn,
          ru: propertyData.title_ru,
        },
        description: {
          th: propertyData.description,
          en: propertyData.description_en,
          cn: propertyData.description_cn,
          ru: propertyData.description_ru,
        },
        address_info: {
          th: propertyData.address_line1,
          en: propertyData.address_line1_en,
          cn: propertyData.address_line1_cn,
          ru: propertyData.address_line1_ru,
          province: propertyData.province,
          district: propertyData.district,
          subdistrict: propertyData.subdistrict,
          postal_code: propertyData.postal_code,
          maps_link: sanitizedMapsLink,
          latitude: extractedMapCoords?.lat ?? null,
          longitude: extractedMapCoords?.lng ?? null,
          popular_area: propertyData.popular_area,
          popular_area_en: popularAreaEn,
          popular_area_cn: popularAreaCn,
          popular_area_ru: popularAreaRu,
          slug: seoData.slug, // V3 Standard: Store slug in address_info too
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
          maintenance_fee: propertyData.maintenance_fee,
          parking_fee: propertyData.parking_fee_additional,
          min_contract_months: propertyData.min_contract_months,
          electricity_charge: propertyData.electricity_charge,
          water_charge: propertyData.water_charge,
          commission_sale: propertyData.commission_sale_percentage,
          commission_rent: propertyData.commission_rent_months,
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
          slug: seoData.slug,
          meta_title: seoData.metaTitle,
          meta_description: seoData.metaDescription,
          keywords: mergedKeywords,
          agent_ids: agent_ids,
          feature_ids: feature_ids,
          co_agent: {
            is_co_agent: safeValues.is_co_agent,
            name: co_agent_name,
            phone: co_agent_phone,
            contact_id: co_agent_contact_id,
          },
          requires_ai_review: propertyData.requires_ai_review,
          created_by: user.id,
          property_source: propertyData.property_source,
          catalog_target_listing_type:
            safeValues.listing_type === "SALE"
              ? "SALE"
              : safeValues.listing_type === "RENT"
                ? "RENT"
                : safeValues.catalog_target_listing_type || "ALL",
          video_url: safeValues.video_url,
          floor_plan_url: safeValues.floor_plan_url,
          bumped_at: new Date().toISOString(),
          version: 1,
        },
      });

    if (detailsError) {
      // Rollback core insert on details failure
      await supabase.from("properties_core").delete().eq("id", core.id);
      return { success: false, message: mapDbError(detailsError) };
    }

    // 3. Insert Relations (Agents/Features Bridge)
    if (agent_ids && agent_ids.length > 0) {
      await supabase.from("property_agents").insert(agent_ids.map(aId => ({ property_id: core.id, agent_id: aId })));
    }
    if (feature_ids && feature_ids.length > 0) {
      await supabase.from("property_features").insert(feature_ids.map(fId => ({ property_id: core.id, feature_id: fId })));
    }

    // 4. Insert into property_media_v3
    if (images && images.length > 0) {
      const mediaRows = images.map((storagePath, index) => ({
        property_id: core.id,
        storage_path: storagePath,
        url: getPublicImageUrl(storagePath),
        is_cover: index === 0,
        sort_order: index,
        media_type: "image",
      }));

      const { error: mediaError } = await supabase
        .from("property_media_v3")
        .insert(mediaRows);

      if (mediaError) {
        // Critical rollback if media fails
        await supabase.from("properties_details").delete().eq("property_id", core.id);
        await supabase.from("properties_core").delete().eq("id", core.id);
        return { success: false, message: "บันทึกรูปภาพไม่สำเร็จ: " + mapDbError(mediaError) };
      }
    }

    await finalizeUploadSession({
      supabase,
      userId: user.id,
      sessionId,
      propertyId: core.id,
      usedPaths: images ?? [],
    });

    // Sync project address if property is linked to a project
    await syncProjectAddress(supabase, safeValues.project_id, safeValues);

    await logAudit(
      { supabase, user, role },
      {
        action: "property.create",
        entity: "properties_core",
        entityId: core.id,
        metadata: {
          imagesCount: images?.length ?? 0,
          sessionId,
        },
      },
    );
    revalidatePath("/protected/properties");
    await refreshProjectStatsView(supabase);

    let projectSlug: string | null = null;
    if (safeValues.project_id) {
      const { data: proj } = await supabase
        .from("projects")
        .select("slug")
        .eq("id", safeValues.project_id)
        .maybeSingle();
      projectSlug = proj?.slug || null;
    }
    await revalidatePropertyPublicCache({ slug: seoData.slug, projectId: safeValues.project_id, projectSlug, tenantId });

    // 🚀 Step 6: Background Job (Non-blocking)
    await (inngest.send({
      name: "property.created",
      data: {
        propertyId: core.id,
        userId: user.id,
        tenantId: tenantId,
      },
    }) as any)?.catch((e: any) => console.warn("Inngest property.created skip:", e.message));

    // 🔔 Step 7: Instant Telegram Lead-Match Alert post-response via Next.js after() (0ms UI latency)
    if (safeValues.status === "ACTIVE") {
      try {
        after(async () => {
          await notifyMatchingLeadsForNewProperty({
            propertyId: core.id,
            tenantId,
          }).catch((e) => console.warn("Lead-Match TG alert skip:", e?.message || e));
        });
      } catch {
        // Safely ignored when invoked outside a Next.js HTTP request scope (e.g. unit tests / scripts)
      }
    }


    return {
      success: true,
      message: "สร้างทรัพย์ใหม่สำเร็จ",
      propertyId: core.id,
      slug: seoData.slug,
    };
  } catch (err: unknown) {
    console.error("createPropertyAction → error:", err);
    if (err instanceof AuthzError) {
      return authzFail(err);
    }
    return { success: false, message: mapDbError(err) };
  }
}

/**
 * Duplicate property
 */
export async function duplicatePropertyAction(
  id: string,
): Promise<DuplicatePropertyResult> {
  try {
    const { supabase, user, role, tenantId: contextTenantId } = await requireAuthContext();
    assertStaff(role);
    
    const tenantId = await resolveTenantId(supabase, user.id, contextTenantId);


    const { data: core } = await supabase
      .from("properties_core")
      .select("branch_id, project_id, listing_type, property_type, sale_price, rent_price, currency, bedrooms, bathrooms, floor_area, land_area, price_per_sqm, owner_id, assigned_to, is_exclusive, verified, h3_index_res8")
      .eq("id", id)
      .single();
    const { data: details } = await supabase
      .from("properties_details")
      .select("title, description, address_info, amenities, pricing_details, transit_info, meta_data")
      .eq("property_id", id)
      .single();
    const { data: media } = await supabase
      .from("property_media_v3")
      .select("storage_path, url, is_cover, sort_order, media_type")
      .eq("property_id", id)
      .order("sort_order");

    if (!core) return { success: false, message: "Property not found" };

    const oldTitle = (details?.title as Record<string, string>)?.th || "";
    const newTitle = `(Copy) ${oldTitle}`;

    // Synthetic safeValues for duplication
    const syntheticSafeValues = {
      listing_type: getListingTypeFromDb(core.listing_type),
      property_type: getPropertyTypeFromDb(core.property_type),
      is_pet_friendly: (details?.amenities as Record<string, boolean>)?.is_pet_friendly,
      is_fully_furnished: (details?.amenities as Record<string, boolean>)?.is_fully_furnished,
    } as PropertyFormValues;
    
    const seoData = prepareSEOData({
      title: newTitle,
      listing_type: syntheticSafeValues.listing_type,
      property_type: syntheticSafeValues.property_type,
      address_line1: (details?.address_info as Record<string, string>)?.th || "",
      province: (details?.address_info as Record<string, string>)?.province || "",
      district: (details?.address_info as Record<string, string>)?.district || "",
      description: (details?.description as Record<string, string>)?.th || "",
      main_image: media?.find((img) => img.is_cover)?.url || undefined,
    } as Record<string, unknown>, syntheticSafeValues);
    const uniqueSlug = `${seoData.slug}-copy-${crypto.randomUUID().slice(0, 4)}`;

    // --- V3 ARCHITECTURE DUPLICATION ---
    // 1. Insert into properties_core
    const { data: insertedCore, error: coreErr } = await supabase
      .from("properties_core")
      .insert({
        tenant_id: tenantId,
        branch_id: core.branch_id,
        project_id: core.project_id,
        status: PROPERTY_STATUS_DB_VALUE["DRAFT"],
        listing_type: core.listing_type,
        property_type: core.property_type,
        sale_price: core.sale_price,
        rent_price: core.rent_price,
        currency: core.currency,
        bedrooms: core.bedrooms,
        bathrooms: core.bathrooms,
        floor_area: core.floor_area,
        land_area: core.land_area,
        price_per_sqm: core.price_per_sqm,
        owner_id: core.owner_id,
        assigned_to: user.id,
        created_by: user.id,
        is_exclusive: core.is_exclusive,
        verified: core.verified,
        h3_index_res8: core.h3_index_res8,
        slug: uniqueSlug,
      })
      .select("id")
      .single();

    if (coreErr || !insertedCore) {
      return { success: false, message: mapDbError(coreErr) ?? "Duplicate Core ไม่สำเร็จ" };
    }

    const newPropertyId = insertedCore.id;

    // 2. Insert into properties_details
    const { error: detailsErr } = await supabase
      .from("properties_details")
      .insert({
        property_id: newPropertyId,
        title: {
          ...((details?.title as Record<string, any>) || {}),
          th: newTitle,
        },
        description: details?.description || {},
        address_info: {
          ...((details?.address_info as Record<string, any>) || {}),
          slug: uniqueSlug,
        },
        amenities: details?.amenities || {},
        pricing_details: {
          ...((details?.pricing_details as Record<string, any>) || {}),
          min_contract_months: (details?.pricing_details as Record<string, any>)?.min_contract_months ?? null,
        },
        transit_info: details?.transit_info || [],
        meta_data: {
          ...((details?.meta_data as Record<string, any>) || {}),
          slug: uniqueSlug,
          meta_title: seoData.metaTitle,
          meta_description: seoData.metaDescription,
          keywords: seoData.metaKeywords,
          created_by: user.id,
          version: 1,
        },
      });

    if (detailsErr) {
      // Rollback core
      await supabase.from("properties_core").delete().eq("id", newPropertyId);
      return { success: false, message: mapDbError(detailsErr) ?? "Duplicate Details ไม่สำเร็จ" };
    }

    // ✅ Step 4.2: copy images rows & files (Copying actual files in storage to prevent broken images on deletion)
    if (media && media.length > 0) {
      const newMedia = [];
      for (const img of media) {
        if (img.storage_path) {
          const parts = img.storage_path.split("/");
          const filename = parts[parts.length - 1];
          const fileParts = filename.split(".");
          const ext = fileParts.length > 1 ? fileParts.pop() : "webp";
          const newFilename = `${randomUUID()}.${ext}`;
          const newPath = `${tenantId}/properties/${user.id}/duplicate/${newFilename}`;

          // Copy file via R2-first (supports R2-only images + legacy Supabase images with 0 Supabase Egress)
          let copiedOk = false;
          const { fetchPropertyImageBuffer, uploadPropertyImageR2First } = await import("@/lib/r2-worker");
          const fetched = await fetchPropertyImageBuffer(img.storage_path, PROPERTY_IMAGES_BUCKET);
          if (fetched) {
            const upRes = await uploadPropertyImageR2First(
              newPath,
              fetched.buffer,
              fetched.contentType || "image/webp",
              { upsert: true, bucket: PROPERTY_IMAGES_BUCKET }
            );
            copiedOk = upRes.ok;
          }
          if (!copiedOk) {
            const { error: copyErr } = await supabase.storage
              .from(PROPERTY_IMAGES_BUCKET)
              .copy(img.storage_path, newPath);
            copiedOk = !copyErr;
            if (copyErr) {
              console.error(`Failed to copy storage file from ${img.storage_path} to ${newPath}:`, copyErr);
            }
          }

          if (copiedOk) {
            newMedia.push({
              property_id: newPropertyId,
              storage_path: newPath,
              url: getPublicImageUrl(newPath, PROPERTY_IMAGES_BUCKET),
              is_cover: img.is_cover,
              sort_order: img.sort_order,
              media_type: img.media_type,
            });

            // Tracking row in property_image_uploads
            await supabase
              .from("property_image_uploads")
              .insert({
                user_id: user.id,
                session_id: `dup-${newPropertyId.slice(0, 8)}`,
                storage_path: newPath,
                status: "ATTACHED",
                property_id: newPropertyId,
              });
          } else {
            // Fallback: reuse path if copy fails
            newMedia.push({
              property_id: newPropertyId,
              storage_path: img.storage_path,
              url: img.url,
              is_cover: img.is_cover,
              sort_order: img.sort_order,
              media_type: img.media_type,
            });
          }
        }
      }
      if (newMedia.length > 0) {
        await supabase.from("property_media_v3").insert(newMedia);
      }
    }

    // ✅ Step 4.3: copy agent & feature relations
    const [{ data: oldAgents }, { data: oldFeatures }] = await Promise.all([
      supabase.from("property_agents").select("agent_id").eq("property_id", id),
      supabase.from("property_features").select("feature_id").eq("property_id", id)
    ]);

    if (oldAgents && oldAgents.length > 0) {
      await supabase.from("property_agents").insert(oldAgents.map(a => ({ property_id: newPropertyId, agent_id: a.agent_id })));
    }
    if (oldFeatures && oldFeatures.length > 0) {
      await supabase.from("property_features").insert(oldFeatures.map(f => ({ property_id: newPropertyId, feature_id: f.feature_id })));
    }

    revalidatePath("/protected/properties");
    await refreshProjectStatsView(supabase);

    let duplicateProjectSlug: string | null = null;
    if (core.project_id) {
      const { data: proj } = await supabase
        .from("projects")
        .select("slug")
        .eq("id", core.project_id)
        .maybeSingle();
      duplicateProjectSlug = proj?.slug || null;
    }
    await revalidatePropertyPublicCache({ slug: uniqueSlug, projectId: core.project_id, projectSlug: duplicateProjectSlug });

    // 🚀 Step 4.5: Background Job (Non-blocking)
    await (inngest.send({
      name: "property.created",
      data: {
        propertyId: newPropertyId,
        userId: user.id,
        tenantId: tenantId,
      },
    }) as any)?.catch((e: any) => console.warn("Inngest property.created duplicate skip:", e.message));


    return {
      success: true,
      message: "คัดลอกทรัพย์สำเร็จ",
      propertyId: newPropertyId,
    };
  } catch (err: unknown) {
    console.error("duplicatePropertyAction → error:", err);
    if (err instanceof AuthzError) {
      return authzFail(err);
    }
    return { success: false, message: mapDbError(err) };
  }
}
