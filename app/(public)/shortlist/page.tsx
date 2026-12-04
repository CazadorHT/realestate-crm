import type { Metadata } from "next";
import { getPublicProperties } from "@/lib/services/properties";
import { slimPropertyForCard } from "@/lib/utils/slim-property-card";
import { ShortlistClientView } from "@/components/public/shortlist/ShortlistClientView";
import type { PropertyCardProps } from "@/components/public/PropertyCard";

export const metadata: Metadata = {
  title: "รายการห้องคัดพิเศษ (Curated Shortlist) | VCC Asset",
  description: "รวมรายการอสังหาริมทรัพย์คัดพิเศษเพื่อเปรียบเทียบและนัดชมห้องจริง",
  robots: { index: false, follow: false },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PublicShortlistPage(props: {
  searchParams: Promise<{ ids?: string; title?: string; note?: string }>;
}) {
  const searchParams = await props.searchParams;
  const rawIds = Array.from(
    new Set(
      (searchParams.ids || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => UUID_RE.test(s)),
    ),
  ).slice(0, 10);

  let properties: PropertyCardProps[] = [];
  if (rawIds.length > 0) {
    const res = await getPublicProperties({
      ids: rawIds,
      limit: rawIds.length,
      includeFacets: false,
    });
    const mapById = new Map<string, PropertyCardProps>();
    for (const p of res.properties || []) {
      const slim = slimPropertyForCard(p) as unknown as PropertyCardProps;
      if (slim?.id) mapById.set(slim.id, slim);
    }
    // Preserve exact curated order from URL
    properties = rawIds
      .map((id) => mapById.get(id))
      .filter((p): p is PropertyCardProps => Boolean(p));
  }

  return (
    <ShortlistClientView
      properties={properties}
      title={searchParams.title}
      note={searchParams.note}
    />
  );
}
