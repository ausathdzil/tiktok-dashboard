import { requirePagePermission } from "@/lib/page-auth";
import { ContributionsClient } from "./contributions-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ContributionsPage() {
  await requirePagePermission("contribution:read");
  return <ContributionsClient />;
}
