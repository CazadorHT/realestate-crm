import type { Metadata } from "next";
import {
  buildProjectDetailMetadata,
  ProjectDetailContent,
} from "./project-detail-content";

export const revalidate = 31536000; // 1 year 100% Static ISR
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  return buildProjectDetailMetadata(slug, "th");
}

export default async function ProjectDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  return <ProjectDetailContent slug={slug} locale="th" />;
}
