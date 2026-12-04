import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildAreaDetailMetadata,
  AreaDetailContent,
} from "../../../areas/[slug]/area-detail-content";

export const revalidate = 31536000; // 1 year 100% On-Demand Static ISR
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

const VALID_FOREIGN_LANGS = ["en", "zh", "ru"];

export async function generateMetadata(props: {
  params: Promise<{ lang: string; slug: string }>;
}): Promise<Metadata> {
  const { lang, slug } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) return {};
  return buildAreaDetailMetadata(slug, normalizedLang);
}

export default async function MultilingualAreaDetailPage(props: {
  params: Promise<{ lang: string; slug: string }>;
}) {
  const { lang, slug } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) notFound();
  return <AreaDetailContent slug={slug} locale={normalizedLang} />;
}
