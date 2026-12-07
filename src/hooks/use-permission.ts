"use client";

import { useSession } from "next-auth/react";

import { can, type Permission } from "@/lib/permissions";

/**
 * Hook allow-list berbasis `PERMISSIONS` / `can()`.
 * Mengembalikan `false` saat session masih loading, belum login, atau role tidak dikenal.
 */
export function usePermission(permission: Permission): boolean {
  const { data: session, status } = useSession();
  if (status !== "authenticated") return false;
  return can(session?.user?.role, permission);
}
