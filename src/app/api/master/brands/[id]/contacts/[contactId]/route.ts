import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { cleanDisplayName, normalizeMasterName } from "@/lib/master-data-normalize";
import {
  handleMasterDataError,
  isForeignKeyConstraintError,
  MasterDataError,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/brands/[id]/contacts/[contactId]" });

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

const patchContactSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama kontak tidak boleh kosong")
    .refine((v) => v.length <= 120, "Nama kontak maksimal 120 karakter")
    .optional(),
  position: optionalTrimmedString(100),
  phone: optionalTrimmedString(50),
  email: optionalEmailSchema,
  isPrimary: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const PATCH = withAuth<{ id: string; contactId: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id: brandId, contactId } = await params;
      uuidSchema.parse(brandId);
      uuidSchema.parse(contactId);

      const current = await prisma.brandContact.findUnique({
        where: { id: contactId },
        select: { id: true, brandId: true, normalizedName: true },
      });
      if (!current || current.brandId !== brandId) {
        return NextResponse.json({ error: "Kontak brand tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = patchContactSchema.parse(body);

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.brandContact.findUnique({
            where: { brandId_normalizedName: { brandId, normalizedName } },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== contactId) {
            throw new MasterDataError(
              409,
              `Kontak "${conflict.name}" sudah terdaftar untuk brand ini`
            );
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.position !== undefined) data.position = parsed.position;
      if (parsed.phone !== undefined) data.phone = parsed.phone;
      if (parsed.email !== undefined) data.email = parsed.email;
      if (parsed.isPrimary !== undefined) data.isPrimary = parsed.isPrimary;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.$transaction(async (tx) => {
        if (parsed.isPrimary === true) {
          await tx.brandContact.updateMany({
            where: { brandId, isPrimary: true, NOT: { id: contactId } },
            data: { isPrimary: false },
          });
        }
        return tx.brandContact.update({
          where: { id: contactId },
          data,
          include: { _count: { select: { briefs: true } } },
        });
      });

      log.info({ contactId, brandId }, "Updated brand contact");

      return NextResponse.json({
        item: {
          id: updated.id,
          brandId: updated.brandId,
          name: updated.name,
          normalizedName: updated.normalizedName,
          position: updated.position,
          phone: updated.phone,
          email: updated.email,
          isPrimary: updated.isPrimary,
          isActive: updated.isActive,
          referenceCount: updated._count.briefs,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  {
    log,
    errorMessage: "Failed to update brand contact",
    notFoundMessage: "Kontak brand tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string; contactId: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id: brandId, contactId } = await params;
    uuidSchema.parse(brandId);
    uuidSchema.parse(contactId);

    const contact = await prisma.brandContact.findUnique({
      where: { id: contactId },
      include: { _count: { select: { briefs: true } } },
    });

    if (!contact || contact.brandId !== brandId) {
      return NextResponse.json({ error: "Kontak brand tidak ditemukan" }, { status: 404 });
    }

    const referenceCount = contact._count.briefs;

    async function softDeleteContact(refCount: number) {
      const deactivated = await prisma.brandContact.update({
        where: { id: contactId },
        data: { isActive: false, isPrimary: false },
      });

      log.info({ contactId, brandId, referenceCount: refCount }, "Soft-deleted referenced brand contact");

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount: refCount,
        message: `Kontak "${contact!.name}" sedang dipakai oleh ${refCount} brief, sehingga dinonaktifkan (soft delete).`,
        item: {
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        },
      });
    }

    if (referenceCount > 0) {
      return softDeleteContact(referenceCount);
    }

    try {
      await prisma.brandContact.delete({ where: { id: contactId } });
    } catch (err) {
      if (isForeignKeyConstraintError(err)) {
        return softDeleteContact(1);
      }
      throw err;
    }

    log.info({ contactId, brandId }, "Hard-deleted unreferenced brand contact");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Kontak "${contact.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete brand contact",
    notFoundMessage: "Kontak brand tidak ditemukan",
    useFirstZodMessage: true,
  }
);
