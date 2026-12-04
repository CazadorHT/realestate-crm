import type { Metadata } from "next";
import { buildDepositMetadata, DepositPageContent } from "./deposit-content";

export const revalidate = 31536000;

export async function generateMetadata(): Promise<Metadata> {
  return buildDepositMetadata("th");
}

export default async function DepositPage() {
  return <DepositPageContent locale="th" />;
}
