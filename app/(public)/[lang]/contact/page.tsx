import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ContactPageClient from "../../contact/ContactPageClient";
import { siteConfig } from "@/lib/site-config";
import { getSeoAlternates } from "@/lib/seo-utils";
import { getServerTranslations, normalizeLocale, getLangPrefix } from "@/lib/i18n";
import { getSiteSettings } from "@/features/site-settings/actions";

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
    title: { absolute: t("metadata.contact_title", { siteName: siteConfig.name }) },
    description: t("metadata.contact_description"),
    alternates: getSeoAlternates(`${langPrefix}/contact`),
  };
}

export default async function MultilingualContactPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  if (!VALID_FOREIGN_LANGS.includes(lang?.toLowerCase())) notFound();
  const settings = await getSiteSettings({ publicOnly: true });
  const googleMapsUrl = settings.google_maps_url || siteConfig.googleMapsUrl;
  return <ContactPageClient googleMapsUrl={googleMapsUrl} />;
}
