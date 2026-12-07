import { z } from "zod";

/**
 * Normalisasi nama master data untuk pembandingan dan kunci unik.
 * Harus 100% identik dengan ekspresi SQL di migrasi:
 *   lower(btrim(regexp_replace(COALESCE(val, ''), '\s+', ' ', 'g')))
 */
export function normalizeMasterName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Merapikan nama tampilan (trim + rapikan spasi berlebih) tanpa mengubah kapitalisasi.
 */
export function cleanDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Memecah string PIC multi-nama yang dipisah koma (mis. Brief.assignedTo = "Salman, Juan, Aqza")
 * menjadi daftar nama bersih yang unik secara ternormalisasi.
 */
export function splitCommaNames(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(",")) {
    const cleaned = cleanDisplayName(part);
    if (!cleaned) continue;
    const norm = normalizeMasterName(cleaned);
    if (seen.has(norm)) continue;
    seen.add(norm);
    result.push(cleaned);
  }

  return result;
}

/**
 * Nilai enum Role otorisasi (bukan peran kerja / TeamRole) yang dulu
 * tersalin ke ContributionPlanMember.role.
 */
export const LEGACY_AUTH_ROLE_VALUES = new Set<string>([
  "ADMIN",
  "EDITOR",
  "VIEWER",
]);

export function isLegacyAuthRole(value: string | null | undefined): boolean {
  if (!value) return false;
  return LEGACY_AUTH_ROLE_VALUES.has(value.trim());
}

/**
 * Nilai bawaan master data yang sudah dipakai sebelumnya sebagai konstanta hardcoded.
 */
export const DEFAULT_PACKAGES = [
  "Mapres",
  "Kating Gaul",
  "Cumlaude",
  "Custom",
] as const;

export const DEFAULT_LEAD_SOURCES = [
  "TikTok DM",
  "Instagram DM",
  "Email",
  "WhatsApp",
  "Referral",
  "Other",
] as const;

export const DEFAULT_TEAM_ROLES = [
  "Creator",
  "Editor",
  "Talent",
  "Scriptwriter",
  "PM",
] as const;

/**
 * Skema file alias mapping hasil tinjauan manual dari audit-master-data.ts.
 * Key = normalized variant (lowercase, single space); Value = nama kanonik.
 */
export const masterDataAliasConfigSchema = z.object({
  brands: z.record(z.string(), z.string()).default({}),
  staff: z.record(z.string(), z.string()).default({}),
  packages: z.record(z.string(), z.string()).default({}),
  leadSources: z.record(z.string(), z.string()).default({}),
  teamRoles: z.record(z.string(), z.string()).default({}),
});

export type MasterDataAliasConfig = z.infer<typeof masterDataAliasConfigSchema>;
