import type { Metadata } from "next";
import {
  buildAreaDetailMetadata,
  AreaDetailContent,
} from "./area-detail-content";

export const revalidate = 31536000; // 1 year 100% Static ISR
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  return buildAreaDetailMetadata(slug, "th");
}

export default async function AreaDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  return <AreaDetailContent slug={slug} locale="th" />;
}
