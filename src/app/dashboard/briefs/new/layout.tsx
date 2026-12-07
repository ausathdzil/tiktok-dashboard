import { requirePagePermission } from "@/lib/page-auth";

export default async function NewBriefLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePagePermission("brief:write", "/dashboard/briefs");
  return <>{children}</>;
}
