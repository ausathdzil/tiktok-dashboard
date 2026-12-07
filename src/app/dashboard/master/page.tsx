import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { MasterDataClient } from "@/components/master/master-data-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MasterDataPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  return <MasterDataClient role={session.user.role} />;
}
