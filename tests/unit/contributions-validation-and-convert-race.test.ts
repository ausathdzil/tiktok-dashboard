import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Session } from "next-auth";

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockPrisma: {
    user: {
      findMany: vi.fn(),
    },
    staff: {
      findMany: vi.fn(),
    },
    teamRole: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    brand: {
      findUnique: vi.fn(),
    },
    brief: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    campaign: {
      create: vi.fn(),
    },
    contributionPlan: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    contributionPlanMember: {
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    contributionTask: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    contributionProductionCost: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));

import { POST as contributionsPost } from "@/app/api/inhouse/contributions/route";
import { PUT as contributionByIdPut } from "@/app/api/inhouse/contributions/[id]/route";
import { POST as briefConvertPost } from "@/app/api/briefs/[id]/convert-to-campaign/route";

const STAFF_JUAN_ID = "11111111-1111-4111-8111-111111111111";
const TEAM_ROLE_PM_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_JUAN_ID = "33333333-3333-4333-8333-333333333333";

function editorSession(): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      id: "user-editor-1",
      name: "Editor",
      email: "editor@example.com",
      role: "EDITOR",
    },
  };
}

function jsonReq(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function rawJsonReq(url: string, method: string, body: unknown): NextRequest {
  const req = new NextRequest(url, { method });
  vi.spyOn(req, "json").mockResolvedValue(body);
  return req;
}

interface BriefRecord {
  id: string;
  brandId: string;
  brand: { id: string; name: string; logoUrl: string | null };
  packageId: string | null;
  package: { id: string; name: string } | null;
  campaignName: string | null;
  description: string | null;
  customPrice: number | null;
  startDate: Date | null;
  endDate: Date | null;
  campaignId: string | null;
  status: string;
}

interface CampaignRecord {
  id: string;
  brandId: string;
  brandLogoUrl: string | null;
  campaignName: string;
  packageId: string | null;
  startDate: Date;
  endDate: Date;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PlanRecord {
  id: string;
  campaignId: string | null;
  title: string;
  status: string;
  totalAmount: bigint;
  members: Array<{
    id: string;
    staff: { id: string; name: string };
    teamRole: { id: string; name: string } | null;
  }>;
}

function setupTransactionalBriefStore(initialBrief: BriefRecord | null, options?: {
  barrierCount?: number;
  failPlanCreate?: boolean;
}) {
  const briefs = new Map<string, BriefRecord>();
  if (initialBrief) briefs.set(initialBrief.id, { ...initialBrief });
  const campaigns = new Map<string, CampaignRecord>();
  const contributionPlans = new Map<string, PlanRecord>();

  let campaignSeq = 0;
  let planSeq = 0;

  let barrierArrivals = 0;
  let releaseBarrier: (() => void) | null = null;
  const barrierPromise =
    options?.barrierCount && options.barrierCount > 1
      ? new Promise<void>((resolve) => {
          releaseBarrier = resolve;
        })
      : Promise.resolve();

  let rowLockPromise: Promise<void> = Promise.resolve();
  async function acquireRowLock(): Promise<() => void> {
    let release!: () => void;
    const prev = rowLockPromise;
    rowLockPromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    return release;
  }

  mockPrisma.$transaction.mockImplementation(
    async <T>(fn: (tx: typeof mockPrisma) => Promise<T>): Promise<T> => {
      const stagedCampaigns = new Map<string, CampaignRecord>();
      const stagedPlans = new Map<string, PlanRecord>();
      const staged: {
        briefUpdate: { id: string; campaignId: string; status: string } | null;
      } = { briefUpdate: null };
      const lockHolder: { release?: () => void } = {};

      const tx = {
        staff: {
          findMany: async () => [
            { id: STAFF_JUAN_ID, name: "Juan", userId: "u-1" },
            { id: "44444444-4444-4444-8444-444444444444", name: "Aqza", userId: "u-2" },
          ],
        },
        brief: {
          findUnique: async ({ where }: { where: { id: string } }) => {
            const row = briefs.get(where.id);
            const snapshot = row ? { ...row } : null;
            if (options?.barrierCount && options.barrierCount > 1) {
              barrierArrivals += 1;
              if (barrierArrivals >= options.barrierCount) {
                releaseBarrier?.();
              }
              await barrierPromise;
            }
            return snapshot;
          },
          updateMany: async ({
            where,
            data,
          }: {
            where: { id: string; campaignId: string | null };
            data: { campaignId: string; status: string };
          }) => {
            lockHolder.release = await acquireRowLock();
            const current = briefs.get(where.id);
            if (!current || current.campaignId !== where.campaignId) {
              return { count: 0 };
            }
            staged.briefUpdate = {
              id: where.id,
              campaignId: data.campaignId,
              status: data.status,
            };
            return { count: 1 };
          },
        },
        campaign: {
          create: async ({ data }: { data: Omit<CampaignRecord, "id" | "createdAt" | "updatedAt"> }) => {
            campaignSeq += 1;
            const now = new Date("2026-06-01T00:00:00Z");
            const created: CampaignRecord = {
              id: `camp-${campaignSeq}`,
              ...data,
              createdAt: now,
              updatedAt: now,
            };
            stagedCampaigns.set(created.id, created);
            return created;
          },
        },
        contributionPlan: {
          create: async ({
            data,
          }: {
            data: { campaignId: string | null; title: string; status: string; totalAmount: bigint };
          }) => {
            if (options?.failPlanCreate) {
              throw new Error("Simulated contribution plan failure");
            }
            planSeq += 1;
            const created: PlanRecord = {
              id: `plan-${planSeq}`,
              campaignId: data.campaignId,
              title: data.title,
              status: data.status,
              totalAmount: data.totalAmount,
              members: [],
            };
            stagedPlans.set(created.id, created);
            return created;
          },
        },
        contributionTask: {
          create: async () => ({ id: "task-1" }),
        },
      };

      try {
        const out = await fn(tx as unknown as typeof mockPrisma);
        // Commit staged writes atomically
        for (const [k, v] of stagedCampaigns) campaigns.set(k, v);
        for (const [k, v] of stagedPlans) contributionPlans.set(k, v);
        if (staged.briefUpdate) {
          const b = briefs.get(staged.briefUpdate.id);
          if (b) {
            b.campaignId = staged.briefUpdate.campaignId;
            b.status = staged.briefUpdate.status;
          }
        }
        return out;
      } finally {
        // On throw, stagedCampaigns/stagedPlans/staged.briefUpdate are discarded (rollback)
        lockHolder.release?.();
      }
    }
  );

  return { briefs, campaigns, contributionPlans };
}

describe("Contributions POST/PUT Zod validation (#16, #8)", () => {
  const now = new Date("2026-06-01T00:00:00Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(editorSession());
    mockPrisma.staff.findMany.mockResolvedValue([]);
    mockPrisma.teamRole.findMany.mockResolvedValue([]);
    mockPrisma.teamRole.count.mockResolvedValue(0);
    mockPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma)
    );
    mockPrisma.contributionPlan.create.mockResolvedValue({
      id: "cp-1",
      campaignId: null,
      title: "Plan A",
      brandId: null,
      totalAmount: BigInt(1000000),
      objective: null,
      planType: null,
      howTo: null,
      notes: null,
      date: now,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });
    mockPrisma.contributionPlan.findUniqueOrThrow.mockResolvedValue({
      id: "cp-1",
      campaignId: null,
      title: "Plan A",
      brandId: null,
      brand: null,
      totalAmount: BigInt(1000000),
      objective: null,
      planType: null,
      howTo: null,
      notes: null,
      date: now,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
      members: [],
      tasks: [],
      productionCosts: [],
    });
    mockPrisma.contributionTask.create.mockResolvedValue({ id: "t-1" });
    mockPrisma.contributionPlanMember.create.mockResolvedValue({ id: MEMBER_JUAN_ID });
    mockPrisma.contributionPlanMember.update.mockResolvedValue({ id: MEMBER_JUAN_ID });
    mockPrisma.contributionProductionCost.create.mockResolvedValue({ id: "pc-1" });
  });

  describe("POST /api/inhouse/contributions", () => {
    it("accepts minimal payload { title: 'Plan A' } with defaults", async () => {
      const res = await contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
        })
      );
      expect(res.status).toBe(201);
      expect(mockPrisma.contributionPlan.create).toHaveBeenCalledTimes(1);
    });

    it("rejects negative totalAmount with 400 and details", async () => {
      const res = await contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          totalAmount: -500,
        })
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(body.details.length).toBeGreaterThan(0);
      expect(mockPrisma.contributionPlan.create).not.toHaveBeenCalled();
    });

    it("rejects non-numeric, float, and NaN totalAmount with 400 and details", async () => {
      for (const invalidAmount of ["abc", "", "12.5", 12.5, true]) {
        const res = await contributionsPost(
          jsonReq("http://localhost/api/inhouse/contributions", "POST", {
            title: "Plan A",
            totalAmount: invalidAmount,
          })
        );
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(Array.isArray(body.details)).toBe(true);
      }

      const nanRes = await contributionsPost(
        rawJsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          totalAmount: Number.NaN,
        })
      );
      expect(nanRes.status).toBe(400);
      expect(mockPrisma.contributionPlan.create).not.toHaveBeenCalled();
    });

    it("rejects invalid task weight (< 0, > 100, NaN) with 400 and details", async () => {
      for (const badWeight of [-1, 101]) {
        const res = await contributionsPost(
          jsonReq("http://localhost/api/inhouse/contributions", "POST", {
            title: "Plan A",
            customTasks: [{ title: "Task 1", weight: badWeight }],
          })
        );
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(Array.isArray(body.details)).toBe(true);
      }

      const nanRes = await contributionsPost(
        rawJsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          customTasks: [{ title: "Task 1", weight: Number.NaN }],
        })
      );
      expect(nanRes.status).toBe(400);
      expect(mockPrisma.contributionPlan.create).not.toHaveBeenCalled();
    });

    it("rejects non-array customMembers and customTasks with 400 and details", async () => {
      const membersRes = await contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          customMembers: "Juan",
        })
      );
      expect(membersRes.status).toBe(400);
      expect(Array.isArray((await membersRes.json()).details)).toBe(true);

      const tasksRes = await contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          customTasks: { title: "Task" },
        })
      );
      expect(tasksRes.status).toBe(400);
      expect(Array.isArray((await tasksRes.json()).details)).toBe(true);
      expect(mockPrisma.contributionPlan.create).not.toHaveBeenCalled();
    });

    it("rejects invalid date string with 400 and details", async () => {
      const res = await contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", {
          title: "Plan A",
          date: "not-a-date",
        })
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(mockPrisma.contributionPlan.create).not.toHaveBeenCalled();
    });
  });

  describe("PUT /api/inhouse/contributions/[id]", () => {
    const planId = "cp-1";
    const existingPlan = {
      id: planId,
      campaignId: null,
      title: "Existing Plan",
      brandId: null,
      totalAmount: BigInt(1000000),
      objective: null,
      planType: null,
      howTo: null,
      notes: null,
      date: now,
      status: "ACTIVE",
      brand: null,
      members: [
        {
          id: MEMBER_JUAN_ID,
          planId,
          staffId: STAFF_JUAN_ID,
          userId: null,
          teamRoleId: TEAM_ROLE_PM_ID,
          staff: { id: STAFF_JUAN_ID, name: "Juan", type: "INTERNAL", isActive: true, userId: null },
          teamRole: { id: TEAM_ROLE_PM_ID, name: "PM", isActive: true },
        },
      ],
      tasks: [
        {
          id: "t-1",
          planId,
          orderNumber: 1,
          title: "Editing",
          weight: 50,
          details: "",
          isAllTeam: false,
          taskAssignees: [{ memberId: MEMBER_JUAN_ID }],
          notes: "",
        },
      ],
      productionCosts: [],
      createdAt: now,
      updatedAt: now,
    };

    beforeEach(() => {
      mockPrisma.contributionPlan.findUnique.mockResolvedValue(existingPlan);
      mockPrisma.staff.findMany.mockResolvedValue([
        { id: STAFF_JUAN_ID, name: "Juan", userId: null, isActive: true },
      ]);
      mockPrisma.teamRole.findMany.mockResolvedValue([
        { id: TEAM_ROLE_PM_ID, name: "PM", isActive: true },
      ]);
      mockPrisma.teamRole.count.mockResolvedValue(1);
    });

    it("rejects negative totalAmount with 400 and details", async () => {
      const res = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          totalAmount: -1,
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects invalid status with 400 and details", async () => {
      const res = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          status: "DELETED",
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects negative productionCosts[].splits[].amount with 400 and details", async () => {
      const res = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          productionCosts: [
            {
              notes: "Props",
              splits: [{ memberId: MEMBER_JUAN_ID, amount: -25000 }],
            },
          ],
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects invalid tasks[].weight with 400 and details", async () => {
      const res = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          tasks: [{ title: "Shoot", weight: 150 }],
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details)).toBe(true);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects unknown assigneeMemberIds or duplicate staffId with 400 (#8)", async () => {
      const dupRes = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          members: [
            { id: MEMBER_JUAN_ID, staffId: STAFF_JUAN_ID, teamRoleId: TEAM_ROLE_PM_ID },
            { staffId: STAFF_JUAN_ID, teamRoleId: null },
          ],
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(dupRes.status).toBe(400);

      const unknownAssigneeRes = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          tasks: [
            {
              orderNumber: 1,
              title: "Editing",
              weight: 20,
              isAllTeam: false,
              assigneeMemberIds: ["non-member-id"],
            },
          ],
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(unknownAssigneeRes.status).toBe(400);
    });

    it("accepts valid FK-based PUT payload and runs transactional update with relational assignees & splits", async () => {
      const res = await contributionByIdPut(
        jsonReq(`http://localhost/api/inhouse/contributions/${planId}`, "PUT", {
          title: "Updated Plan",
          totalAmount: 2500000,
          status: "DRAFT",
          date: "2026-06-15",
          members: [
            { id: MEMBER_JUAN_ID, staffId: STAFF_JUAN_ID, teamRoleId: TEAM_ROLE_PM_ID },
          ],
          tasks: [
            {
              orderNumber: 1,
              title: "Shoot",
              weight: 100,
              isAllTeam: false,
              assigneeMemberIds: [MEMBER_JUAN_ID],
            },
          ],
          productionCosts: [
            {
              notes: "Transport",
              splits: [
                { memberId: MEMBER_JUAN_ID, amount: 50000, notes: "Bensin" },
                { memberId: null, amount: 100000, notes: "Vendor Sewa" },
              ],
            },
          ],
        }),
        { params: Promise.resolve({ id: planId }) }
      );
      expect(res.status).toBe(200);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.contributionPlan.update).toHaveBeenCalledTimes(1);
      expect(mockPrisma.contributionTask.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            taskAssignees: { create: [{ memberId: MEMBER_JUAN_ID }] },
          }),
        })
      );
      expect(mockPrisma.contributionProductionCost.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            totalAmount: BigInt(150000),
            costSplits: {
              create: [
                { memberId: MEMBER_JUAN_ID, amount: BigInt(50000), notes: "Bensin" },
                { memberId: null, amount: BigInt(100000), notes: "Vendor Sewa" },
              ],
            },
          }),
        })
      );
    });
  });
});

