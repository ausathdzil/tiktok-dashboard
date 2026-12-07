import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { serializeBigInts } from "@/lib/serialize";
import { cleanDisplayName, normalizeMasterName } from "@/lib/master-data-normalize";
import {
  handleMasterDataError,
  isForeignKeyConstraintError,
  MasterDataError,
  optionalNonNegativeIntSchema,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/packages/[id]" });

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional();

const patchPackageSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama paket tidak boleh kosong")
    .refine((v) => v.length <= 120, "Nama paket maksimal 120 karakter")
    .optional(),
  basePrice: optionalNonNegativeIntSchema("Harga dasar tidak boleh negatif"),
  defaultDeliverables: optionalTrimmedString(2000),
  defaultViewsGuarantee: optionalNonNegativeIntSchema("Views guarantee tidak boleh negatif"),
  description: optionalTrimmedString(2000),
  isActive: z.boolean().optional(),
});

export const PATCH = withAuth<{ id: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      uuidSchema.parse(id);

      const current = await prisma.package.findUnique({
        where: { id },
        select: { id: true, normalizedName: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Paket tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = patchPackageSchema.parse(body);

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.package.findUnique({
            where: { normalizedName },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== id) {
            throw new MasterDataError(409, `Paket "${conflict.name}" sudah terdaftar`);
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.basePrice !== undefined) {
        data.basePrice = parsed.basePrice === null ? null : BigInt(parsed.basePrice);
      }
      if (parsed.defaultDeliverables !== undefined) {
        data.defaultDeliverables = parsed.defaultDeliverables;
      }
      if (parsed.defaultViewsGuarantee !== undefined) {
        data.defaultViewsGuarantee = parsed.defaultViewsGuarantee;
      }
      if (parsed.description !== undefined) data.description = parsed.description;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.package.update({
        where: { id },
        data,
        include: {
          _count: { select: { briefs: true, campaigns: true } },
        },
      });

      log.info({ id, name: updated.name }, "Updated master package");

      return NextResponse.json({
        item: serializeBigInts({
          id: updated.id,
          name: updated.name,
          normalizedName: updated.normalizedName,
          basePrice: updated.basePrice,
          defaultDeliverables: updated.defaultDeliverables,
          defaultViewsGuarantee: updated.defaultViewsGuarantee,
          description: updated.description,
          isActive: updated.isActive,
          referenceCount: updated._count.briefs + updated._count.campaigns,
          counts: updated._count,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        }),
      });
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  {
    log,
    errorMessage: "Failed to update package",
    notFoundMessage: "Paket tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const pkg = await prisma.package.findUnique({
      where: { id },
      include: {
        _count: { select: { briefs: true, campaigns: true } },
      },
    });

    if (!pkg) {
      return NextResponse.json({ error: "Paket tidak ditemukan" }, { status: 404 });
    }

    const referenceCount = pkg._count.briefs + pkg._count.campaigns;

    async function softDeletePackage(refCount: number) {
      const deactivated = await prisma.package.update({
        where: { id },
        data: { isActive: false },
      });

      log.info({ id, referenceCount: refCount }, "Soft-deleted referenced package");

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount: refCount,
        message: `Paket "${pkg!.name}" sedang dipakai oleh ${refCount} data, sehingga dinonaktifkan (soft delete).`,
        item: serializeBigInts({
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        }),
      });
    }

    if (referenceCount > 0) {
      return softDeletePackage(referenceCount);
    }

    try {
      await prisma.package.delete({ where: { id } });
    } catch (err) {
      if (isForeignKeyConstraintError(err)) {
        return softDeletePackage(1);
      }
      throw err;
    }

    log.info({ id, name: pkg.name }, "Hard-deleted unreferenced package");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Paket "${pkg.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete package",
    notFoundMessage: "Paket tidak ditemukan",
    useFirstZodMessage: true,
  }
);
