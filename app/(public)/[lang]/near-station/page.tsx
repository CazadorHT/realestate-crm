import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildNearStationMetadata, NearStationHubContent } from "../../near-station/near-station-content";

export const revalidate = 31536000;
const VALID_FOREIGN_LANGS = ["en", "zh", "ru"];

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "zh" }, { lang: "ru" }];
}

export async function generateMetadata(props: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) return {};
  return buildNearStationMetadata(normalizedLang);
}

export default async function MultilingualNearStationPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) notFound();
  return <NearStationHubContent locale={normalizedLang} />;
}
