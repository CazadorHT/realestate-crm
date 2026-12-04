import type { Metadata } from "next";
import { buildMapMetadata, PublicMapExplorerContent } from "./map-content";

export const revalidate = 31536000; // 1 year 100% Static ISR

export async function generateMetadata(): Promise<Metadata> {
  return buildMapMetadata("th");
}

export default async function PublicMapExplorerPage() {
  return <PublicMapExplorerContent locale="th" />;
}
