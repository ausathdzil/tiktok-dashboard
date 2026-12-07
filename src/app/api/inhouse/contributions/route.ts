import { NextRequest, NextResponse } from "next/server";
import { StaffType } from "@prisma/client";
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
  resolveDefaultTaskAssigneeMemberIds,
} from "@/lib/contribution-template";
import {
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
  id: z.string().trim().min(1).max(120).optional(),
  staffId: uuidSchema,
  teamRoleId: optionalNullableUuidSchema.optional(),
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

const postContributionSchema = z.object({
  title: z.string().trim().min(1, "Judul plan wajib diisi").max(200).default("Contribution Plan CAU"),
  brandId: optionalNullableUuidSchema.default(null),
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
      include: CONTRIBUTION_PLAN_INCLUDE,
    });

    const serializedPlans = plans.map((p) =>
      redactContributionPlan(serializeContributionPlan(p), session.user.role)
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
      if (brandId !== null) {
        const brand = await resolveActiveBrand(prisma, brandId);
        resolvedBrandId = brand.id;
      }

      // Tentukan daftar anggota awal berbasis Master Data Staff (tanpa role auth)
      const resolvedMembers: Array<{
        clientKey?: string;
        staffId: string;
        userId: string | null;
        teamRoleId: string | null;
        teamRoleName: string | null;
      }> = [];

      if (customMembers.length > 0) {
        const seenStaff = new Set<string>();
        for (const m of customMembers) {
          if (seenStaff.has(m.staffId)) {
            throw new MasterDataError(400, "Staf tidak boleh duplikat dalam satu contribution plan");
          }
          seenStaff.add(m.staffId);
        }

        const staffList = await resolveActiveStaffList(
          prisma,
          customMembers.map((m) => m.staffId)
        );
        const staffById = new Map(staffList.map((s) => [s.id, s]));

        const roleIds = customMembers
          .map((m) => m.teamRoleId)
          .filter((id): id is string => Boolean(id));
        const roleList = await resolveActiveTeamRoleList(prisma, roleIds);
        const roleById = new Map(roleList.map((r) => [r.id, r]));

        for (const m of customMembers) {
          const staff = staffById.get(m.staffId)!;
          const teamRole = m.teamRoleId ? roleById.get(m.teamRoleId) ?? null : null;
          resolvedMembers.push({
            clientKey: m.id,
            staffId: staff.id,
            userId: staff.userId ?? null,
            teamRoleId: teamRole?.id ?? null,
            teamRoleName: teamRole?.name ?? null,
          });
        }
      } else {
        const internalStaff = await prisma.staff.findMany({
          where: { type: StaffType.INTERNAL, isActive: true },
          select: { id: true, userId: true },
          orderBy: { name: "asc" },
        });
        for (const s of internalStaff) {
          resolvedMembers.push({
            staffId: s.id,
            userId: s.userId ?? null,
            teamRoleId: null,
            teamRoleName: null,
          });
        }
      }

      const plan = await prisma.$transaction(async (tx) => {
        const createdPlan = await tx.contributionPlan.create({
          data: {
            title,
            brandId: resolvedBrandId,
            totalAmount: BigInt(totalAmount),
            objective,
            planType,
            howTo,
            notes,
            date,
          },
        });

        const createdMemberRows: Array<{
          id: string;
          clientKey?: string;
          staffId: string;
          teamRoleName: string | null;
        }> = [];

        for (const m of resolvedMembers) {
          const createdMember = await tx.contributionPlanMember.create({
            data: {
              planId: createdPlan.id,
              staffId: m.staffId,
              userId: m.userId,
              teamRoleId: m.teamRoleId,
            },
          });
          createdMemberRows.push({
            id: createdMember.id,
            clientKey: m.clientKey,
            staffId: m.staffId,
            teamRoleName: m.teamRoleName,
          });
        }

        const memberIdByKey = new Map<string, string>();
        for (const cm of createdMemberRows) {
          memberIdByKey.set(cm.id, cm.id);
          if (cm.clientKey) memberIdByKey.set(cm.clientKey, cm.id);
        }

        if (customTasks.length > 0) {
          for (let idx = 0; idx < customTasks.length; idx++) {
            const t = customTasks[idx]!;
            const isAllTeam = Boolean(t.isAllTeam);
            const mappedAssigneeIds: string[] = [];
            if (!isAllTeam) {
              for (const rawKey of Array.from(new Set(t.assigneeMemberIds ?? []))) {
                const resolvedId = memberIdByKey.get(rawKey);
                if (!resolvedId) {
                  throw new MasterDataError(
                    400,
                    `Assignee member "${rawKey}" bukan anggota plan ini`
                  );
                }
                mappedAssigneeIds.push(resolvedId);
              }
            }

            await tx.contributionTask.create({
              data: {
                planId: createdPlan.id,
                orderNumber: t.orderNumber ?? idx + 1,
                title: t.title,
                weight: t.weight,
                details: t.details ?? "",
                isAllTeam,
                notes: t.notes ?? "",
                ...(mappedAssigneeIds.length > 0
                  ? {
                      taskAssignees: {
                        create: mappedAssigneeIds.map((memberId) => ({ memberId })),
                      },
                    }
                  : {}),
              },
            });
          }
        } else if (useDefaultTemplate) {
          for (const t of DEFAULT_CONTRIBUTION_TASKS) {
            const assigneeIds = resolveDefaultTaskAssigneeMemberIds(t, createdMemberRows);
            await tx.contributionTask.create({
              data: {
                planId: createdPlan.id,
                orderNumber: t.orderNumber,
                title: t.title,
                weight: t.weight,
                details: t.details,
                isAllTeam: t.isAllTeam,
                notes: t.notes ?? "",
                ...(assigneeIds.length > 0
                  ? {
                      taskAssignees: {
                        create: assigneeIds.map((memberId) => ({ memberId })),
                      },
                    }
                  : {}),
              },
            });
          }
        }

        return tx.contributionPlan.findUniqueOrThrow({
          where: { id: createdPlan.id },
          include: CONTRIBUTION_PLAN_INCLUDE,
        });
      });

      const serialized = serializeContributionPlan(plan);
      log.info({ planId: plan.id, title: plan.title }, "Created contribution plan");

      return NextResponse.json({ plan: serialized }, { status: 201 });
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  { log, errorMessage: "Failed to create contribution plan", useFirstZodMessage: true }
);
