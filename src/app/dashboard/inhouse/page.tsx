import { requirePagePermission } from "@/lib/page-auth";
import { InhouseClient } from "./inhouse-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function InhousePage() {
  await requirePagePermission("inhouse:read");
  const now = new Date();
  return (
    <InhouseClient
      initialMonth={now.getMonth() + 1}
      initialYear={now.getFullYear()}
    />
  );
}
