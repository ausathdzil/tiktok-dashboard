import { NextResponse } from "next/server";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";

type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Error validasi/bisnis untuk operasi Master Data & relasi FK.
 */
export class MasterDataError extends Error {
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "MasterDataError";
    this.status = status;
    this.details = details;
  }
}

export function handleMasterDataError(err: unknown): NextResponse | null {
  if (err instanceof MasterDataError) {
    return NextResponse.json(
      { error: err.message, ...(err.details ?? {}) },
      { status: err.status }
    );
  }
  if (isUniqueConstraintError(err)) {
    return NextResponse.json(
      { error: "Data dengan nama yang sama sudah ada" },
      { status: 409 }
    );
  }
  return null;
}

export function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

export function isForeignKeyConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003"
  );
}

/**
 * Validasi URL opsional menggunakan `new URL(...)` khusus skema http/https.
 * String kosong diubah menjadi `null`.
 */
export const optionalHttpUrlSchema = z
  .string()
  .trim()
  .refine((v) => {
    if (v === "") return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL logo harus berupa alamat http:// atau https:// yang valid")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

/**
 * Validasi integer >= 0 opsional yang mengubah string kosong `""` menjadi `null`
 * (mencegah z.coerce.number() mengubah "" menjadi 0).
 */
export function optionalNonNegativeIntSchema(negativeMessage: string) {
  return z
    .preprocess(
      (v) => (v === "" ? null : v),
      z.coerce.number().int().min(0, negativeMessage).nullable()
    )
    .optional();
}

/**
 * Parse query param `?active=true|false` menjadi boolean | undefined.
 */
export function parseActiveFilter(raw: string | null): boolean | undefined {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}

/**
 * Schema UUID standar untuk validasi parameter / FK master data.
 */
export const uuidSchema = z.string().uuid("ID tidak valid");

/**
 * Format label kontak brand untuk dual-write kolom legacy & tampilan PDF.
 */
export function formatBrandContactDisplay(contact: {
  name: string;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
}): string {
  const parts = [contact.name];
  if (contact.position) parts.push(`(${contact.position})`);
  const channels = [contact.phone, contact.email].filter(Boolean);
  if (channels.length > 0) parts.push(`- ${channels.join(" / ")}`);
  return parts.join(" ");
}

/**
 * Validasi bahwa Brand ada dan aktif; lempar 400 jika tidak ada atau nonaktif.
 */
export async function resolveActiveBrand(db: DbClient, brandId: string) {
  const brand = await db.brand.findUnique({
    where: { id: brandId },
    select: { id: true, name: true, logoUrl: true, isActive: true },
  });
  if (!brand) {
    throw new MasterDataError(400, "Brand tidak ditemukan");
  }
  if (!brand.isActive) {
    throw new MasterDataError(400, `Brand "${brand.name}" sudah nonaktif`);
  }
  return brand;
}

/**
 * Validasi bahwa BrandContact ada, aktif, dan milik brand yang dimaksud.
 */
export async function resolveActiveBrandContact(
  db: DbClient,
  brandContactId: string,
  expectedBrandId: string
) {
  const contact = await db.brandContact.findUnique({
    where: { id: brandContactId },
    select: {
      id: true,
      brandId: true,
      name: true,
      position: true,
      phone: true,
      email: true,
      isActive: true,
    },
  });
  if (!contact) {
    throw new MasterDataError(400, "Kontak brand tidak ditemukan");
  }
  if (contact.brandId !== expectedBrandId) {
    throw new MasterDataError(400, "Kontak brand tidak sesuai dengan brand yang dipilih");
  }
  if (!contact.isActive) {
    throw new MasterDataError(400, `Kontak "${contact.name}" sudah nonaktif`);
  }
  return contact;
}

/**
 * Validasi bahwa Package ada dan aktif; lempar 400 jika tidak ada atau nonaktif.
 */
export async function resolveActivePackage(db: DbClient, packageId: string) {
  const pkg = await db.package.findUnique({
    where: { id: packageId },
    select: { id: true, name: true, isActive: true },
  });
  if (!pkg) {
    throw new MasterDataError(400, "Paket tidak ditemukan");
  }
  if (!pkg.isActive) {
    throw new MasterDataError(400, `Paket "${pkg.name}" sudah nonaktif`);
  }
  return pkg;
}

/**
 * Validasi bahwa LeadSource ada dan aktif; lempar 400 jika tidak ada atau nonaktif.
 */
export async function resolveActiveLeadSource(db: DbClient, leadSourceId: string) {
  const source = await db.leadSource.findUnique({
    where: { id: leadSourceId },
    select: { id: true, name: true, isActive: true },
  });
  if (!source) {
    throw new MasterDataError(400, "Sumber lead tidak ditemukan");
  }
  if (!source.isActive) {
    throw new MasterDataError(400, `Sumber lead "${source.name}" sudah nonaktif`);
  }
  return source;
}

/**
 * Validasi daftar Staff IDs unik: semuanya harus ada dan aktif.
 */
export async function resolveActiveStaffList(db: DbClient, staffIds: string[]) {
  const uniqueIds = Array.from(new Set(staffIds));
  if (uniqueIds.length === 0) return [];

  const staffRows = await db.staff.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, name: true, userId: true, isActive: true },
  });

  if (staffRows.length !== uniqueIds.length) {
    throw new MasterDataError(400, "Satu atau lebih staf tidak ditemukan");
  }

  const inactive = staffRows.find((s) => !s.isActive);
  if (inactive) {
    throw new MasterDataError(400, `Staf "${inactive.name}" sudah nonaktif`);
  }

  // Pertahankan urutan sesuai input user
  const byId = new Map(staffRows.map((s) => [s.id, s]));
  return uniqueIds.map((id) => byId.get(id)!);
}

/**
 * Validasi daftar TeamRole IDs unik: semuanya harus ada dan aktif.
 */
export async function resolveActiveTeamRoleList(db: DbClient, teamRoleIds: string[]) {
  const uniqueIds = Array.from(new Set(teamRoleIds));
  if (uniqueIds.length === 0) return [];

  const roleRows = await db.teamRole.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, name: true, isActive: true },
  });

  if (roleRows.length !== uniqueIds.length) {
    throw new MasterDataError(400, "Satu atau lebih peran tim tidak ditemukan");
  }

  const inactive = roleRows.find((r) => !r.isActive);
  if (inactive) {
    throw new MasterDataError(400, `Peran tim "${inactive.name}" sudah nonaktif`);
  }

  const byId = new Map(roleRows.map((r) => [r.id, r]));
  return uniqueIds.map((id) => byId.get(id)!);
}
