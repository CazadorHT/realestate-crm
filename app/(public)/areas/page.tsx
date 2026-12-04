import type { Metadata } from "next";
import { buildAreasMetadata, AreasLandingContent } from "./areas-content";

export const revalidate = 31536000; // 1 year 100% Static ISR

export async function generateMetadata(): Promise<Metadata> {
  return buildAreasMetadata("th");
}

export default async function AreasLandingPage() {
  return <AreasLandingContent locale="th" />;
}
