import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/authz";
import { redactContributionPlan } from "@/lib/redact";
import { createLogger } from "@/lib/logger";
import {
  DEFAULT_CONTRIBUTION_TASKS,
  DEFAULT_OBJECTIVE,
  DEFAULT_PLAN_TYPE,
  DEFAULT_HOW_TO,
} from "@/lib/contribution-template";
import {
  handleMasterDataError,
  resolveActiveBrand,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/inhouse/contributions" });

const nonNegativeIntSchema = z.union([
  z
    .number({ message: "Nominal harus berupa angka" })
    .finite("Nominal harus berupa angka valid")
    .int("Nominal harus berupa bilangan bulat")
    .min(0, "Nominal tidak boleh negatif"),
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Nominal harus berupa bilangan bulat non-negatif")
    .transform((val) => Number(val))
    .refine((n) => Number.isSafeInteger(n), "Nominal terlalu besar"),
]);

const validDateSchema = z.union([
  z.date().refine((d) => !Number.isNaN(d.getTime()), "Tanggal tidak valid"),
  z
    .string()
    .trim()
    .min(1, "Tanggal tidak valid")
    .refine((s) => !Number.isNaN(Date.parse(s)), "Tanggal tidak valid")
    .transform((s) => new Date(s)),
]);

const optionalNullableUuidSchema = z
  .union([z.literal(""), uuidSchema])
  .transform((v) => (v === "" ? null : v))
  .nullable();

const memberSchema = z.object({
  name: z.string().trim().min(1, "Nama member wajib diisi").max(120),
  userId: optionalNullableUuidSchema.optional(),
  role: z.string().trim().max(100).nullable().optional(),
});

const taskSchema = z.object({
  orderNumber: z.number().int("Urutan task harus bilangan bulat").min(1, "Urutan task minimal 1").optional(),
  title: z.string().trim().min(1, "Judul task wajib diisi").max(200),
  weight: z
    .number({ message: "Bobot task harus berupa angka" })
    .finite("Bobot task harus berupa angka valid")
    .min(0, "Bobot task minimal 0")
    .max(100, "Bobot task maksimal 100"),
  details: z.string().max(2000).nullable().optional(),
  isAllTeam: z.boolean().optional(),
  assignees: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const postContributionSchema = z.object({
  title: z.string().trim().min(1, "Judul plan wajib diisi").max(200).default("Contribution Plan CAU"),
  brandId: optionalNullableUuidSchema.default(null),
  brandName: z.string().trim().max(200).nullable().default(null),
  totalAmount: nonNegativeIntSchema.default(1000000),
  objective: z.string().max(5000).nullable().default(DEFAULT_OBJECTIVE),
  planType: z.string().max(500).nullable().default(DEFAULT_PLAN_TYPE),
  howTo: z.string().max(2000).nullable().default(DEFAULT_HOW_TO),
  notes: z.string().max(5000).nullable().default(null),
  date: validDateSchema.default(() => new Date()),
  useDefaultTemplate: z.boolean().default(true),
  customMembers: z.array(memberSchema).default([]),
  customTasks: z.array(taskSchema).default([]),
});

export const GET = withAuth(
  "contribution:read",
  async (_req, { session }) => {
    const plans = await prisma.contributionPlan.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        brand: { select: { id: true, name: true, isActive: true } },
        members: {
          select: { id: true, name: true, role: true, userId: true },
        },
        tasks: {
          orderBy: { orderNumber: "asc" },
        },
        productionCosts: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    const serializedPlans = plans.map((p) =>
      redactContributionPlan(
        {
          ...p,
          brandName: p.brand?.name ?? p.brandName,
          totalAmount: Number(p.totalAmount),
          productionCosts: (p.productionCosts || []).map((c) => ({
            id: c.id,
            notes: c.notes || "",
            totalAmount: Number(c.totalAmount),
            splits: Array.isArray(c.splits) ? c.splits : [],
          })),
        },
        session.user.role
      )
    );

    return NextResponse.json({ plans: serializedPlans });
  },
  { log, errorMessage: "Failed to fetch contribution plans" }
);

export const POST = withAuth(
  "contribution:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = postContributionSchema.parse(body);

      const {
        title,
        brandId,
        brandName,
        totalAmount,
        objective,
        planType,
        howTo,
        notes,
        date,
        useDefaultTemplate,
        customMembers,
        customTasks,
      } = parsed;

      let resolvedBrandId: string | null = null;
      let resolvedBrandName: string | null = brandName;
      if (brandId !== null) {
        const brand = await resolveActiveBrand(prisma, brandId);
        resolvedBrandId = brand.id;
        resolvedBrandName = brand.name;
      }

      // Determine members: if customMembers provided, use them; otherwise fetch internal users
      let membersToInsert: Array<{
        name: string;
        userId?: string | null;
        role?: string | null;
      }> = customMembers;
      if (membersToInsert.length === 0) {
        const users = await prisma.user.findMany({
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        });
        membersToInsert = users.map((u) => ({
          name: u.name,
          userId: u.id,
        }));
      }

      // Determine tasks: if customTasks provided, use them; otherwise use DEFAULT_CONTRIBUTION_TASKS
      let tasksToInsert: Array<z.infer<typeof taskSchema>> = customTasks;
      if (useDefaultTemplate && tasksToInsert.length === 0) {
        tasksToInsert = DEFAULT_CONTRIBUTION_TASKS.map((t) => {
          let assignees: string[] = [];
          if (t.isAllTeam) {
            assignees = membersToInsert.map((m) => m.name);
          } else if (t.defaultPic) {
            assignees = [t.defaultPic];
          }
          return {
            orderNumber: t.orderNumber,
            title: t.title,
            weight: t.weight,
            details: t.details,
            isAllTeam: t.isAllTeam,
            assignees,
            notes: t.notes ?? "",
          };
        });
      }

      const plan = await prisma.contributionPlan.create({
        data: {
          title,
          brandId: resolvedBrandId,
          brandName: resolvedBrandName,
          totalAmount: BigInt(totalAmount),
          objective,
          planType,
          howTo,
          notes,
          date,
          members: {
            create: membersToInsert.map((m) => ({
              name: m.name,
              userId: m.userId ?? null,
              role: m.role ?? null,
            })),
          },
          tasks: {
            create: tasksToInsert.map((t, idx) => ({
              orderNumber: t.orderNumber ?? idx + 1,
              title: t.title,
              weight: t.weight,
              details: t.details ?? "",
              isAllTeam: Boolean(t.isAllTeam),
              assignees: t.assignees ?? [],
              notes: t.notes ?? "",
            })),
          },
        },
        include: {
          brand: { select: { id: true, name: true, isActive: true } },
          members: true,
          tasks: { orderBy: { orderNumber: "asc" } },
        },
      });

      log.info({ planId: plan.id, title: plan.title }, "Created contribution plan");

      return NextResponse.json(
        {
          plan: {
            ...plan,
            brandName: plan.brand?.name ?? plan.brandName,
            totalAmount: Number(plan.totalAmount),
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
  { log, errorMessage: "Failed to create contribution plan", useFirstZodMessage: true }
);
