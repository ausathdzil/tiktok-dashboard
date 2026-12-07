import { requirePagePermission } from "@/lib/page-auth";

export default async function ChannelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePagePermission("channel:manage", "/dashboard/campaigns");
  return <>{children}</>;
}
