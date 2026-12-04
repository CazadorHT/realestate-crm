import { redirect } from "next/navigation";

export const revalidate = 31536000;

export default function SearchPage() {
  redirect("/properties");
}
