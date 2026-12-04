import type { Metadata } from "next";
import { notFound } from "next/navigation";
import FavoritesPageClient from "../../favorites/FavoritesPageClient";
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
  const title = t("metadata.favorites_title", { siteName: siteConfig.name });
  const description = t("metadata.favorites_description");
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      url: `${siteConfig.url}${langPrefix}/favorites`,
      siteName: siteConfig.name,
      type: "website",
    },
    alternates: getSeoAlternates(`${langPrefix}/favorites`),
  };
}

export default async function MultilingualFavoritesPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  if (!VALID_FOREIGN_LANGS.includes(lang?.toLowerCase())) notFound();
  return <FavoritesPageClient />;
}
