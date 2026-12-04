import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ServicesPageClient from "../../services/ServicesPageClient";
import { siteConfig } from "@/lib/site-config";
import { getSeoAlternates } from "@/lib/seo-utils";
import { getServerTranslations, normalizeLocale, getLangPrefix } from "@/lib/i18n";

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
  const { t, language } = await getServerTranslations(normalizeLocale(normalizedLang));
  const langPrefix = getLangPrefix(language);
  return {
    title: { absolute: t("metadata.services_title", { siteName: siteConfig.name }) },
    description: t("metadata.services_description"),
    alternates: getSeoAlternates(`${langPrefix}/services`),
  };
}

export default async function MultilingualServicesPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  if (!VALID_FOREIGN_LANGS.includes(lang?.toLowerCase())) notFound();
  return <ServicesPageClient />;
}
