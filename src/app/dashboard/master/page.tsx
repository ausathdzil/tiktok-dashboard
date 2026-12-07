import { requirePagePermission } from "@/lib/page-auth";
import { MasterDataClient } from "@/components/master/master-data-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MasterDataPage() {
  const session = await requirePagePermission("master:read");

  return <MasterDataClient role={session.user.role} />;
}
