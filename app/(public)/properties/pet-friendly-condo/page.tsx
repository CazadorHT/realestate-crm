import type { Metadata } from "next";
import {
  buildPetFriendlyMetadata,
  PetFriendlyCondoPageContent,
} from "./pet-friendly-condo-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)

export async function generateMetadata(): Promise<Metadata> {
  return buildPetFriendlyMetadata("th");
}

export default async function PetFriendlyCondoPage() {
  return <PetFriendlyCondoPageContent locale="th" />;
}
