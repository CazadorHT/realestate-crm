import type { Metadata } from "next";
import { buildTermsMetadata, TermsContent } from "./terms-content";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  return buildTermsMetadata("th");
}

export default async function TermsPage() {
  return <TermsContent locale="th" />;
}
