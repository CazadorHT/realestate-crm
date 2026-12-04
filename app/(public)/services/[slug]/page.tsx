import type { Metadata } from "next";
import { buildServiceDetailMetadata, ServiceDetailContent } from "./service-detail-content";

export const revalidate = 31536000;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  return buildServiceDetailMetadata(slug, "th");
}

export default async function ServiceDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  return <ServiceDetailContent slug={slug} locale="th" />;
}
