import type { Metadata } from "next";
import ContactPageClient from "./ContactPageClient";
import { siteConfig } from "@/lib/site-config";
import { getSeoAlternates } from "@/lib/seo-utils";
import { getServerTranslations } from "@/lib/i18n";
import { getSiteSettings } from "@/features/site-settings/actions";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerTranslations("th");
  return {
    title: {
      absolute: t("metadata.contact_title", { siteName: siteConfig.name }),
    },
    description: t("metadata.contact_description"),
    alternates: getSeoAlternates("/contact"),
  };
}

export default async function ContactPage() {
  const settings = await getSiteSettings({ publicOnly: true });
  const googleMapsUrl = settings.google_maps_url || siteConfig.googleMapsUrl;
  return <ContactPageClient googleMapsUrl={googleMapsUrl} />;
}
