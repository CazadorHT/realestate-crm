import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildShortTermRentMetadata,
  ShortTermRentPageContent,
} from "../../../properties/short-term-rent/short-term-rent-content";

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
  return buildShortTermRentMetadata(normalizedLang);
}

export default async function MultilingualShortTermRentPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) {
    notFound();
  }
  return <ShortTermRentPageContent locale={normalizedLang} />;
}
