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

const log = createLogger({ module: "api/master/staff" });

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

const createStaffSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanDisplayName(v))
    .refine((v) => v.length >= 1, "Nama staf wajib diisi")
    .refine((v) => v.length <= 120, "Nama staf maksimal 120 karakter"),
  nickname: optionalTrimmedString(60),
  email: optionalEmailSchema,
  phone: optionalTrimmedString(50),
  type: z.enum(["INTERNAL", "EXTERNAL"]).default("EXTERNAL"),
  isActive: z.boolean().optional(),
});

export const GET = withAuth(
  "master:read",
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim();
    const active = parseActiveFilter(searchParams.get("active"));
    const typeParam = searchParams.get("type");
    const typeFilter =
      typeParam === "INTERNAL" || typeParam === "EXTERNAL" ? typeParam : undefined;

    const staff = await prisma.staff.findMany({
      where: {
        ...(active !== undefined ? { isActive: active } : {}),
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { nickname: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { id: true, email: true, role: true } },
        _count: {
          select: {
            briefAssignments: true,
            contributionMembers: true,
          },
        },
      },
      orderBy: [{ isActive: "desc" }, { type: "asc" }, { name: "asc" }],
    });

    const items = staff.map((s) => ({
      id: s.id,
      name: s.name,
      normalizedName: s.normalizedName,
      nickname: s.nickname,
      email: s.email,
      phone: s.phone,
      type: s.type,
      isActive: s.isActive,
      userId: s.userId,
      user: s.user,
      referenceCount: s._count.briefAssignments + s._count.contributionMembers,
      counts: s._count,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));

    return NextResponse.json({ items });
  },
  { log, errorMessage: "Failed to list staff" }
);

export const POST = withAuth(
  "master:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = createStaffSchema.parse(body);
      const normalizedName = normalizeMasterName(parsed.name);

      const existing = await prisma.staff.findUnique({
        where: { normalizedName },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new MasterDataError(409, `Staf "${existing.name}" sudah terdaftar`);
      }

      const staff = await prisma.staff.create({
        data: {
          name: parsed.name,
          normalizedName,
          nickname: parsed.nickname ?? null,
          email: parsed.email ?? null,
          phone: parsed.phone ?? null,
          type: parsed.type,
          isActive: parsed.isActive ?? true,
        },
      });

      log.info({ id: staff.id, name: staff.name, type: staff.type }, "Created master staff");

      return NextResponse.json(
        {
          item: {
            ...staff,
            user: null,
            referenceCount: 0,
            createdAt: staff.createdAt.toISOString(),
            updatedAt: staff.updatedAt.toISOString(),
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
  { log, errorMessage: "Failed to create staff", useFirstZodMessage: true }
);
