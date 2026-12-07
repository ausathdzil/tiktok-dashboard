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

const log = createLogger({ module: "api/master/lead-sources/[id]" });

const patchLeadSourceSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama sumber lead tidak boleh kosong")
    .refine((v) => v.length <= 100, "Nama sumber lead maksimal 100 karakter")
    .optional(),
  description: z
    .string()
    .max(500)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
});

export const PATCH = withAuth<{ id: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      uuidSchema.parse(id);

      const current = await prisma.leadSource.findUnique({
        where: { id },
        select: { id: true, normalizedName: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Sumber lead tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = patchLeadSourceSchema.parse(body);

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.leadSource.findUnique({
            where: { normalizedName },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== id) {
            throw new MasterDataError(409, `Sumber lead "${conflict.name}" sudah terdaftar`);
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.description !== undefined) data.description = parsed.description;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.leadSource.update({
        where: { id },
        data,
        include: { _count: { select: { briefs: true } } },
      });

      log.info({ id, name: updated.name }, "Updated master lead source");

      return NextResponse.json({
        item: {
          id: updated.id,
          name: updated.name,
          normalizedName: updated.normalizedName,
          description: updated.description,
          isActive: updated.isActive,
          referenceCount: updated._count.briefs,
          counts: updated._count,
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
    errorMessage: "Failed to update lead source",
    notFoundMessage: "Sumber lead tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const source = await prisma.leadSource.findUnique({
      where: { id },
      include: { _count: { select: { briefs: true } } },
    });

    if (!source) {
      return NextResponse.json({ error: "Sumber lead tidak ditemukan" }, { status: 404 });
    }

    const referenceCount = source._count.briefs;

    async function softDeleteLeadSource(refCount: number) {
      const deactivated = await prisma.leadSource.update({
        where: { id },
        data: { isActive: false },
      });

      log.info({ id, referenceCount: refCount }, "Soft-deleted referenced lead source");

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount: refCount,
        message: `Sumber lead "${source!.name}" sedang dipakai oleh ${refCount} brief, sehingga dinonaktifkan (soft delete).`,
        item: {
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        },
      });
    }

    if (referenceCount > 0) {
      return softDeleteLeadSource(referenceCount);
    }

    try {
      await prisma.leadSource.delete({ where: { id } });
    } catch (err) {
      if (isForeignKeyConstraintError(err)) {
        return softDeleteLeadSource(1);
      }
      throw err;
    }

    log.info({ id, name: source.name }, "Hard-deleted unreferenced lead source");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Sumber lead "${source.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete lead source",
    notFoundMessage: "Sumber lead tidak ditemukan",
    useFirstZodMessage: true,
  }
);
