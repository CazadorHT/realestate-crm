import type { Metadata } from "next";
import {
  buildShortTermRentMetadata,
  ShortTermRentPageContent,
} from "./short-term-rent-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)

export async function generateMetadata(): Promise<Metadata> {
  return buildShortTermRentMetadata("th");
}

export default async function ShortTermRentPage() {
  return <ShortTermRentPageContent locale="th" />;
}
