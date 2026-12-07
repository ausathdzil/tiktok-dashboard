import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { cleanDisplayName, normalizeMasterName } from "@/lib/master-data-normalize";
import {
  handleMasterDataError,
  MasterDataError,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/brands/[id]" });

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional();

const optionalUrlSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || /^https?:\/\/.+/i.test(v),
    "URL logo harus diawali http:// atau https://"
  )
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

const patchBrandSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama brand tidak boleh kosong")
    .refine((v) => v.length <= 120, "Nama brand maksimal 120 karakter")
    .optional(),
  logoUrl: optionalUrlSchema,
  industry: optionalTrimmedString(100),
  notes: optionalTrimmedString(2000),
  isActive: z.boolean().optional(),
});

export const GET = withAuth<{ id: string }>(
  "master:read",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const brand = await prisma.brand.findUnique({
      where: { id },
      include: {
        contacts: {
          orderBy: [{ isPrimary: "desc" }, { isActive: "desc" }, { name: "asc" }],
          include: {
            _count: { select: { briefs: true } },
          },
        },
        _count: {
          select: {
            briefs: true,
            campaigns: true,
            contributionPlans: true,
            contacts: true,
          },
        },
      },
    });

    if (!brand) {
      return NextResponse.json({ error: "Brand tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({
      item: {
        id: brand.id,
        name: brand.name,
        normalizedName: brand.normalizedName,
        logoUrl: brand.logoUrl,
        industry: brand.industry,
        notes: brand.notes,
        isActive: brand.isActive,
        referenceCount:
          brand._count.briefs + brand._count.campaigns + brand._count.contributionPlans,
        contactCount: brand._count.contacts,
        counts: brand._count,
        contacts: brand.contacts.map((c) => ({
          id: c.id,
          brandId: c.brandId,
          name: c.name,
          position: c.position,
          phone: c.phone,
          email: c.email,
          isPrimary: c.isPrimary,
          isActive: c.isActive,
          referenceCount: c._count.briefs,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
        })),
        createdAt: brand.createdAt.toISOString(),
        updatedAt: brand.updatedAt.toISOString(),
      },
    });
  },
  { log, errorMessage: "Failed to get brand", useFirstZodMessage: true }
);

export const PATCH = withAuth<{ id: string }>(
  "master:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      uuidSchema.parse(id);

      const body = await req.json();
      const parsed = patchBrandSchema.parse(body);

      const current = await prisma.brand.findUnique({
        where: { id },
        select: { id: true, normalizedName: true },
      });
      if (!current) {
        return NextResponse.json({ error: "Brand tidak ditemukan" }, { status: 404 });
      }

      const data: Record<string, unknown> = {};
      if (parsed.name !== undefined) {
        const normalizedName = normalizeMasterName(parsed.name);
        if (normalizedName !== current.normalizedName) {
          const conflict = await prisma.brand.findUnique({
            where: { normalizedName },
            select: { id: true, name: true },
          });
          if (conflict && conflict.id !== id) {
            throw new MasterDataError(409, `Brand "${conflict.name}" sudah terdaftar`);
          }
        }
        data.name = parsed.name;
        data.normalizedName = normalizedName;
      }
      if (parsed.logoUrl !== undefined) data.logoUrl = parsed.logoUrl;
      if (parsed.industry !== undefined) data.industry = parsed.industry;
      if (parsed.notes !== undefined) data.notes = parsed.notes;
      if (parsed.isActive !== undefined) data.isActive = parsed.isActive;

      const updated = await prisma.brand.update({
        where: { id },
        data,
        include: {
          _count: {
            select: {
              briefs: true,
              campaigns: true,
              contributionPlans: true,
              contacts: true,
            },
          },
        },
      });

      log.info({ id, name: updated.name }, "Updated master brand");

      return NextResponse.json({
        item: {
          id: updated.id,
          name: updated.name,
          normalizedName: updated.normalizedName,
          logoUrl: updated.logoUrl,
          industry: updated.industry,
          notes: updated.notes,
          isActive: updated.isActive,
          referenceCount:
            updated._count.briefs +
            updated._count.campaigns +
            updated._count.contributionPlans,
          contactCount: updated._count.contacts,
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
    errorMessage: "Failed to update brand",
    notFoundMessage: "Brand tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "master:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    uuidSchema.parse(id);

    const brand = await prisma.brand.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            briefs: true,
            campaigns: true,
            contributionPlans: true,
          },
        },
        contacts: {
          select: {
            _count: { select: { briefs: true } },
          },
        },
      },
    });

    if (!brand) {
      return NextResponse.json({ error: "Brand tidak ditemukan" }, { status: 404 });
    }

    const contactBriefRefs = brand.contacts.reduce((sum, c) => sum + c._count.briefs, 0);
    const referenceCount =
      brand._count.briefs +
      brand._count.campaigns +
      brand._count.contributionPlans +
      contactBriefRefs;

    if (referenceCount > 0) {
      const deactivated = await prisma.brand.update({
        where: { id },
        data: { isActive: false },
      });

      log.info({ id, referenceCount }, "Soft-deleted referenced brand");

      return NextResponse.json({
        success: true,
        softDeleted: true,
        referenceCount,
        message: `Brand "${brand.name}" sedang dipakai oleh ${referenceCount} data, sehingga dinonaktifkan (soft delete).`,
        item: {
          ...deactivated,
          createdAt: deactivated.createdAt.toISOString(),
          updatedAt: deactivated.updatedAt.toISOString(),
        },
      });
    }

    await prisma.brand.delete({ where: { id } });
    log.info({ id, name: brand.name }, "Hard-deleted unreferenced brand");

    return NextResponse.json({
      success: true,
      softDeleted: false,
      referenceCount: 0,
      message: `Brand "${brand.name}" berhasil dihapus permanen.`,
    });
  },
  {
    log,
    errorMessage: "Failed to delete brand",
    notFoundMessage: "Brand tidak ditemukan",
    useFirstZodMessage: true,
  }
);
