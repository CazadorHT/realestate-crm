import type { Metadata } from "next";
import { buildPrivacyPolicyMetadata, PrivacyPolicyContent } from "./privacy-policy-content";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  return buildPrivacyPolicyMetadata("th");
}

export default async function PrivacyPolicyPage() {
  return <PrivacyPolicyContent locale="th" />;
}
