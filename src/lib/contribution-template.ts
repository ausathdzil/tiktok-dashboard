export interface DefaultTaskTemplate {
  orderNumber: number;
  title: string;
  weight: number;
  details: string;
  isAllTeam: boolean;
  /**
   * Nama peran kerja (master TeamRole) default untuk auto-assign saat pembuatan template baru.
   * Bukan nama orang hardcoded — mengacu pada master data TeamRole (PM, Scriptwriter, Editor, dll.).
   */
  defaultTeamRole?: string;
  notes?: string;
}

export const DEFAULT_CONTRIBUTION_TASKS: DefaultTaskTemplate[] = [
  {
    orderNumber: 1,
    title: "Komunikasi dengan Client",
    weight: 2.0,
    details: "Menerima brief awal dan merespons pertanyaan dasar.",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 2,
    title: "Nego harga dengan Team",
    weight: 5.0,
    details: "Menentukan harga, deadline, dan batasan kerja yang disepakati.",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 3,
    title: "Scripting & Konsep Video",
    weight: 15.0,
    details:
      "Proses kreatif memeras otak meracik ide, hook, dan jalan cerita yang sesuai brief.",
    isAllTeam: false,
    defaultTeamRole: "Scriptwriter",
  },
  {
    orderNumber: 4,
    title: "Fixasi Script Video",
    weight: 5.0,
    details:
      "Tahap persetujuan naskah (baik secara internal maupun ke pihak brand) agar tidak ada salah arah sebelum shoot.",
    isAllTeam: true,
  },
  {
    orderNumber: 5,
    title: "Take Content (Shooting)",
    weight: 35.0,
    details:
      "Tahap paling menguras energi fisik, mengatur alat, menyesuaikan mood, dan berakting.",
    isAllTeam: true,
  },
  {
    orderNumber: 6,
    title: "Editing Content",
    weight: 20.0,
    details:
      "Membutuhkan ketelitian tinggi untuk transisi, color grading, subtitle, dan memastikan video enak ditonton.",
    isAllTeam: false,
    defaultTeamRole: "Editor",
  },
  {
    orderNumber: 7,
    title: "Komunikasi After Video Selesai",
    weight: 2.0,
    details: "Mengirimkan draft video (watermarked) ke klien untuk direview.",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 8,
    title: "Pembagian Uang",
    weight: 2.0,
    details:
      "Proses administrasi pencairan invoice dan mendistribusikan profit sesuai kesepakatan persentase.",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 9,
    title: "Weekly Contribution (Bonus)",
    weight: 10.0,
    details: "Minimal Per orang harus buat 1 video / weekly",
    isAllTeam: true,
  },
  {
    orderNumber: 10,
    title: "Sharing Jadwal & Make Sure team",
    weight: 1.0,
    details:
      "(Poin Tambahan) Pengecekan internal sebelum video dikirim, dan melayani permintaan revisi (biasanya minor) dari klien.",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 11,
    title: "Internal Revision & Insight Content (Weekly Report)",
    weight: 1.0,
    details: "Revisi Mingguan",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 12,
    title: "Maintaining Web CAU",
    weight: 1.0,
    details: "-",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
  {
    orderNumber: 13,
    title: "Make Sure content Posted to 2 Media (tiktok & instagram)",
    weight: 1.0,
    details: "-",
    isAllTeam: false,
    defaultTeamRole: "PM",
  },
];

export const DEFAULT_OBJECTIVE =
  "Membagi skema pembagian kerja di CAU, jika ada brand masuk untuk menghasilkan hasil yang transparan & sesuai dengan kontribusi dalam pembuatan video";

export const DEFAULT_PLAN_TYPE =
  "Type A: Brand Masuk tanpa pitching (chat lewat manager)";

export const DEFAULT_HOW_TO = "Based On Kesepakatan";

/**
 * Memetakan template default task ke daftar memberId berdasarkan peran kerja (TeamRole).
 * Untuk task `isAllTeam`, mengembalikan array kosong karena distribusi all-team dihitung
 * dinamis atas seluruh member plan.
 */
export function resolveDefaultTaskAssigneeMemberIds(
  task: DefaultTaskTemplate,
  members: Array<{ id: string; teamRoleName?: string | null }>
): string[] {
  if (task.isAllTeam || !task.defaultTeamRole) {
    return [];
  }
  const targetRole = task.defaultTeamRole.trim().toLowerCase();
  return members
    .filter((m) => (m.teamRoleName ?? "").trim().toLowerCase() === targetRole)
    .map((m) => m.id);
}

export interface ProductionCostSplit {
  id?: string;
  /** ID ContributionPlanMember penerima biaya produksi, atau null untuk Vendor Eksternal / Kas Umum. */
  memberId: string | null;
  /** Nama tampilan hasil resolusi relasi Staff (hanya untuk display/PDF, bukan kunci kalkulasi). */
  memberName?: string;
  amount: number;
  notes?: string;
}

export interface ProductionCostItem {
  id?: string;
  notes: string;
  totalAmount: number;
  splits: ProductionCostSplit[];
}

export interface ContributionMemberInput {
  id: string;
  name: string;
  staffId?: string | null;
  userId?: string | null;
  teamRoleId?: string | null;
  teamRoleName?: string | null;
}

export interface ContributionTaskInput {
  title: string;
  weight: number;
  isAllTeam: boolean;
  assigneeMemberIds: string[];
}

export interface ContributionProductionCostInput {
  notes?: string | null;
  totalAmount?: number | bigint;
  splits?: Array<{
    memberId: string | null;
    amount: number;
    notes?: string | null;
  }>;
}

export interface MemberCalculation {
  memberId: string;
  staffId?: string | null;
  name: string;
  userId?: string | null;
  teamRoleId?: string | null;
  teamRoleName?: string | null;
  percentage: number;
  feeFromPercentage: number;
  productionCost: number;
  amount: number; // total = feeFromPercentage + productionCost
  breakdown: Array<{
    taskTitle: string;
    taskWeight: number;
    shareWeight: number;
  }>;
}

export interface ContributionCalculationResult {
  totalAmount: number;
  totalProductionCost: number;
  netBrandAmount: number;
  totalAllocatedPercentage: number;
  totalAllocatedAmount: number;
  unallocatedPercentage: number;
  unallocatedAmount: number;
  totalDistributedAmount: number;
  memberResults: MemberCalculation[];
}

/**
 * Menghitung pembagian persentase, fee bersih, dan biaya produksi per kontributor
 * sepenuhnya berbasis `memberId` (tanpa pencocokan string nama).
 */
export function calculateContribution(
  totalAmount: number,
  members: ContributionMemberInput[],
  tasks: ContributionTaskInput[],
  productionCosts?: ContributionProductionCostInput[]
): ContributionCalculationResult {
  const memberMap = new Map<
    string,
    {
      memberId: string;
      staffId?: string | null;
      name: string;
      userId?: string | null;
      teamRoleId?: string | null;
      teamRoleName?: string | null;
      percentage: number;
      productionCost: number;
      breakdown: Array<{
        taskTitle: string;
        taskWeight: number;
        shareWeight: number;
      }>;
    }
  >();

  for (const m of members) {
    memberMap.set(m.id, {
      memberId: m.id,
      staffId: m.staffId ?? null,
      name: m.name.trim(),
      userId: m.userId ?? null,
      teamRoleId: m.teamRoleId ?? null,
      teamRoleName: m.teamRoleName ?? null,
      percentage: 0,
      productionCost: 0,
      breakdown: [],
    });
  }

  // 1. Hitung total biaya produksi & alokasi per member berdasarkan memberId
  let totalProductionCost = 0;
  if (Array.isArray(productionCosts)) {
    for (const cost of productionCosts) {
      const rawSplits = Array.isArray(cost.splits) ? cost.splits : [];
      if (rawSplits.length > 0) {
        for (const s of rawSplits) {
          const splitAmount = Math.max(0, Math.round(Number(s.amount) || 0));
          totalProductionCost += splitAmount;
          if (s.memberId) {
            const target = memberMap.get(s.memberId);
            if (target) {
              target.productionCost += splitAmount;
            }
          }
        }
      } else {
        const itemAmount = Math.max(
          0,
          Math.round(Number(cost.totalAmount) || 0)
        );
        totalProductionCost += itemAmount;
      }
    }
  }

  // Nilai bersih brand yang dibagi berdasarkan persentase bobot task
  const netBrandAmount = Math.max(0, totalAmount - totalProductionCost);

  const memberCount = members.length;

  // 2. Distribusikan persentase bobot task berbasis memberId
  for (const task of tasks) {
    const taskWeight = Number(task.weight) || 0;
    if (taskWeight <= 0) continue;

    if (task.isAllTeam) {
      if (memberCount > 0) {
        const share = taskWeight / memberCount;
        for (const m of members) {
          const target = memberMap.get(m.id);
          if (target) {
            target.percentage += share;
            target.breakdown.push({
              taskTitle: task.title,
              taskWeight,
              shareWeight: share,
            });
          }
        }
      }
    } else {
      // Deduplikasi memberId dan pastikan hanya member aktif pada plan ini yang dihitung
      const activeAssigneeIds = Array.from(
        new Set(task.assigneeMemberIds || [])
      ).filter((memberId) => memberId && memberMap.has(memberId));

      if (activeAssigneeIds.length > 0) {
        const share = taskWeight / activeAssigneeIds.length;
        for (const assigneeId of activeAssigneeIds) {
          const target = memberMap.get(assigneeId);
          if (target) {
            target.percentage += share;
            target.breakdown.push({
              taskTitle: task.title,
              taskWeight,
              shareWeight: share,
            });
          }
        }
      }
    }
  }

  // 3. Susun hasil per member dengan pembulatan seimbang (Largest Remainder Method)
  const rawPercentages = members.map((m) => {
    const item = memberMap.get(m.id);
    return item ? item.percentage : 0;
  });

  const totalRawPercentage = rawPercentages.reduce((a, b) => a + b, 0);
  const targetAllocatedPercentage =
    Math.round(totalRawPercentage * 100) / 100;

  // Alokasikan persentase dalam basis points (seperseratus persen) agar total tepat
  const hundredths = allocateIntegers(
    Math.round(targetAllocatedPercentage * 100),
    rawPercentages
  );
  const roundedPercentages = hundredths.map((h) => h / 100);

  // Alokasikan netBrandAmount agar jumlah feeFromPercentage sama persis dengan targetAllocatedAmount
  const targetAllocatedAmount = Math.round(
    (targetAllocatedPercentage / 100) * netBrandAmount
  );
  const allocatedFees = allocateIntegers(
    targetAllocatedAmount,
    rawPercentages
  );

  const memberResults: MemberCalculation[] = [];
  let totalAllocatedPercentage = 0;
  let totalAllocatedAmount = 0;

  members.forEach((m, idx) => {
    const item = memberMap.get(m.id);
    const percentage = roundedPercentages[idx] ?? 0;
    const feeFromPercentage = allocatedFees[idx] ?? 0;
    const prodCost = item ? item.productionCost : 0;
    const amount = feeFromPercentage + prodCost;

    totalAllocatedPercentage += percentage;
    totalAllocatedAmount += feeFromPercentage;

    memberResults.push({
      memberId: m.id,
      staffId: m.staffId ?? null,
      name: m.name.trim(),
      userId: m.userId ?? null,
      teamRoleId: m.teamRoleId ?? null,
      teamRoleName: m.teamRoleName ?? null,
      percentage,
      feeFromPercentage,
      productionCost: prodCost,
      amount,
      breakdown: item?.breakdown ?? [],
    });
  });

  totalAllocatedPercentage = Math.round(totalAllocatedPercentage * 100) / 100;
  const unallocatedPercentage = Math.max(
    0,
    Math.round((100 - totalAllocatedPercentage) * 100) / 100
  );
  const unallocatedAmount = Math.max(
    0,
    netBrandAmount - totalAllocatedAmount
  );

  const totalDistributedAmount = totalAllocatedAmount + totalProductionCost;

  return {
    totalAmount,
    totalProductionCost,
    netBrandAmount,
    totalAllocatedPercentage,
    totalAllocatedAmount,
    unallocatedPercentage,
    unallocatedAmount,
    totalDistributedAmount,
    memberResults,
  };
}

/**
 * Largest Remainder Method (Hare-Niemeyer) for distributing an integer total
 * proportionally according to weights without rounding accumulation errors.
 */
function allocateIntegers(total: number, weights: number[]): number[] {
  const sumWeights = weights.reduce((a, b) => a + b, 0);
  if (sumWeights === 0 || total === 0) return weights.map(() => 0);

  const exacts = weights.map((w) => (w / sumWeights) * total);
  const floors = exacts.map((e) => Math.floor(e));
  const remainders = exacts.map((e, i) => ({ index: i, rem: e - (floors[i] ?? 0) }));

  const diff = total - floors.reduce((a, b) => a + b, 0);

  // Distribute the remaining units to the largest fractional remainders
  remainders.sort((a, b) => b.rem - a.rem);

  const result = [...floors];
  for (let i = 0; i < diff && i < remainders.length; i++) {
    const targetIdx = remainders[i]?.index;
    if (targetIdx !== undefined && result[targetIdx] !== undefined) {
      result[targetIdx]++;
    }
  }

  return result;
}

export function formatRupiah(n: number | bigint): string {
  const val = typeof n === "bigint" ? Number(n) : n;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);
}
