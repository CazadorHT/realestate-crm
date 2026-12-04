import type { Metadata } from "next";
import { buildNearStationMetadata, NearStationHubContent } from "./near-station-content";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  return buildNearStationMetadata("th");
}

export default async function NearStationHubPage() {
  return <NearStationHubContent locale="th" />;
}
