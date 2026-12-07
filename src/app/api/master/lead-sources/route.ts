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

const log = createLogger({ module: "api/master/lead-sources" });

const createLeadSourceSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama sumber lead wajib diisi")
    .refine((v) => v.length <= 100, "Nama sumber lead maksimal 100 karakter"),
  description: z
    .string()
    .max(500)
    .transform((v) => v.trim() || null)
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
});

export const GET = withAuth(
  "master:read",
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    const active = parseActiveFilter(searchParams.get("active"));

    const sources = await prisma.leadSource.findMany({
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
        _count: { select: { briefs: true } },
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });

    const items = sources.map((s) => ({
      id: s.id,
      name: s.name,
      normalizedName: s.normalizedName,
      description: s.description,
      isActive: s.isActive,
      referenceCount: s._count.briefs,
      counts: s._count,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list lead sources" }
);

export const POST = withAuth(
  "master:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = createLeadSourceSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.leadSource.findUnique({
        where: { normalizedName },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(409, `Sumber lead "${existing.name}" sudah terdaftar`);
      }

      const source = await prisma.leadSource.create({
        data: {
          name: parsed.name,
          normalizedName,
          description: parsed.description ?? null,
          isActive: parsed.isActive ?? true,
        },
      });

      log.info({ id: source.id, name: source.name }, "Created master lead source");

      return NextResponse.json(
        {
          item: {
            ...source,
            referenceCount: 0,
            createdAt: source.createdAt.toISOString(),
            updatedAt: source.updatedAt.toISOString(),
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
  { log, errorMessage: "Failed to create lead source", useFirstZodMessage: true }
);