describe("Brief convert-to-campaign concurrency & atomicity (TC-13b, #16)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(editorSession());
  });

  function makeBrief(overrides?: Partial<BriefRecord>): BriefRecord {
    return {
      id: "brief-1",
      brandId: "11111111-1111-4111-8111-111111111111",
      brand: {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Brand X",
        logoUrl: null,
      },
      packageId: null,
      package: null,
      campaignName: "Ramadan Campaign",
      description: "3 videos",
      customPrice: 15000000,
      startDate: new Date("2026-06-01T00:00:00Z"),
      endDate: new Date("2026-06-30T00:00:00Z"),
      campaignId: null,
      status: "CONFIRMED",
      ...overrides,
    };
  }

  it("allows only 1 of 3 parallel convert-to-campaign requests to succeed with 0 orphan campaigns", async () => {
    const store = setupTransactionalBriefStore(makeBrief(), { barrierCount: 3 });

    const responses = await Promise.all([
      briefConvertPost(
        new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: "brief-1" }) }
      ),
      briefConvertPost(
        new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: "brief-1" }) }
      ),
      briefConvertPost(
        new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: "brief-1" }) }
      ),
    ]);

    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409, 409]);

    const finalBrief = store.briefs.get("brief-1");
    expect(finalBrief?.campaignId).toBeTruthy();
    expect(finalBrief?.status).toBe("ACTIVE");

    expect(store.campaigns.size).toBe(1);
    const [onlyCampaign] = Array.from(store.campaigns.values());
    expect(onlyCampaign?.id).toBe(finalBrief?.campaignId);

    const orphanCampaigns = Array.from(store.campaigns.values()).filter(
      (c) => c.id !== finalBrief?.campaignId
    );
    expect(orphanCampaigns).toHaveLength(0);

    expect(store.contributionPlans.size).toBe(1);
    const [onlyPlan] = Array.from(store.contributionPlans.values());
    expect(onlyPlan?.campaignId).toBe(onlyCampaign?.id);
    expect(onlyPlan?.status).toBe("DRAFT");
  });

  it("rolls back campaign creation if contribution plan creation fails inside the transaction", async () => {
    const store = setupTransactionalBriefStore(makeBrief(), { failPlanCreate: true });

    const res = await briefConvertPost(
      new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(500);
    expect(store.campaigns.size).toBe(0);
    expect(store.contributionPlans.size).toBe(0);
    expect(store.briefs.get("brief-1")?.campaignId).toBeNull();
  });

  it("returns 400 when brief is missing campaignName, startDate, or endDate", async () => {
    const store = setupTransactionalBriefStore(
      makeBrief({ campaignName: null, startDate: null, endDate: null })
    );

    const res = await briefConvertPost(
      new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(400);
    expect(store.campaigns.size).toBe(0);
    expect(store.contributionPlans.size).toBe(0);
  });

  it("returns 409 with campaignId if brief is already linked to a campaign", async () => {
    setupTransactionalBriefStore(makeBrief({ campaignId: "existing-camp-1" }));

    const res = await briefConvertPost(
      new NextRequest("http://localhost/api/briefs/brief-1/convert-to-campaign", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ campaignId: "existing-camp-1" });
  });
});
