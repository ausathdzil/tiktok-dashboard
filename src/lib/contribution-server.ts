import { Prisma, StaffType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  calculateContribution,
  DEFAULT_CONTRIBUTION_TASKS,
  DEFAULT_OBJECTIVE,
  DEFAULT_PLAN_TYPE,
  DEFAULT_HOW_TO,
  resolveDefaultTaskAssigneeMemberIds,
  type ContributionCalculationResult,
  type ProductionCostItem,
} from "@/lib/contribution-template";

/**
 * Include standar Prisma untuk memuat ContributionPlan beserta relasi Master Data
 * (Brand, Staff, TeamRole, ContributionTaskAssignee, ContributionProductionCostSplit).
 */
export const CONTRIBUTION_PLAN_INCLUDE = {
  brand: { select: { id: true, name: true, isActive: true } },
  members: {
    include: {
      staff: {
        select: {
          id: true,
          name: true,
          type: true,
          isActive: true,
          userId: true,
        },
      },
      teamRole: {
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      },
    },
    orderBy: { staff: { name: "asc" as const } },
  },
  tasks: {
    include: {
      taskAssignees: {
        select: { memberId: true },
        orderBy: { createdAt: "asc" as const },
      },
    },
    orderBy: { orderNumber: "asc" as const },
  },
  productionCosts: {
    include: {
      costSplits: {
        include: {
          member: {
            select: {
              id: true,
              staff: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" as const },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} satisfies Prisma.ContributionPlanInclude;

export type ContributionPlanWithRelations = Prisma.ContributionPlanGetPayload<{
  include: typeof CONTRIBUTION_PLAN_INCLUDE;
}>;

export interface SerializedContributionMember {
  id: string;
  planId: string;
  staffId: string;
  userId: string | null;
  teamRoleId: string | null;
  /** Nama terkini dari master Staff (bukan kolom string statis). */
  name: string;
  staffType: StaffType;
  staffIsActive: boolean;
  /** Nama peran kerja terkini dari master TeamRole (null jika belum diset — tidak pernah berisi role auth). */
  role: string | null;
  teamRoleName: string | null;
}

export interface SerializedContributionTask {
  id: string;
  planId: string;
  orderNumber: number;
  title: string;
  weight: number;
  details: string;
  isAllTeam: boolean;
  assigneeMemberIds: string[];
  /** Daftar nama tampilan hasil resolusi relasi member->staff (hanya untuk tampilan/PDF). */
  assignees: string[];
  notes: string;
}

export interface SerializedContributionProductionCost extends ProductionCostItem {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedContributionPlan {
  id: string;
  campaignId: string | null;
  title: string;
  brandId: string | null;
  brandName: string | null;
  brand: { id: string; name: string; isActive: boolean } | null;
  totalAmount: number;
  objective: string | null;
  planType: string | null;
  howTo: string | null;
  notes: string | null;
  date: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  members: SerializedContributionMember[];
  tasks: SerializedContributionTask[];
  productionCosts: SerializedContributionProductionCost[];
}

/**
 * Mengubah record ContributionPlan Prisma (dengan relasi FK) menjadi payload JSON
 * siap kirim ke client / PDF tanpa BigInt dan dengan resolusi nama live dari Master Data.
 */
export function serializeContributionPlan(
  plan: ContributionPlanWithRelations
): SerializedContributionPlan {
  const members: SerializedContributionMember[] = (plan.members || []).map((m) => ({
    id: m.id,
    planId: m.planId,
    staffId: m.staffId,
    userId: m.userId ?? m.staff.userId ?? null,
    teamRoleId: m.teamRoleId ?? null,
    name: m.staff.name,
    staffType: m.staff.type,
    staffIsActive: m.staff.isActive,
    role: m.teamRole?.name ?? null,
    teamRoleName: m.teamRole?.name ?? null,
  }));

  const memberNameById = new Map(members.map((m) => [m.id, m.name]));

  const tasks: SerializedContributionTask[] = (plan.tasks || []).map((t) => {
    const assigneeMemberIds = (t.taskAssignees || []).map((ta) => ta.memberId);
    const assignees = t.isAllTeam
      ? members.map((m) => m.name)
      : assigneeMemberIds
          .map((mid) => memberNameById.get(mid))
          .filter((name): name is string => Boolean(name));

    return {
      id: t.id,
      planId: t.planId,
      orderNumber: t.orderNumber,
      title: t.title,
      weight: t.weight,
      details: t.details ?? "",
      isAllTeam: t.isAllTeam,
      assigneeMemberIds,
      assignees,
      notes: t.notes ?? "",
    };
  });

  const productionCosts: SerializedContributionProductionCost[] = (
    plan.productionCosts || []
  ).map((c) => ({
    id: c.id,
    notes: c.notes ?? "",
    totalAmount: Number(c.totalAmount),
    splits: (c.costSplits || []).map((s) => ({
      id: s.id,
      memberId: s.memberId ?? null,
      memberName: s.member
        ? s.member.staff.name
        : s.memberId
          ? (memberNameById.get(s.memberId) ?? "Kontributor")
          : "Vendor / Eksternal",
      amount: Number(s.amount),
      notes: s.notes ?? "",
    })),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  return {
    id: plan.id,
    campaignId: plan.campaignId,
    title: plan.title,
    brandId: plan.brandId,
    brandName: plan.brand?.name ?? null,
    brand: plan.brand,
    totalAmount: Number(plan.totalAmount),
    objective: plan.objective,
    planType: plan.planType,
    howTo: plan.howTo,
    notes: plan.notes,
    date: plan.date.toISOString(),
    status: plan.status,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
    members,
    tasks,
    productionCosts,
  };
}

/**
 * Menjalankan `calculateContribution` berbasis ID terhadap hasil serialisasi plan.
 */
export function calculateContributionForPlan(
  plan: SerializedContributionPlan
): ContributionCalculationResult {
  return calculateContribution(
    plan.totalAmount,
    plan.members.map((m) => ({
      id: m.id,
      staffId: m.staffId,
      name: m.name,
      userId: m.userId,
      teamRoleId: m.teamRoleId,
      teamRoleName: m.teamRoleName,
    })),
    plan.tasks.map((t) => ({
      title: t.title,
      weight: t.weight,
      isAllTeam: t.isAllTeam,
      assigneeMemberIds: t.assigneeMemberIds,
    })),
    plan.productionCosts.map((c) => ({
      notes: c.notes,
      totalAmount: c.totalAmount,
      splits: c.splits.map((s) => ({
        memberId: s.memberId,
        amount: s.amount,
        notes: s.notes,
      })),
    }))
  );
}

export interface CreateDraftPlanOptions {
  campaignId: string;
  brandId?: string | null;
  brandName?: string | null;
  campaignName: string;
  totalAmount?: number | bigint | null;
  notes?: string | null;
  date?: Date;
  tx?: Prisma.TransactionClient;
}

/**
 * Membuat draft Contribution Plan secara otomatis saat campaign dibuat atau
 * saat brief dikonversi menjadi campaign aktif.
 * Anggota awal diambil dari master Staff aktif bertipe INTERNAL (tanpa menyalin
 * role otorisasi ADMIN/EDITOR/VIEWER ke peran kerja).
 */
export async function createDraftContributionPlanForCampaign({
  campaignId,
  brandId = null,
  brandName = null,
  campaignName,
  totalAmount = 0,
  notes = null,
  date = new Date(),
  tx,
}: CreateDraftPlanOptions) {
  const db = tx ?? prisma;

  // 1. Ambil master Staff aktif bertipe INTERNAL sebagai anggota awal
  const internalStaff = await db.staff.findMany({
    where: { type: StaffType.INTERNAL, isActive: true },
    select: { id: true, name: true, userId: true },
    orderBy: { name: "asc" },
  });

  const rawAmount = Math.round(Number(totalAmount) || 0);
  const planTitle = campaignName
    ? `Contribution Plan - ${campaignName}`
    : brandName
      ? `Contribution Plan - ${brandName}`
      : "Contribution Plan CAU";

  // 2. Buat draft Contribution Plan beserta anggota (FK ke Staff, teamRoleId null)
  const plan = await db.contributionPlan.create({
    data: {
      campaignId,
      title: planTitle,
      brandId,
      totalAmount: BigInt(rawAmount),
      objective: DEFAULT_OBJECTIVE,
      planType: DEFAULT_PLAN_TYPE,
      howTo: DEFAULT_HOW_TO,
      notes,
      date,
      status: "DRAFT",
      members: {
        create: internalStaff.map((s) => ({
          staffId: s.id,
          userId: s.userId ?? null,
          teamRoleId: null,
        })),
      },
    },
    include: {
      members: {
        include: {
          staff: { select: { id: true, name: true } },
          teamRole: { select: { id: true, name: true } },
        },
      },
    },
  });

  // 3. Buat 13 tahapan standar dengan penugasan berbasis TeamRole (bukan nama hardcoded)
  const memberSnapshots = (plan.members ?? []).map((m) => ({
    id: m.id,
    teamRoleName: m.teamRole?.name ?? null,
  }));

  for (const t of DEFAULT_CONTRIBUTION_TASKS) {
    const assigneeMemberIds = resolveDefaultTaskAssigneeMemberIds(t, memberSnapshots);
    await db.contributionTask.create({
      data: {
        planId: plan.id,
        orderNumber: t.orderNumber,
        title: t.title,
        weight: t.weight,
        details: t.details,
        isAllTeam: t.isAllTeam,
        notes: t.notes ?? "",
        ...(assigneeMemberIds.length > 0
          ? {
              taskAssignees: {
                create: assigneeMemberIds.map((memberId) => ({ memberId })),
              },
            }
          : {}),
      },
    });
  }

  return plan;
}
