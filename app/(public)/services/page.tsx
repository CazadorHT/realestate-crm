import type { Metadata } from "next";
import ServicesPageClient from "./ServicesPageClient";
import { siteConfig } from "@/lib/site-config";
import { getSeoAlternates } from "@/lib/seo-utils";
import { getServerTranslations } from "@/lib/i18n";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerTranslations("th");
  return {
    title: {
      absolute: t("metadata.services_title", { siteName: siteConfig.name }),
    },
    description: t("metadata.services_description"),
    alternates: getSeoAlternates("/services"),
  };
}

export default function ServicesPage() {
  return <ServicesPageClient />;
}
