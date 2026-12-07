import { requirePagePermission } from "@/lib/page-auth";

export default async function NewCampaignLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePagePermission("campaign:write", "/dashboard/campaigns");
  return <>{children}</>;
}
