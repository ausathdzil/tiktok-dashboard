import { describe, expect, it } from "vitest";
import {
  calculateContribution,
  DEFAULT_CONTRIBUTION_TASKS,
  resolveDefaultTaskAssigneeMemberIds,
} from "@/lib/contribution-template";

/**
 * Unit test before/after refactor calculateContribution (#8).
 * Golden numbers di bawah ini direkam langsung dari implementasi lama berbasis string
 * sebelum refactor, lalu diverifikasi identik 100% terhadap implementasi baru berbasis memberId.
 */
describe("calculateContribution before/after parity & ID-based matching (#8)", () => {
  const realPlanMembers = [
    { id: "m-salman", staffId: "s-salman", name: "Salman", userId: "u-salman", teamRoleName: "Creator" },
    { id: "m-juan", staffId: "s-juan", name: "Juan", userId: "u-juan", teamRoleName: "PM" },
    { id: "m-irfan", staffId: "s-irfan", name: "Irfan", userId: "u-irfan", teamRoleName: "Talent" },
    { id: "m-aqza", staffId: "s-aqza", name: "Aqza", userId: "u-aqza", teamRoleName: "Scriptwriter" },
  ];

  // Fixture hasil backfill dari 13 tahapan standar CAU (task #6 Editing dibiarkan unassigned = 20%)
  const realPlanTasks = DEFAULT_CONTRIBUTION_TASKS.map((t) => ({
    title: t.title,
    weight: t.weight,
    isAllTeam: t.isAllTeam,
    assigneeMemberIds: resolveDefaultTaskAssigneeMemberIds(t, realPlanMembers),
  }));

  const realPlanCosts = [
    {
      notes: "Transport & Konsumsi Shoot",
      totalAmount: 450_000,
      splits: [
        { memberId: "m-juan", amount: 250_000, notes: "Bensin & tol" },
        { memberId: "m-salman", amount: 200_000, notes: "Konsumsi tim" },
      ],
    },
    {
      notes: "Sewa Lighting Tambahan",
      totalAmount: 550_000,
      splits: [
        { memberId: "m-juan", amount: 150_000, notes: "Baterai & stand" },
        { memberId: null, amount: 400_000, notes: "Vendor / Eksternal — Rental studio" },
      ],
    },
    {
      notes: "Biaya Properti Flat (tanpa split)",
      totalAmount: 200_000,
      splits: [],
    },
  ];

  it("produces 100% identical golden numbers for realistic 13-task CAU plan after ID-based refactor", () => {
    const result = calculateContribution(
      15_000_000,
      realPlanMembers,
      realPlanTasks,
      realPlanCosts
    );

    expect(result.totalAmount).toBe(15_000_000);
    expect(result.totalProductionCost).toBe(1_200_000);
    expect(result.netBrandAmount).toBe(13_800_000);
    expect(result.totalAllocatedPercentage).toBe(80);
    expect(result.totalAllocatedAmount).toBe(11_040_000);
    expect(result.unallocatedPercentage).toBe(20);
    expect(result.unallocatedAmount).toBe(2_760_000);
    expect(result.totalDistributedAmount).toBe(12_240_000);

    expect(
      result.memberResults.map((m) => ({
        memberId: m.memberId,
        name: m.name,
        percentage: m.percentage,
        feeFromPercentage: m.feeFromPercentage,
        productionCost: m.productionCost,
        amount: m.amount,
        taskCount: m.breakdown.length,
      }))
    ).toEqual([
      {
        memberId: "m-salman",
        name: "Salman",
        percentage: 12.5,
        feeFromPercentage: 1_725_000,
        productionCost: 200_000,
        amount: 1_925_000,
        taskCount: 3,
      },
      {
        memberId: "m-juan",
        name: "Juan",
        percentage: 27.5,
        feeFromPercentage: 3_795_000,
        productionCost: 400_000,
        amount: 4_195_000,
        taskCount: 11,
      },
      {
        memberId: "m-irfan",
        name: "Irfan",
        percentage: 12.5,
        feeFromPercentage: 1_725_000,
        productionCost: 0,
        amount: 1_725_000,
        taskCount: 3,
      },
      {
        memberId: "m-aqza",
        name: "Aqza",
        percentage: 27.5,
        feeFromPercentage: 3_795_000,
        productionCost: 0,
        amount: 3_795_000,
        taskCount: 4,
      },
    ]);
  });

  it("produces 100% identical Largest Remainder golden numbers for backfilled 3-member fixture", () => {
    const members = [
      { id: "m-1", staffId: "s-1", name: "Salman", userId: "u-1" },
      { id: "m-2", staffId: "s-2", name: "Juan", userId: "u-2" },
      { id: "m-3", staffId: "s-3", name: "Aqza", userId: "u-3" },
    ];

    const tasks = [
      {
        title: "Take Content (Shooting)",
        weight: 35,
        isAllTeam: true,
        assigneeMemberIds: [],
      },
      {
        title: "Editing Content",
        weight: 20,
        isAllTeam: false,
        assigneeMemberIds: ["m-3", "m-2"],
      },
      {
        title: "Scripting",
        weight: 15,
        isAllTeam: false,
        assigneeMemberIds: ["m-1", "m-2", "m-3"],
      },
    ];

    const productionCosts = [
      {
        notes: "Props",
        totalAmount: 100_000,
        splits: [{ memberId: "m-3", amount: 100_000 }],
      },
    ];

    const result = calculateContribution(
      3_333_333,
      members,
      tasks,
      productionCosts
    );

    expect(result.totalProductionCost).toBe(100_000);
    expect(result.netBrandAmount).toBe(3_233_333);
    expect(result.totalAllocatedPercentage).toBe(70);
    expect(result.unallocatedPercentage).toBe(30);
    expect(result.totalAllocatedAmount).toBe(2_263_333);
    expect(result.unallocatedAmount).toBe(970_000);
    expect(result.totalDistributedAmount).toBe(2_363_333);

    expect(
      result.memberResults.map((m) => ({
        name: m.name,
        percentage: m.percentage,
        feeFromPercentage: m.feeFromPercentage,
        productionCost: m.productionCost,
        amount: m.amount,
      }))
    ).toEqual([
      {
        name: "Salman",
        percentage: 16.66,
        feeFromPercentage: 538_889,
        productionCost: 0,
        amount: 538_889,
      },
      {
        name: "Juan",
        percentage: 26.67,
        feeFromPercentage: 862_222,
        productionCost: 0,
        amount: 862_222,
      },
      {
        name: "Aqza",
        percentage: 26.67,
        feeFromPercentage: 862_222,
        productionCost: 100_000,
        amount: 962_222,
      },
    ]);
  });

  it("keeps contribution percentages, fees, and costs completely unchanged when Staff is renamed", () => {
    const beforeRename = calculateContribution(
      15_000_000,
      realPlanMembers,
      realPlanTasks,
      realPlanCosts
    );

    const renamedMembers = realPlanMembers.map((m) =>
      m.id === "m-aqza"
        ? { ...m, name: "Aqsa Pratama (Renamed)" }
        : m.id === "m-juan"
          ? { ...m, name: "Juan Ramadhan" }
          : m
    );

    const afterRename = calculateContribution(
      15_000_000,
      renamedMembers,
      realPlanTasks,
      realPlanCosts
    );

    expect(afterRename.totalProductionCost).toBe(beforeRename.totalProductionCost);
    expect(afterRename.netBrandAmount).toBe(beforeRename.netBrandAmount);
    expect(afterRename.totalAllocatedPercentage).toBe(beforeRename.totalAllocatedPercentage);
    expect(afterRename.totalAllocatedAmount).toBe(beforeRename.totalAllocatedAmount);
    expect(afterRename.unallocatedAmount).toBe(beforeRename.unallocatedAmount);
    expect(afterRename.totalDistributedAmount).toBe(beforeRename.totalDistributedAmount);

    for (let i = 0; i < beforeRename.memberResults.length; i++) {
      const b = beforeRename.memberResults[i]!;
      const a = afterRename.memberResults[i]!;
      expect(a.memberId).toBe(b.memberId);
      expect(a.percentage).toBe(b.percentage);
      expect(a.feeFromPercentage).toBe(b.feeFromPercentage);
      expect(a.productionCost).toBe(b.productionCost);
      expect(a.amount).toBe(b.amount);
      expect(a.breakdown).toEqual(b.breakdown);
    }
    expect(afterRename.memberResults[1]!.name).toBe("Juan Ramadhan");
    expect(afterRename.memberResults[3]!.name).toBe("Aqsa Pratama (Renamed)");
  });

  it("handles duplicate assigneeMemberIds without double-counting and ignores unknown memberIds", () => {
    const result = calculateContribution(
      1_000_000,
      [
        { id: "m-1", name: "Raka" },
        { id: "m-2", name: "Raka" }, // sengaja nama sama, ID berbeda
      ],
      [
        {
          title: "Editing",
          weight: 50,
          isAllTeam: false,
          assigneeMemberIds: ["m-1", "m-1", "m-nonexistent"],
        },
        {
          title: "Shooting",
          weight: 50,
          isAllTeam: false,
          assigneeMemberIds: ["m-2"],
        },
      ]
    );

    expect(result.memberResults[0]).toMatchObject({
      memberId: "m-1",
      percentage: 50,
      feeFromPercentage: 500_000,
    });
    expect(result.memberResults[1]).toMatchObject({
      memberId: "m-2",
      percentage: 50,
      feeFromPercentage: 500_000,
    });
  });

  it("clamps netBrandAmount to 0 when production costs exceed totalAmount", () => {
    const result = calculateContribution(
      500_000,
      [{ id: "m-1", name: "Juan", userId: "u-1" }],
      [{ title: "All", weight: 100, isAllTeam: true, assigneeMemberIds: [] }],
      [{ notes: "Sewa mahal", totalAmount: 800_000, splits: [{ memberId: "m-1", amount: 800_000 }] }]
    );

    expect(result.totalProductionCost).toBe(800_000);
    expect(result.netBrandAmount).toBe(0);
    expect(result.totalAllocatedPercentage).toBe(100);
    expect(result.totalAllocatedAmount).toBe(0);
    expect(result.memberResults[0]).toMatchObject({
      memberId: "m-1",
      name: "Juan",
      percentage: 100,
      feeFromPercentage: 0,
      productionCost: 800_000,
      amount: 800_000,
    });
  });

  it("uses TeamRole-based defaults in DEFAULT_CONTRIBUTION_TASKS with no hardcoded person names", () => {
    for (const task of DEFAULT_CONTRIBUTION_TASKS) {
      expect("defaultPic" in task).toBe(false);
      if (task.defaultTeamRole) {
        expect(["PM", "Scriptwriter", "Editor", "Creator", "Talent"]).toContain(
          task.defaultTeamRole
        );
      }
    }
  });
});
