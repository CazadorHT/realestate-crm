import type { Metadata } from "next";
import {
  buildLuxuryVillaMetadata,
  LuxuryVillaPageContent,
} from "./luxury-villa-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)

export async function generateMetadata(): Promise<Metadata> {
  return buildLuxuryVillaMetadata("th");
}

export default async function LuxuryVillaPage() {
  return <LuxuryVillaPageContent locale="th" />;
}
