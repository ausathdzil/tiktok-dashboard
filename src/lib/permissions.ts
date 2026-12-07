import type { Role } from "@prisma/client";

const ALL_ROLES = ["ADMIN", "EDITOR", "VIEWER"] as const satisfies readonly Role[];
const STAFF_WRITE_ROLES = ["ADMIN", "EDITOR"] as const satisfies readonly Role[];
const ADMIN_ONLY = ["ADMIN"] as const satisfies readonly Role[];

/**
 * Satu sumber kebenaran matriks Role x Permission.
 * Pure & client-safe (hanya memakai type import) agar bisa dipakai di server,
 * Edge middleware, maupun Client Component (`usePermission` pada #14).
 *
 * Catatan (#15 — needs-decision):
 * `brief:delete`, `campaign:delete`, `contribution:delete`, dan `contribution:read`
 * mempertahankan perilaku route yang ada saat ini agar tidak menimbulkan regresi
 * sebelum keputusan produk di #15 difinalkan.
 */
export const PERMISSIONS = {
  // Analytics
  "analytics:read": ALL_ROLES,
  "analytics:refresh": STAFF_WRITE_ROLES,

  // Brief
  "brief:read": ALL_ROLES,
  "brief:readSensitive": STAFF_WRITE_ROLES,
  "brief:write": STAFF_WRITE_ROLES,
  "brief:delete": STAFF_WRITE_ROLES, // Pending keputusan #15 (usulan target: ADMIN_ONLY)

  // Campaign
  "campaign:read": ALL_ROLES,
  "campaign:write": STAFF_WRITE_ROLES,
  "campaign:delete": STAFF_WRITE_ROLES, // Pending keputusan #15 (usulan target: ADMIN_ONLY)

  // Inhouse
  "inhouse:read": ALL_ROLES,
  "inhouse:write": STAFF_WRITE_ROLES,
  "inhouse:delete": STAFF_WRITE_ROLES,

  // Contribution
  "contribution:read": ALL_ROLES, // Pending keputusan #15 (usulan target: tanpa nominal / ADMIN+EDITOR)
  "contribution:write": STAFF_WRITE_ROLES,
  "contribution:delete": STAFF_WRITE_ROLES, // Pending keputusan #15 (usulan target: ADMIN_ONLY)

  // Master Data (#6)
  "master:read": ALL_ROLES,
  "master:write": STAFF_WRITE_ROLES,
  "master:delete": ADMIN_ONLY,

  // Channel Config & Import CSV
  "channel:manage": ADMIN_ONLY,
  "import:execute": ADMIN_ONLY,

  // Users & Account
  "user:list": ALL_ROLES, // Read-only daftar anggota (id, name, role — TC-03b)
  "user:manage": ADMIN_ONLY, // Manajemen user (#17)
  "account:changePassword": ALL_ROLES,
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

/**
 * Styling badge per role — dipusatkan di sini agar komponen UI tidak
 * perlu menulis string literal role secara langsung.
 */
export const ROLE_BADGE_VARIANT: Record<Role, "default" | "secondary" | "outline"> = {
  ADMIN: "default",
  EDITOR: "secondary",
  VIEWER: "outline",
};

/**
 * Pure function untuk mengecek apakah `role` memiliki `permission`.
 * Aman dipakai di server maupun client.
 */
export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  const allowed: readonly Role[] = PERMISSIONS[permission];
  return allowed.includes(role);
}
