import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { serializeBigInts } from "@/lib/serialize";
import { cleanDisplayName, normalizeMasterName } from "@/lib/master-data-normalize";
import {
  handleMasterDataError,
  MasterDataError,
  parseActiveFilter,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/packages" });

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional();

const createPackageSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama paket wajib diisi")
    .refine((v) => v.length <= 120, "Nama paket maksimal 120 karakter"),
  basePrice: z.coerce.number().int().min(0, "Harga dasar tidak boleh negatif").nullable().optional(),
  defaultDeliverables: optionalTrimmedString(2000),
  defaultViewsGuarantee: z.coerce
    .number()
    .int()
    .min(0, "Views guarantee tidak boleh negatif")
    .nullable()
    .optional(),
  description: optionalTrimmedString(2000),
  isActive: z.boolean().optional(),
});

export const GET = withAuth(
  "master:read",
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    const active = parseActiveFilter(searchParams.get("active"));

    const packages = await prisma.package.findMany({
      where: {
        ...(active !== undefined ? { isActive: active } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        _count: {
          select: { briefs: true, campaigns: true },
        },
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });

    const items = packages.map((p) =>
      serializeBigInts({
        id: p.id,
        name: p.name,
        normalizedName: p.normalizedName,
        basePrice: p.basePrice,
        defaultDeliverables: p.defaultDeliverables,
        defaultViewsGuarantee: p.defaultViewsGuarantee,
        description: p.description,
        isActive: p.isActive,
        referenceCount: p._count.briefs + p._count.campaigns,
        counts: p._count,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })
    );

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list packages" }
);

export const POST = withAuth(
  "master:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = createPackageSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.package.findUnique({
        where: { normalizedName },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(409, `Paket "${existing.name}" sudah terdaftar`);
      }

      const pkg = await prisma.package.create({
        data: {
          name: parsed.name,
          normalizedName,
          basePrice:
            parsed.basePrice !== undefined && parsed.basePrice !== null
              ? BigInt(parsed.basePrice)
              : null,
          defaultDeliverables: parsed.defaultDeliverables ?? null,
          defaultViewsGuarantee: parsed.defaultViewsGuarantee ?? null,
          description: parsed.description ?? null,
          isActive: parsed.isActive ?? true,
        },
      });

      log.info({ id: pkg.id, name: pkg.name }, "Created master package");

      return NextResponse.json(
        {
          item: serializeBigInts({
            ...pkg,
            referenceCount: 0,
            createdAt: pkg.createdAt.toISOString(),
            updatedAt: pkg.updatedAt.toISOString(),
          }),
        },
        { status: 201 }
      );
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  { log, errorMessage: "Failed to create package", useFirstZodMessage: true }
);
