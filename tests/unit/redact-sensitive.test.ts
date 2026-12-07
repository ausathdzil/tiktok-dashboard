import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Role } from "@prisma/client";
import type { Session } from "next-auth";

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockPrisma: {
    brief: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    campaign: {
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    contributionPlan: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));

import { GET as briefsGet } from "@/app/api/briefs/route";
import { GET as briefByIdGet, DELETE as briefByIdDelete } from "@/app/api/briefs/[id]/route";
import {
  GET as campaignByIdGet,
  DELETE as campaignByIdDelete,
} from "@/app/api/campaigns/[id]/route";
import { GET as contributionsGet } from "@/app/api/inhouse/contributions/route";
import {
  GET as contributionByIdGet,
  DELETE as contributionByIdDelete,
} from "@/app/api/inhouse/contributions/[id]/route";
import {
  redactBrief,
  redactCampaignContributionPlan,
  redactContributionCalculation,
  redactContributionPlan,
} from "@/lib/redact";

function makeSession(role: Role): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      id: `user-${role.toLowerCase()}`,
      name: `Test ${role}`,
      email: `${role.toLowerCase()}@example.com`,
      role,
    },
  };
}

const now = new Date("2026-12-07T00:00:00Z");

describe("redact helpers (#15)", () => {
  it("strips customPrice and internalNotes from brief for VIEWER or missing role, keeps for ADMIN/EDITOR", () => {
    const brief = {
      id: "b1",
      brandName: "Acme",
      customPrice: 7_500_000,
      internalNotes: "Margin 40%, jangan bilang klien",
      brandNotes: "Kirim revisi Jumat",
    };

    const forViewer = redactBrief(brief, "VIEWER");
    expect("customPrice" in forViewer).toBe(false);
    expect("internalNotes" in forViewer).toBe(false);
    expect(forViewer.brandName).toBe("Acme");
    expect(forViewer.brandNotes).toBe("Kirim revisi Jumat");

    const forNull = redactBrief(brief, null);
    expect("customPrice" in forNull).toBe(false);
    expect("internalNotes" in forNull).toBe(false);

    expect(redactBrief(brief, "EDITOR")).toEqual(brief);
    expect(redactBrief(brief, "ADMIN")).toEqual(brief);
  });

  it("strips totalAmount from campaign contributionPlan for VIEWER", () => {
    const plan = { id: "cp1", title: "Plan A", status: "ACTIVE", totalAmount: 5_000_000 };
    const forViewer = redactCampaignContributionPlan(plan, "VIEWER");
    expect(forViewer).toEqual({ id: "cp1", title: "Plan A", status: "ACTIVE" });
    expect("totalAmount" in forViewer!).toBe(false);

    expect(redactCampaignContributionPlan(plan, "ADMIN")).toEqual(plan);
    expect(redactCampaignContributionPlan(plan, "EDITOR")).toEqual(plan);
    expect(redactCampaignContributionPlan(null, "VIEWER")).toBeNull();
  });

  it("strips totalAmount & productionCosts from contribution plan and Rupiah amounts from calculation for VIEWER", () => {
    const plan = {
      id: "cp1",
      title: "Plan A",
      totalAmount: 5_000_000,
      productionCosts: [
        {
          id: "pc1",
          notes: "Sewa kamera",
          totalAmount: 500_000,
          splits: [{ memberName: "Juan", amount: 500_000 }],
        },
      ],
      members: [{ id: "m1", name: "Juan" }],
    };

    const safePlan = redactContributionPlan(plan, "VIEWER");
    expect("totalAmount" in safePlan).toBe(false);
    expect("productionCosts" in safePlan).toBe(false);
    expect(safePlan.members).toEqual(plan.members);
    expect(redactContributionPlan(plan, "EDITOR")).toEqual(plan);

    const calc = {
      totalAmount: 5_000_000,
      totalProductionCost: 500_000,
      netBrandAmount: 4_500_000,
      totalAllocatedPercentage: 100,
      totalAllocatedAmount: 4_500_000,
      unallocatedPercentage: 0,
      unallocatedAmount: 0,
      totalDistributedAmount: 5_000_000,
      memberResults: [
        {
          memberId: "m1",
          staffId: "s1",
          name: "Juan",
          userId: "u1",
          teamRoleId: null,
          teamRoleName: null,
          percentage: 100,
          feeFromPercentage: 4_500_000,
          productionCost: 500_000,
          amount: 5_000_000,
          breakdown: [{ taskTitle: "Shooting", taskWeight: 100, shareWeight: 100 }],
        },
      ],
    };

    const safeCalc = redactContributionCalculation(calc, "VIEWER");
    expect(safeCalc).toEqual({
      totalAllocatedPercentage: 100,
      unallocatedPercentage: 0,
      memberResults: [
        {
          memberId: "m1",
          staffId: "s1",
          name: "Juan",
          userId: "u1",
          teamRoleId: null,
          teamRoleName: null,
          percentage: 100,
          breakdown: [{ taskTitle: "Shooting", taskWeight: 100, shareWeight: 100 }],
        },
      ],
    });
    expect("totalAmount" in safeCalc).toBe(false);
    expect("netBrandAmount" in safeCalc).toBe(false);
    expect("totalProductionCost" in safeCalc).toBe(false);
    expect("amount" in safeCalc.memberResults[0]!).toBe(false);
    expect(redactContributionCalculation(calc, "ADMIN")).toEqual(calc);
  });
});

