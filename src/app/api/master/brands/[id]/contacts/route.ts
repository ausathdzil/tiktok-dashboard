import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { cleanDisplayName, normalizeMasterName } from "@/lib/master-data-normalize";
import {
  handleMasterDataError,
  MasterDataError,
  parseActiveFilter,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/brands/[id]/contacts" });

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional();

const optionalEmailSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
    "Format email kontak tidak valid"
  )
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

const createContactSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama kontak wajib diisi")
    .refine((v) => v.length <= 120, "Nama kontak maksimal 120 karakter"),
  position: optionalTrimmedString(100),
  phone: optionalTrimmedString(50),
  email: optionalEmailSchema,
  isPrimary: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const GET = withAuth<{ id: string }>(
  "master:read",
  async (req: NextRequest, { params }) => {
    const { id: brandId } = await params;
    uuidSchema.parse(brandId);

    const brand = await prisma.brand.findUnique({
      where: { id: brandId },
      select: { id: true },
    });
    if (!brand) {
      return NextResponse.json({ error: "Brand tidak ditemukan" }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    const active = parseActiveFilter(searchParams.get("active"));

    const contacts = await prisma.brandContact.findMany({
      where: {
        brandId,
        ...(active !== undefined ? { isActive: active } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { position: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        _count: { select: { briefs: true } },
      },
      orderBy: [{ isPrimary: "desc" }, { isActive: "desc" }, { name: "asc" }],
    });

    const items = contacts.map((c) => ({
      id: c.id,
      brandId: c.brandId,
      name: c.name,
      normalizedName: c.normalizedName,
      position: c.position,
      phone: c.phone,
      email: c.email,
      isPrimary: c.isPrimary,
      isActive: c.isActive,
      referenceCount: c._count.briefs,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list brand contacts", useFirstZodMessage: true }
);

export const POST = withAuth<{ id: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id: brandId } = await params;
      uuidSchema.parse(brandId);

      const brand = await prisma.brand.findUnique({
        where: { id: brandId },
        select: { id: true, name: true },
      });
      if (!brand) {
        return NextResponse.json({ error: "Brand tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = createContactSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.brandContact.findUnique({
        where: { brandId_normalizedName: { brandId, normalizedName } },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(
          409,
          `Kontak "${existing.name}" sudah terdaftar untuk brand ini`
        );
      }

      const contact = await prisma.$transaction(async (tx) => {
        if (parsed.isPrimary) {
          await tx.brandContact.updateMany({
            where: { brandId, isPrimary: true },
            data: { isPrimary: false },
          });
        }
        return tx.brandContact.create({
          data: {
            brandId,
            name: parsed.name,
            normalizedName,
            position: parsed.position ?? null,
            phone: parsed.phone ?? null,
            email: parsed.email ?? null,
            isPrimary: parsed.isPrimary ?? false,
            isActive: parsed.isActive ?? true,
          },
        });
      });

      log.info({ id: contact.id, brandId, name: contact.name }, "Created brand contact");

      return NextResponse.json(
        {
          item: {
            ...contact,
            referenceCount: 0,
            createdAt: contact.createdAt.toISOString(),
            updatedAt: contact.updatedAt.toISOString(),
          },
        },
        { status: 201 }
      );
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  { log, errorMessage: "Failed to create brand contact", useFirstZodMessage: true }
);
