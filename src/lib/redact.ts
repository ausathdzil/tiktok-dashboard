import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";
import type { ContributionCalculationResult } from "@/lib/contribution-template";

/**
 * Menghapus field sensitif Brief (`customPrice`, `internalNotes`)
 * jika role tidak memiliki permission `brief:readSensitive`.
 */
export function redactBrief<
  T extends { customPrice?: unknown; internalNotes?: unknown },
>(
  brief: T,
  role: Role | null | undefined
): T | Omit<T, "customPrice" | "internalNotes"> {
  if (can(role, "brief:readSensitive")) {
    return brief;
  }
  const { customPrice: _customPrice, internalNotes: _internalNotes, ...safe } = brief;
  void _customPrice;
  void _internalNotes;
  return safe;
}

/**
 * Menghapus `totalAmount` pada ringkasan `contributionPlan` di detail Campaign
 * jika role tidak memiliki permission `contribution:readSensitive`.
 */
export function redactCampaignContributionPlan<
  T extends { totalAmount?: unknown },
>(
  plan: T | null,
  role: Role | null | undefined
): T | Omit<T, "totalAmount"> | null {
  if (!plan || can(role, "contribution:readSensitive")) {
    return plan;
  }
  const { totalAmount: _totalAmount, ...safe } = plan;
  void _totalAmount;
  return safe;
}

/**
 * Menghapus data finansial ContributionPlan (`totalAmount`, `productionCosts`)
 * jika role tidak memiliki permission `contribution:readSensitive`.
 */
export function redactContributionPlan<
  T extends { totalAmount?: unknown; productionCosts?: unknown },
>(
  plan: T,
  role: Role | null | undefined
): T | Omit<T, "totalAmount" | "productionCosts"> {
  if (can(role, "contribution:readSensitive")) {
    return plan;
  }
  const { totalAmount: _totalAmount, productionCosts: _productionCosts, ...safe } = plan;
  void _totalAmount;
  void _productionCosts;
  return safe;
}

export interface RedactedMemberCalculation {
  memberId: string;
  staffId?: string | null;
  name: string;
  userId?: string | null;
  teamRoleId?: string | null;
  teamRoleName?: string | null;
  percentage: number;
  breakdown: ContributionCalculationResult["memberResults"][number]["breakdown"];
}

export interface RedactedContributionCalculation {
  totalAllocatedPercentage: number;
  unallocatedPercentage: number;
  memberResults: RedactedMemberCalculation[];
}

/**
 * Menghapus seluruh nominal Rupiah dari hasil kalkulasi kontribusi untuk role
 * tanpa `contribution:readSensitive`, sambil mempertahankan persentase & breakdown tugas.
 */
export function redactContributionCalculation(
  calculation: ContributionCalculationResult,
  role: Role | null | undefined
): ContributionCalculationResult | RedactedContributionCalculation {
  if (can(role, "contribution:readSensitive")) {
    return calculation;
  }
  return {
    totalAllocatedPercentage: calculation.totalAllocatedPercentage,
    unallocatedPercentage: calculation.unallocatedPercentage,
    memberResults: calculation.memberResults.map((m) => ({
      memberId: m.memberId,
      staffId: m.staffId ?? null,
      name: m.name,
      userId: m.userId ?? null,
      teamRoleId: m.teamRoleId ?? null,
      teamRoleName: m.teamRoleName ?? null,
      percentage: m.percentage,
      breakdown: m.breakdown,
    })),
  };
}
