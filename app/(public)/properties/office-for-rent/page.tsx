import type { Metadata } from "next";
import {
  buildOfficeForRentMetadata,
  OfficeForRentPageContent,
} from "./office-for-rent-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)

export async function generateMetadata(): Promise<Metadata> {
  return buildOfficeForRentMetadata("th");
}

export default async function OfficeForRentPage() {
  return <OfficeForRentPageContent locale="th" />;
}
