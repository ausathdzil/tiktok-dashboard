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

const log = createLogger({ module: "api/master/team-roles" });

const createTeamRoleSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama peran tim wajib diisi")
    .refine((v) => v.length <= 100, "Nama peran tim maksimal 100 karakter"),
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

    const roles = await prisma.teamRole.findMany({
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
        _count: { select: { contributionMembers: true } },
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });

    const items = roles.map((r) => ({
      id: r.id,
      name: r.name,
      normalizedName: r.normalizedName,
      description: r.description,
      isActive: r.isActive,
      referenceCount: r._count.contributionMembers,
      counts: r._count,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list team roles" }
);

export const POST = withAuth(
  "master:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = createTeamRoleSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.teamRole.findUnique({
        where: { normalizedName },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(409, `Peran tim "${existing.name}" sudah terdaftar`);
      }

      const teamRole = await prisma.teamRole.create({
        data: {
          name: parsed.name,
          normalizedName,
          description: parsed.description ?? null,
          isActive: parsed.isActive ?? true,
        },
      });

      log.info({ id: teamRole.id, name: teamRole.name }, "Created master team role");

      return NextResponse.json(
        {
          item: {
            ...teamRole,
            referenceCount: 0,
            createdAt: teamRole.createdAt.toISOString(),
            updatedAt: teamRole.updatedAt.toISOString(),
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
  { log, errorMessage: "Failed to create team role", useFirstZodMessage: true }
);
