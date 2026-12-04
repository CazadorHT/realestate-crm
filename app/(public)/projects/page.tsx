import type { Metadata } from "next";
import { buildProjectsMetadata, ProjectsHubContent } from "./projects-content";

export const revalidate = 31536000; // 1 year 100% Static ISR

export async function generateMetadata(): Promise<Metadata> {
  return buildProjectsMetadata("th");
}

export default async function ProjectsHubPage() {
  return <ProjectsHubContent locale="th" />;
}
