import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildPrivacyPolicyMetadata,
  PrivacyPolicyContent,
} from "../../privacy-policy/privacy-policy-content";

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
  return buildPrivacyPolicyMetadata(normalizedLang);
}

export default async function MultilingualPrivacyPolicyPage(props: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await props.params;
  const normalizedLang = lang?.toLowerCase();
  if (!VALID_FOREIGN_LANGS.includes(normalizedLang)) notFound();
  return <PrivacyPolicyContent locale={normalizedLang} />;
}
