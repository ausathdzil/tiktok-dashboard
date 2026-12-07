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

const log = createLogger({ module: "api/master/staff/[id]" });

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
    "Format email tidak valid"
  )
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

const patchStaffSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama staf tidak boleh kosong")
    .refine((v) => v.length <= 120, "Nama staf maksimal 120 karakter")
    .optional(),
  nickname: optionalTrimmedString(60),
  email: optionalEmailSchema,
  phone: optionalTrimmedString(50),
  type: z.enum(["INTERNAL", "EXTERNAL"]).optional(),
  isActive: z.boolean().optional(),
});

export const PATCH = withAuth<{ id: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      uuidSchema.parse(id);

      const current = await prisma.staff.findUnique({
        where: { id },
        select: { id: true, normalizedName: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Staf tidak ditemukan" }, { status: 404 });
      }

      const body = await req.json();
      const parsed = patchStaffSchema.parse(body);

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.staff.findUnique({
            where: { normalizedName },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== id) {
            throw new MasterDataError(409, `Staf "${conflict.name}" sudah terdaftar`);
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.nickname !== undefined) data.nickname = parsed.nickname;
      if (parsed.email !== undefined) data.email = parsed.email;
      if (parsed.phone !== undefined) data.phone = parsed.phone;
      if (parsed.type !== undefined) data.type = parsed.type;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.staff.update({
        where: { id },
        data,
        include: {
          user: { select: { id: true, email: true, role: true } },
          _count: {
            select: { briefAssignments: true, contributionMembers: true },
          },
        },
      });

      log.info({ id, name: updated.name }, "Updated master staff");

      return NextResponse.json({
        item: {
          id: updated.id,
          name: updated.name,
          normalizedName: updated.normalizedName,
          nickname: updated.nickname,
          email: updated.email,
          phone: updated.phone,
          type: updated.type,
          isActive: updated.isActive,
          userId: updated.userId,
          user: updated.user,
          referenceCount:
            updated._count.briefAssignments + updated._count.contributionMembers,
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
    errorMessage: "Failed to update staff",
    notFoundMessage: "Staf tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const staff = await prisma.staff.findUnique({
      where: { id },
      include: {
        _count: {
          select: { briefAssignments: true, contributionMembers: true },
        },
      },
    });

    if (!staff) {
      return NextResponse.json({ error: "Staf tidak ditemukan" }, { status: 404 });
    }

    const referenceCount =
      staff._count.briefAssignments +
      staff._count.contributionMembers +
      (staff.userId ? 1 : 0);

    async function softDeleteStaff(refCount: number) {
      const deactivated = await prisma.staff.update({
        where: { id },
        data: { isActive: false },
      });

      log.info(
        { id, referenceCount: refCount, hasUser: !!staff!.userId },
        "Soft-deleted referenced staff"
      );

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount: refCount,
        message: staff!.userId
          ? `Staf "${staff!.name}" terhubung dengan akun user / ${refCount} referensi, sehingga dinonaktifkan (soft delete).`
          : `Staf "${staff!.name}" sedang dipakai oleh ${refCount} data, sehingga dinonaktifkan (soft delete).`,
        item: {
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        },
      });
    }

    if (referenceCount > 0) {
      return softDeleteStaff(referenceCount);
    }

    try {
      await prisma.staff.delete({ where: { id } });
    } catch (err) {
      if (isForeignKeyConstraintError(err)) {
        return softDeleteStaff(1);
      }
      throw err;
    }

    log.info({ id, name: staff.name }, "Hard-deleted unreferenced staff");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Staf "${staff.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete staff",
    notFoundMessage: "Staf tidak ditemukan",
    useFirstZodMessage: true,
  }
);
