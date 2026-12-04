import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildPetFriendlyMetadata,
  PetFriendlyCondoPageContent,
} from "../../../properties/pet-friendly-condo/pet-friendly-condo-content";

export const revalidate = 31536000; // 1 year 100% Static ISR Edge Caching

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
  return buildPetFriendlyMetadata(normalizedLang);
}

export default async function MultilingualPetFriendlyCondoPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) {
    notFound();
  }
  return <PetFriendlyCondoPageContent locale={normalizedLang} />;
}
