import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicImageUrl } from "@/features/properties/image-utils";

function pickCoverImage(images: any[] | null | undefined) {
  if (!images?.length) return null;
  const cover = images.find((img) => img.is_cover) || images[0];
  if (!cover) return null;

  const raw = cover.image_url || cover.storage_path;
  return raw ? getPublicImageUrl(raw) || null : null;
}

export async function GET(
  _: Request,
  props: { params: Promise<{ id: string }> },
) {
  const params = await props.params;
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("properties")
    .select(
      `
        id,
        title,
        description,
        property_type,
        price,
        rental_price,
        bedrooms,
        bathrooms,
        created_at,
        listing_type,
        popular_area,
        province,
        district,
        subdistrict,
        address_line1,
        property_images (
          image_url,
          storage_path,
          is_cover,
          sort_order
        )
      `,
    )
    .eq("id", params.id)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to load property detail" },
      { status: 500 },
    );
  }

  if (!data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const normalizedImages = Array.isArray((data as any).property_images)
    ? (data as any).property_images.map((img: any) => ({
        ...img,
        image_url: getPublicImageUrl(img.image_url || img.storage_path) || null,
      }))
    : [];

  return NextResponse.json(
    {
      ...data,
      property_images: normalizedImages,
      cover_image_url: pickCoverImage(normalizedImages),
    },
    {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=31536000, stale-while-revalidate=86400",
      },
    },
  );
}
