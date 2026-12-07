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

const log = createLogger({ module: "api/master/team-roles/[id]" });

const patchTeamRoleSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama peran tim tidak boleh kosong")
    .refine((v) => v.length <= 100, "Nama peran tim maksimal 100 karakter")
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

      const current = await prisma.teamRole.findUnique({
        where: { id },
        select: { id: true, normalizedName: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Peran tim tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = patchTeamRoleSchema.parse(body);

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.teamRole.findUnique({
            where: { normalizedName },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== id) {
            throw new MasterDataError(409, `Peran tim "${conflict.name}" sudah terdaftar`);
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.description !== undefined) data.description = parsed.description;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.teamRole.update({
        where: { id },
        data,
        include: { _count: { select: { contributionMembers: true } } },
      });

      log.info({ id, name: updated.name }, "Updated master team role");

      return NextResponse.json({
        item: {
          id: updated.id,
          name: updated.name,
          normalizedName: updated.normalizedName,
          description: updated.description,
          isActive: updated.isActive,
          referenceCount: updated._count.contributionMembers,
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
    errorMessage: "Failed to update team role",
    notFoundMessage: "Peran tim tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const role = await prisma.teamRole.findUnique({
      where: { id },
      include: { _count: { select: { contributionMembers: true } } },
    });

    if (!role) {
      return NextResponse.json({ error: "Peran tim tidak ditemukan" }, { status: 404 });
    }

    const referenceCount = role._count.contributionMembers;

    async function softDeleteTeamRole(refCount: number) {
      const deactivated = await prisma.teamRole.update({
        where: { id },
        data: { isActive: false },
      });

      log.info({ id, referenceCount: refCount }, "Soft-deleted referenced team role");

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount: refCount,
        message: `Peran tim "${role!.name}" sedang dipakai oleh ${refCount} anggota plan, sehingga dinonaktifkan (soft delete).`,
        item: {
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        },
      });
    }

    if (referenceCount > 0) {
      return softDeleteTeamRole(referenceCount);
    }

    try {
      await prisma.teamRole.delete({ where: { id } });
    } catch (err) {
      if (isForeignKeyConstraintError(err)) {
        return softDeleteTeamRole(1);
      }
      throw err;
    }

    log.info({ id, name: role.name }, "Hard-deleted unreferenced team role");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Peran tim "${role.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete team role",
    notFoundMessage: "Peran tim tidak ditemukan",
    useFirstZodMessage: true,
  }
);
