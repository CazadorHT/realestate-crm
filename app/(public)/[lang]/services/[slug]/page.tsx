import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildServiceDetailMetadata,
  ServiceDetailContent,
} from "../../../services/[slug]/service-detail-content";

export const revalidate = 31536000;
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
  return buildServiceDetailMetadata(slug, normalizedLang);
}

export default async function MultilingualServiceDetailPage(props: {
  params: Promise<{ lang: string; slug: string }>;
}) {
  const { lang, slug } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) notFound();
  return <ServiceDetailContent slug={slug} locale={normalizedLang} />;
}