describe("API sensitive data redaction (#15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => unknown) =>
      fn(mockPrisma)
    );
  });

  const sampleBriefRow = {
    id: "b-1",
    brandId: "brand-1",
    brandName: "Acme",
    brand: { id: "brand-1", name: "Acme", logoUrl: null, isActive: true },
    brandContactId: null,
    brandContact: null,
    contact: null,
    leadSourceId: null,
    source: "TikTok DM",
    leadSource: null,
    packageId: null,
    packageType: "Custom",
    package: null,
    status: "NEGOTIATING",
    campaignName: "Ramadan",
    description: "Desc",
    customPrice: 12_000_000,
    deliverables: "2 video",
    viewsGuarantee: 50_000,
    requirements: null,
    assignedTo: "Salman",
    assignees: [],
    internalNotes: "Rahasia harga floor 10jt",
    brandNotes: "Publik catatan brand",
    campaignId: null,
    campaign: null,
    inquiryDate: now,
    startDate: now,
    endDate: now,
    createdAt: now,
    updatedAt: now,
  };

  it("GET /api/briefs redacts customPrice & internalNotes for VIEWER, preserves for ADMIN/EDITOR", async () => {
    mockPrisma.brief.findMany.mockResolvedValue([sampleBriefRow]);

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    const viewerRes = await briefsGet(new NextRequest("http://localhost/api/briefs"));
    expect(viewerRes.status).toBe(200);
    const viewerJson = await viewerRes.json();
    expect("customPrice" in viewerJson.briefs[0]).toBe(false);
    expect("internalNotes" in viewerJson.briefs[0]).toBe(false);
    expect(viewerJson.briefs[0].brandNotes).toBe("Publik catatan brand");

    for (const role of ["ADMIN", "EDITOR"] as const) {
      mockAuth.mockResolvedValue(makeSession(role));
      const res = await briefsGet(new NextRequest("http://localhost/api/briefs"));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.briefs[0].customPrice).toBe(12_000_000);
      expect(json.briefs[0].internalNotes).toBe("Rahasia harga floor 10jt");
    }
  });

  it("GET /api/briefs/[id] redacts customPrice & internalNotes for VIEWER, preserves for ADMIN/EDITOR", async () => {
    mockPrisma.brief.findUnique.mockResolvedValue(sampleBriefRow);

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    const viewerRes = await briefByIdGet(new NextRequest("http://localhost/api/briefs/b-1"), {
      params: Promise.resolve({ id: "b-1" }),
    });
    expect(viewerRes.status).toBe(200);
    const viewerJson = await viewerRes.json();
    expect("customPrice" in viewerJson.brief).toBe(false);
    expect("internalNotes" in viewerJson.brief).toBe(false);

    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    const editorRes = await briefByIdGet(new NextRequest("http://localhost/api/briefs/b-1"), {
      params: Promise.resolve({ id: "b-1" }),
    });
    const editorJson = await editorRes.json();
    expect(editorJson.brief.customPrice).toBe(12_000_000);
    expect(editorJson.brief.internalNotes).toBe("Rahasia harga floor 10jt");
  });

  it("GET /api/campaigns/[id] redacts contributionPlan.totalAmount for VIEWER, preserves for ADMIN/EDITOR", async () => {
    mockPrisma.campaign.findUnique.mockResolvedValue({
      id: "c-1",
      brandId: "brand-1",
      brandName: "Acme",
      brandLogoUrl: null,
      brand: { id: "brand-1", name: "Acme", logoUrl: null, isActive: true },
      packageId: null,
      packageType: null,
      package: null,
      campaignName: "Launch",
      startDate: now,
      endDate: now,
      notes: null,
      brief: null,
      videos: [],
      contributionPlan: {
        id: "cp-1",
        title: "Plan Launch",
        status: "ACTIVE",
        totalAmount: BigInt(9_000_000),
        createdAt: now,
      },
      createdAt: now,
      updatedAt: now,
    });

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    const viewerRes = await campaignByIdGet(new NextRequest("http://localhost/api/campaigns/c-1"), {
      params: Promise.resolve({ id: "c-1" }),
    });
    expect(viewerRes.status).toBe(200);
    const viewerJson = await viewerRes.json();
    expect(viewerJson.campaign.contributionPlan.title).toBe("Plan Launch");
    expect("totalAmount" in viewerJson.campaign.contributionPlan).toBe(false);

    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const adminRes = await campaignByIdGet(new NextRequest("http://localhost/api/campaigns/c-1"), {
      params: Promise.resolve({ id: "c-1" }),
    });
    const adminJson = await adminRes.json();
    expect(adminJson.campaign.contributionPlan.totalAmount).toBe(9_000_000);
  });

  it("GET /api/inhouse/contributions & [id] redact financial fields for VIEWER, preserve for ADMIN/EDITOR", async () => {
    const samplePlan = {
      id: "cp-1",
      campaignId: null,
      title: "Plan Ramadan",
      brandId: "brand-1",
      brand: { id: "brand-1", name: "Acme", isActive: true },
      totalAmount: BigInt(10_000_000),
      objective: "Obj",
      planType: "Type A",
      howTo: "How",
      notes: null,
      status: "ACTIVE",
      date: now,
      createdAt: now,
      updatedAt: now,
      members: [
        {
          id: "m-1",
          planId: "cp-1",
          staffId: "s-1",
          userId: "u-1",
          teamRoleId: "tr-1",
          staff: { id: "s-1", name: "Juan", type: "INTERNAL", isActive: true, userId: "u-1" },
          teamRole: { id: "tr-1", name: "Creator", isActive: true },
        },
      ],
      tasks: [
        {
          id: "t-1",
          planId: "cp-1",
          orderNumber: 1,
          title: "Shooting",
          weight: 100,
          details: "",
          isAllTeam: false,
          taskAssignees: [{ memberId: "m-1" }],
          notes: "",
        },
      ],
      productionCosts: [
        {
          id: "pc-1",
          planId: "cp-1",
          notes: "Transport",
          totalAmount: BigInt(1_000_000),
          costSplits: [
            {
              id: "pcs-1",
              memberId: "m-1",
              amount: BigInt(1_000_000),
              notes: "Bensin",
              member: { id: "m-1", staff: { name: "Juan" } },
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ],
    };

    mockPrisma.contributionPlan.findMany.mockResolvedValue([samplePlan]);
    mockPrisma.contributionPlan.findUnique.mockResolvedValue(samplePlan);

    // List as VIEWER
    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    const listRes = await contributionsGet(new NextRequest("http://localhost/api/inhouse/contributions"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect("totalAmount" in listJson.plans[0]).toBe(false);
    expect("productionCosts" in listJson.plans[0]).toBe(false);
    expect(listJson.plans[0].title).toBe("Plan Ramadan");

    // Detail as VIEWER
    const detailRes = await contributionByIdGet(
      new NextRequest("http://localhost/api/inhouse/contributions/cp-1"),
      { params: Promise.resolve({ id: "cp-1" }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect("totalAmount" in detailJson.plan).toBe(false);
    expect("productionCosts" in detailJson.plan).toBe(false);
    expect("netBrandAmount" in detailJson.calculation).toBe(false);
    expect("totalDistributedAmount" in detailJson.calculation).toBe(false);
    expect("amount" in detailJson.calculation.memberResults[0]).toBe(false);
    expect("feeFromPercentage" in detailJson.calculation.memberResults[0]).toBe(false);
    expect(detailJson.calculation.memberResults[0].percentage).toBe(100);

    // Detail as EDITOR (full data regression check)
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    const editorRes = await contributionByIdGet(
      new NextRequest("http://localhost/api/inhouse/contributions/cp-1"),
      { params: Promise.resolve({ id: "cp-1" }) }
    );
    expect(editorRes.status).toBe(200);
    const editorJson = await editorRes.json();
    expect(editorJson.plan.totalAmount).toBe(10_000_000);
    expect(editorJson.plan.productionCosts).toHaveLength(1);
    expect(editorJson.calculation.netBrandAmount).toBe(9_000_000);
    expect(editorJson.calculation.memberResults[0].amount).toBe(10_000_000);
  });

  it("enforces finalized DELETE matrix (#15 Opsi B): ADMIN & EDITOR allowed, VIEWER 403", async () => {
    mockPrisma.brief.delete.mockResolvedValue({});
    mockPrisma.campaign.findUnique.mockResolvedValue({ id: "c-1", brand: { name: "Acme" } });
    mockPrisma.campaign.delete.mockResolvedValue({});
    mockPrisma.contributionPlan.delete.mockResolvedValue({});

    for (const role of ["ADMIN", "EDITOR"] as const) {
      mockAuth.mockResolvedValue(makeSession(role));
      expect(
        (
          await briefByIdDelete(new NextRequest("http://localhost/api/briefs/b-1", { method: "DELETE" }), {
            params: Promise.resolve({ id: "b-1" }),
          })
        ).status
      ).toBe(200);
      expect(
        (
          await campaignByIdDelete(
            new NextRequest("http://localhost/api/campaigns/c-1", { method: "DELETE" }),
            { params: Promise.resolve({ id: "c-1" }) }
          )
        ).status
      ).toBe(200);
      expect(
        (
          await contributionByIdDelete(
            new NextRequest("http://localhost/api/inhouse/contributions/cp-1", { method: "DELETE" }),
            { params: Promise.resolve({ id: "cp-1" }) }
          )
        ).status
      ).toBe(200);
    }

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    expect(
      (
        await briefByIdDelete(new NextRequest("http://localhost/api/briefs/b-1", { method: "DELETE" }), {
          params: Promise.resolve({ id: "b-1" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await campaignByIdDelete(
          new NextRequest("http://localhost/api/campaigns/c-1", { method: "DELETE" }),
          { params: Promise.resolve({ id: "c-1" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await contributionByIdDelete(
          new NextRequest("http://localhost/api/inhouse/contributions/cp-1", { method: "DELETE" }),
          { params: Promise.resolve({ id: "cp-1" }) }
        )
      ).status
    ).toBe(403);
  });
});
