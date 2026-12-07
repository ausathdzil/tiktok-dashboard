import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/authz";
import {
  redactContributionCalculation,
  redactContributionPlan,
} from "@/lib/redact";
import { createLogger } from "@/lib/logger";
import { calculateContribution } from "@/lib/contribution-template";
import {
  handleMasterDataError,
  resolveActiveBrand,
  uuidSchema,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/inhouse/contributions/[id]" });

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
  .nullable()
  .optional();

const memberSchema = z.object({
  name: z.string().trim().min(1, "Nama member wajib diisi").max(120),
  userId: optionalNullableUuidSchema,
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

const productionCostSplitSchema = z.object({
  memberName: z.string().trim().min(1, "Nama member split wajib diisi").max(120),
  amount: nonNegativeIntSchema,
  notes: z.string().max(1000).nullable().optional(),
});

const productionCostSchema = z.object({
  id: z.string().optional(),
  notes: z.string().max(2000).nullable().optional(),
  totalAmount: nonNegativeIntSchema.optional(),
  splits: z.array(productionCostSplitSchema).optional(),
});

const putContributionSchema = z.object({
  title: z.string().trim().min(1, "Judul plan wajib diisi").max(200).optional(),
  brandId: optionalNullableUuidSchema,
  brandName: z.string().trim().max(200).nullable().optional(),
  totalAmount: nonNegativeIntSchema.optional(),
  objective: z.string().max(5000).nullable().optional(),
  planType: z.string().max(500).nullable().optional(),
  howTo: z.string().max(2000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  date: validDateSchema.optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  members: z.array(memberSchema).optional(),
  tasks: z.array(taskSchema).optional(),
  productionCosts: z.array(productionCostSchema).optional(),
});

export const GET = withAuth<{ id: string }>(
  "contribution:read",
  async (_req: NextRequest, { session, params }) => {
    const { id } = await params;

    const plan = await prisma.contributionPlan.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, name: true, isActive: true } },
        members: {
          orderBy: { name: "asc" },
        },
        tasks: {
          orderBy: { orderNumber: "asc" },
        },
        productionCosts: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!plan) {
      return NextResponse.json(
        { error: "Contribution plan tidak ditemukan" },
        { status: 404 }
      );
    }

    const totalAmount = Number(plan.totalAmount);
    const serializedProductionCosts = (plan.productionCosts || []).map((c) => ({
      id: c.id,
      notes: c.notes || "",
      totalAmount: Number(c.totalAmount),
      splits: Array.isArray(c.splits) ? c.splits : [],
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));

    const calculation = calculateContribution(
      totalAmount,
      plan.members.map((m) => ({ name: m.name, userId: m.userId })),
      plan.tasks.map((t) => ({
        title: t.title,
        weight: t.weight,
        isAllTeam: t.isAllTeam,
        assignees: t.assignees,
      })),
      serializedProductionCosts
    );

    return NextResponse.json({
      plan: redactContributionPlan(
        {
          ...plan,
          brandName: plan.brand?.name ?? plan.brandName,
          totalAmount,
          productionCosts: serializedProductionCosts,
        },
        session.user.role
      ),
      calculation: redactContributionCalculation(calculation, session.user.role),
    });
  },
  { log, errorMessage: "Failed to get contribution plan" }
);

export const PUT = withAuth<{ id: string }>(
  "contribution:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      const body = await req.json();
      const parsed = putContributionSchema.parse(body);

      const existing = await prisma.contributionPlan.findUnique({
        where: { id },
      });

      if (!existing) {
        return NextResponse.json(
          { error: "Contribution plan tidak ditemukan" },
          { status: 404 }
        );
      }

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
        status,
        members,
        tasks,
        productionCosts,
      } = parsed;

      const brandPatch: { brandId?: string | null; brandName?: string | null } = {};
      if (brandId !== undefined) {
        if (brandId === null) {
          brandPatch.brandId = null;
          brandPatch.brandName = null;
        } else if (brandId !== existing.brandId) {
          const brand = await resolveActiveBrand(prisma, brandId);
          brandPatch.brandId = brand.id;
          brandPatch.brandName = brand.name;
        } else {
          const currentBrand = await prisma.brand.findUnique({
            where: { id: brandId },
            select: { name: true },
          });
          if (currentBrand) brandPatch.brandName = currentBrand.name;
        }
      } else if (brandName !== undefined) {
        brandPatch.brandName = brandName;
      }

      // Use a transaction to update plan, delete old members/tasks/costs, and recreate them
      await prisma.$transaction(async (tx) => {
        // 1. Update main plan fields
        await tx.contributionPlan.update({
          where: { id },
          data: {
            ...(title !== undefined && { title }),
            ...brandPatch,
            ...(totalAmount !== undefined && {
              totalAmount: BigInt(totalAmount),
            }),
            ...(objective !== undefined && { objective }),
            ...(planType !== undefined && { planType }),
            ...(howTo !== undefined && { howTo }),
            ...(notes !== undefined && { notes }),
            ...(status !== undefined && { status }),
            ...(date !== undefined && { date }),
          },
        });

        // 2. If members are passed, replace them
        if (Array.isArray(members)) {
          await tx.contributionPlanMember.deleteMany({
            where: { planId: id },
          });

          if (members.length > 0) {
            await tx.contributionPlanMember.createMany({
              data: members.map((m) => ({
                planId: id,
                name: m.name,
                userId: m.userId ?? null,
                role: m.role ?? null,
              })),
            });
          }
        }

        // 3. If tasks are passed, replace them
        if (Array.isArray(tasks)) {
          await tx.contributionTask.deleteMany({
            where: { planId: id },
          });

          if (tasks.length > 0) {
            await tx.contributionTask.createMany({
              data: tasks.map((t, idx) => ({
                planId: id,
                orderNumber: t.orderNumber ?? idx + 1,
                title: t.title,
                weight: t.weight,
                details: t.details ?? "",
                isAllTeam: Boolean(t.isAllTeam),
                assignees: t.assignees ?? [],
                notes: t.notes ?? "",
              })),
            });
          }
        }

        // 4. If productionCosts are passed, replace them
        if (Array.isArray(productionCosts)) {
          await tx.contributionProductionCost.deleteMany({
            where: { planId: id },
          });

          if (productionCosts.length > 0) {
            await tx.contributionProductionCost.createMany({
              data: productionCosts.map((c) => {
                const splits = c.splits ?? [];
                const computedTotal = splits.reduce((sum, s) => sum + s.amount, 0);
                const finalAmount =
                  splits.length > 0 ? computedTotal : (c.totalAmount ?? 0);

                return {
                  planId: id,
                  notes: c.notes ?? "",
                  totalAmount: BigInt(finalAmount),
                  splits: splits.map((s) => ({
                    memberName: s.memberName,
                    amount: s.amount,
                    notes: s.notes ?? "",
                  })),
                };
              }),
            });
          }
        }
      });

      const updated = await prisma.contributionPlan.findUnique({
        where: { id },
        include: {
          brand: { select: { id: true, name: true, isActive: true } },
          members: { orderBy: { name: "asc" } },
          tasks: { orderBy: { orderNumber: "asc" } },
          productionCosts: { orderBy: { createdAt: "asc" } },
        },
      });

      const numericTotal = Number(updated?.totalAmount ?? 0);
      const serializedProductionCosts = (updated?.productionCosts || []).map((c) => ({
        id: c.id,
        notes: c.notes || "",
        totalAmount: Number(c.totalAmount),
        splits: Array.isArray(c.splits) ? c.splits : [],
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }));

      const calculation = updated
        ? calculateContribution(
            numericTotal,
            updated.members.map((m) => ({ name: m.name, userId: m.userId })),
            updated.tasks.map((t) => ({
              title: t.title,
              weight: t.weight,
              isAllTeam: t.isAllTeam,
              assignees: t.assignees,
            })),
            serializedProductionCosts
          )
        : null;

      log.info({ planId: id }, "Updated contribution plan");

      return NextResponse.json({
        plan: {
          ...updated,
          brandName: updated?.brand?.name ?? updated?.brandName ?? null,
          totalAmount: numericTotal,
          productionCosts: serializedProductionCosts,
        },
        calculation,
      });
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  {
    log,
    errorMessage: "Failed to update contribution plan",
    notFoundMessage: "Contribution plan tidak ditemukan",
    useFirstZodMessage: true,
  }
);

export const DELETE = withAuth<{ id: string }>(
  "contribution:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    await prisma.contributionPlan.delete({
      where: { id },
    });

    log.info({ planId: id }, "Deleted contribution plan");
    return NextResponse.json({ success: true });
  },
  {
    log,
    errorMessage: "Failed to delete contribution plan",
    notFoundMessage: "Contribution plan tidak ditemukan",
  }
);
