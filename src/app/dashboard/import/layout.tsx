import { requirePagePermission } from "@/lib/page-auth";

export default async function ImportLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePagePermission("import:execute", "/dashboard/campaigns");
  return <>{children}</>;
}
