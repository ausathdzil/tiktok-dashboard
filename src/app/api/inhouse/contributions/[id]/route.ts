import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/authz";
import {
  redactContributionCalculation,
  redactContributionPlan,
} from "@/lib/redact";
import { createLogger } from "@/lib/logger";
import {
  calculateContributionForPlan,
  CONTRIBUTION_PLAN_INCLUDE,
  serializeContributionPlan,
} from "@/lib/contribution-server";
import {
  handleMasterDataError,
  MasterDataError,
  resolveActiveBrand,
  resolveActiveStaffList,
  resolveActiveTeamRoleList,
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
  id: z.string().trim().min(1).max(120).optional(),
  staffId: uuidSchema,
  teamRoleId: optionalNullableUuidSchema,
});

const taskSchema = z.object({
  orderNumber: z
    .number()
    .int("Urutan task harus bilangan bulat")
    .min(1, "Urutan task minimal 1")
    .optional(),
  title: z.string().trim().min(1, "Judul task wajib diisi").max(200),
  weight: z
    .number({ message: "Bobot task harus berupa angka" })
    .finite("Bobot task harus berupa angka valid")
    .min(0, "Bobot task minimal 0")
    .max(100, "Bobot task maksimal 100"),
  details: z.string().max(2000).nullable().optional(),
  isAllTeam: z.boolean().optional(),
  assigneeMemberIds: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const productionCostSplitSchema = z.object({
  memberId: z
    .union([z.literal(""), z.string().trim().min(1).max(120)])
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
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
      include: CONTRIBUTION_PLAN_INCLUDE,
    });

    if (!plan) {
      return NextResponse.json(
        { error: "Contribution plan tidak ditemukan" },
        { status: 404 }
      );
    }

    const serializedPlan = serializeContributionPlan(plan);
    const calculation = calculateContributionForPlan(serializedPlan);

    return NextResponse.json({
      plan: redactContributionPlan(serializedPlan, session.user.role),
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
        include: {
          members: {
            select: { id: true, staffId: true, teamRoleId: true, userId: true },
          },
        },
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

      const brandPatch: { brandId?: string | null } = {};
      if (brandId !== undefined) {
        if (brandId === null) {
          brandPatch.brandId = null;
        } else if (brandId !== existing.brandId) {
          const brand = await resolveActiveBrand(prisma, brandId);
          brandPatch.brandId = brand.id;
        }
      }

      // Validasi staffId & teamRoleId sebelum masuk transaksi
      let staffById = new Map<string, { id: string; userId: string | null }>();
      if (Array.isArray(members)) {
        const seenStaff = new Set<string>();
        for (const m of members) {
          if (seenStaff.has(m.staffId)) {
            throw new MasterDataError(
              400,
              "Staf tidak boleh duplikat dalam satu contribution plan"
            );
          }
          seenStaff.add(m.staffId);
        }

        const existingStaffIds = new Set(existing.members.map((m) => m.staffId));
        const allStaffIds = members.map((m) => m.staffId);
        const newlyAddedStaffIds = allStaffIds.filter((sid) => !existingStaffIds.has(sid));

        if (newlyAddedStaffIds.length > 0) {
          await resolveActiveStaffList(prisma, newlyAddedStaffIds);
        }

        if (allStaffIds.length > 0) {
          const staffRows = await prisma.staff.findMany({
            where: { id: { in: allStaffIds } },
            select: { id: true, userId: true },
          });
          if (staffRows.length !== allStaffIds.length) {
            throw new MasterDataError(400, "Satu atau lebih staf tidak ditemukan");
          }
          staffById = new Map(staffRows.map((s) => [s.id, s]));
        }

        const existingRoleIds = new Set(
          existing.members
            .map((m) => m.teamRoleId)
            .filter((rid): rid is string => Boolean(rid))
        );
        const allRoleIds = Array.from(
          new Set(
            members
              .map((m) => m.teamRoleId)
              .filter((rid): rid is string => Boolean(rid))
          )
        );
        const newlyAddedRoleIds = allRoleIds.filter((rid) => !existingRoleIds.has(rid));
        if (newlyAddedRoleIds.length > 0) {
          await resolveActiveTeamRoleList(prisma, newlyAddedRoleIds);
        }
        if (allRoleIds.length > 0) {
          const existingRolesCount = await prisma.teamRole.count({
            where: { id: { in: allRoleIds } },
          });
          if (existingRolesCount !== allRoleIds.length) {
            throw new MasterDataError(400, "Satu atau lebih peran tim tidak ditemukan");
          }
        }
      }

      // Update plan, reconcile members (mempertahankan UUID existing), dan simpan relasi taskAssignees & costSplits secara atomik
      await prisma.$transaction(async (tx) => {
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

        // Peta resolusi client/existing memberId -> DB memberId final
        const memberIdMap = new Map<string, string>();
        const validMemberIds = new Set<string>();

        if (Array.isArray(members)) {
          const existingById = new Map(existing.members.map((m) => [m.id, m]));
          const existingByStaffId = new Map(existing.members.map((m) => [m.staffId, m]));
          const retainedIds = new Set<string>();

          const matchedPlans = members.map((m) => {
            const byId = m.id ? existingById.get(m.id) : undefined;
            const match = byId ?? existingByStaffId.get(m.staffId);
            if (match && !retainedIds.has(match.id)) {
              retainedIds.add(match.id);
              return { input: m, existing: match };
            }
            return { input: m, existing: null };
          });

          const removedIds = existing.members
            .filter((m) => !retainedIds.has(m.id))
            .map((m) => m.id);

          if (removedIds.length > 0) {
            await tx.contributionPlanMember.deleteMany({
              where: { planId: id, id: { in: removedIds } },
            });
          }

          for (const entry of matchedPlans) {
            const staff = staffById.get(entry.input.staffId)!;
            const teamRoleId = entry.input.teamRoleId ?? null;
            if (entry.existing) {
              await tx.contributionPlanMember.update({
                where: { id: entry.existing.id },
                data: {
                  staffId: staff.id,
                  userId: staff.userId ?? null,
                  teamRoleId,
                },
              });
              validMemberIds.add(entry.existing.id);
              memberIdMap.set(entry.existing.id, entry.existing.id);
              if (entry.input.id) {
                memberIdMap.set(entry.input.id, entry.existing.id);
              }
            } else {
              const created = await tx.contributionPlanMember.create({
                data: {
                  planId: id,
                  staffId: staff.id,
                  userId: staff.userId ?? null,
                  teamRoleId,
                },
              });
              validMemberIds.add(created.id);
              memberIdMap.set(created.id, created.id);
              if (entry.input.id) {
                memberIdMap.set(entry.input.id, created.id);
              }
            }
          }
        } else {
          for (const m of existing.members) {
            validMemberIds.add(m.id);
            memberIdMap.set(m.id, m.id);
          }
        }

        const resolvePlanMemberId = (rawId: string, context: string): string => {
          const resolved = memberIdMap.get(rawId) ?? rawId;
          if (!validMemberIds.has(resolved)) {
            throw new MasterDataError(
              400,
              `${context}: member "${rawId}" tidak terdaftar pada contribution plan ini`
            );
          }
          return resolved;
        };

        if (Array.isArray(tasks)) {
          await tx.contributionTask.deleteMany({
            where: { planId: id },
          });

          for (let idx = 0; idx < tasks.length; idx++) {
            const t = tasks[idx]!;
            const isAllTeam = Boolean(t.isAllTeam);
            const resolvedAssignees = isAllTeam
              ? []
              : Array.from(
                  new Set(
                    (t.assigneeMemberIds ?? []).map((mid) =>
                      resolvePlanMemberId(mid, `Task "${t.title}"`)
                    )
                  )
                );

            await tx.contributionTask.create({
              data: {
                planId: id,
                orderNumber: t.orderNumber ?? idx + 1,
                title: t.title,
                weight: t.weight,
                details: t.details ?? "",
                isAllTeam,
                notes: t.notes ?? "",
                ...(resolvedAssignees.length > 0
                  ? {
                      taskAssignees: {
                        create: resolvedAssignees.map((memberId) => ({ memberId })),
                      },
                    }
                  : {}),
              },
            });
          }
        }

        if (Array.isArray(productionCosts)) {
          await tx.contributionProductionCost.deleteMany({
            where: { planId: id },
          });

          for (const c of productionCosts) {
            const splits = c.splits ?? [];
            const computedTotal = splits.reduce((sum, s) => sum + s.amount, 0);
            const finalAmount =
              splits.length > 0 ? computedTotal : (c.totalAmount ?? 0);

            const resolvedSplits = splits.map((s) => ({
              memberId: s.memberId
                ? resolvePlanMemberId(s.memberId, "Split biaya produksi")
                : null,
              amount: BigInt(s.amount),
              notes: s.notes ?? null,
            }));

            await tx.contributionProductionCost.create({
              data: {
                planId: id,
                notes: c.notes ?? "",
                totalAmount: BigInt(finalAmount),
                ...(resolvedSplits.length > 0
                  ? {
                      costSplits: {
                        create: resolvedSplits,
                      },
                    }
                  : {}),
              },
            });
          }
        }
      });

      const updated = await prisma.contributionPlan.findUnique({
        where: { id },
        include: CONTRIBUTION_PLAN_INCLUDE,
      });

      const serializedPlan = updated ? serializeContributionPlan(updated) : null;
      const calculation = serializedPlan
        ? calculateContributionForPlan(serializedPlan)
        : null;

      log.info({ planId: id }, "Updated contribution plan");

      return NextResponse.json({
        plan: serializedPlan,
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
