import type { Metadata } from "next";
import {
  buildPrimeCbdMetadata,
  PrimeCbdPageContent,
} from "./prime-cbd-content";

export const revalidate = 31536000; // 1 year 100% Static ISR (purged on-demand via revalidatePropertyPublicCache)

export async function generateMetadata(): Promise<Metadata> {
  return buildPrimeCbdMetadata("th");
}

export default async function PrimeCbdPage() {
  return <PrimeCbdPageContent locale="th" />;
}
