import type { Metadata } from "next";
import {
  buildPropertyDetailMetadata,
  PublicPropertyDetailContent,
} from "./property-detail-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  return buildPropertyDetailMetadata(slug, "th");
}

export default async function PublicPropertyDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  return <PublicPropertyDetailContent slug={slug} locale="th" />;
}
