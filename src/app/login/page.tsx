import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { LoginForm } from "@/components/login-form";
import { sanitizeCallbackUrl } from "@/lib/safe-callback-url";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const params = await searchParams;
  const safeCallbackUrl = sanitizeCallbackUrl(params?.callbackUrl);

  const session = await auth();
  if (session?.user) {
    redirect(safeCallbackUrl);
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-6">
      <LoginForm callbackUrl={safeCallbackUrl} />
    </div>
  );
}
