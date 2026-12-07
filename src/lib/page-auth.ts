import { redirect } from "next/navigation";
import type { Session } from "next-auth";

import { auth } from "@/auth";
import { can, type Permission } from "@/lib/permissions";

/**
 * Server-side page/layout guard untuk Next.js App Router.
 * - Belum login -> redirect ke `/login`
 * - Tidak punya permission -> redirect ke `redirectTo` (default `/dashboard`)
 *
 * Mencegah halaman/komponen klien sempat dirender untuk role yang tidak berhak.
 */
export async function requirePagePermission(
  permission: Permission,
  redirectTo = "/dashboard"
): Promise<Session> {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }
  if (!can(session.user.role, permission)) {
    redirect(redirectTo);
  }
  return session;
}
