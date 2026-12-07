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
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/master/brands" });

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

const createBrandSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama brand wajib diisi")
    .refine((v) => v.length <= 120, "Nama brand maksimal 120 karakter"),
  logoUrl: optionalUrlSchema,
  industry: optionalTrimmedString(100),
  notes: optionalTrimmedString(2000),
  isActive: z.boolean().optional(),
});

export const GET = withAuth(
  "master:read",
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    const active = parseActiveFilter(searchParams.get("active"));

    const brands = await prisma.brand.findMany({
      where: {
        ...(active !== undefined ? { isActive: active } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { industry: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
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
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });

    const items = brands.map((b) => ({
      id: b.id,
      name: b.name,
      normalizedName: b.normalizedName,
      logoUrl: b.logoUrl,
      industry: b.industry,
      notes: b.notes,
      isActive: b.isActive,
      referenceCount: b._count.briefs + b._count.campaigns + b._count.contributionPlans,
      contactCount: b._count.contacts,
      counts: b._count,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }));

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list brands" }
);

export const POST = withAuth(
  "master:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = createBrandSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.brand.findUnique({
        where: { normalizedName },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(409, `Brand "${existing.name}" sudah terdaftar`);
      }

      const brand = await prisma.brand.create({
        data: {
          name: parsed.name,
          normalizedName,
          logoUrl: parsed.logoUrl ?? null,
          industry: parsed.industry ?? null,
          notes: parsed.notes ?? null,
          isActive: parsed.isActive ?? true,
        },
      });

      log.info({ id: brand.id, name: brand.name }, "Created master brand");

      return NextResponse.json(
        {
          item: {
            ...brand,
            referenceCount: 0,
            contactCount: 0,
            createdAt: brand.createdAt.toISOString(),
            updatedAt: brand.updatedAt.toISOString(),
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
  { log, errorMessage: "Failed to create brand", useFirstZodMessage: true }
);
