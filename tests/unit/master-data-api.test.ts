import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Role } from "@prisma/client";
import type { Session } from "next-auth";

const { mockAuth, mockPrisma, mockCreateDraftPlan } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockPrisma: {
    brand: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    brandContact: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    staff: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    package: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    leadSource: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    teamRole: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    brief: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    briefAssignee: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    campaign: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    contributionPlan: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  mockCreateDraftPlan: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/contribution-server", () => ({
  createDraftContributionPlanForCampaign: mockCreateDraftPlan,
}));

import { GET as brandsGet, POST as brandsPost } from "@/app/api/master/brands/route";
import {
  PATCH as brandPatch,
  DELETE as brandDelete,
} from "@/app/api/master/brands/[id]/route";
import {
  GET as contactsGet,
  POST as contactsPost,
} from "@/app/api/master/brands/[id]/contacts/route";
import { GET as staffGet, POST as staffPost } from "@/app/api/master/staff/route";
import { DELETE as staffDelete } from "@/app/api/master/staff/[id]/route";
import { GET as packagesGet, POST as packagesPost } from "@/app/api/master/packages/route";
import { DELETE as packageDelete } from "@/app/api/master/packages/[id]/route";
import {
  GET as leadSourcesGet,
  POST as leadSourcesPost,
} from "@/app/api/master/lead-sources/route";
import {
  GET as teamRolesGet,
  POST as teamRolesPost,
} from "@/app/api/master/team-roles/route";
import { GET as briefsGet, POST as briefsPost } from "@/app/api/briefs/route";
import { POST as convertBriefPost } from "@/app/api/briefs/[id]/convert-to-campaign/route";
import { GET as campaignsGet, POST as campaignsPost } from "@/app/api/campaigns/route";
import { POST as contributionsPost } from "@/app/api/inhouse/contributions/route";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";
const UUID_5 = "55555555-5555-4555-8555-555555555555";

function makeSession(role: Role): Session {
  return {
    user: { id: UUID_1, name: `Test ${role}`, email: `${role.toLowerCase()}@test.com`, role },
    expires: new Date(Date.now() + 3600_000).toISOString(),
  };
}

function jsonReq(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const now = new Date("2026-12-06T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => unknown) =>
    fn(mockPrisma)
  );
  mockPrisma.user.findMany.mockResolvedValue([]);
});

describe("Master Data API (#6) — RBAC, 409 conflict, soft-delete & BigInt", () => {
  it("blocks unauthenticated requests with 401 and VIEWER writes/deletes with 403", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await brandsGet(new NextRequest("http://localhost/api/master/brands"))).status).toBe(401);

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    mockPrisma.brand.findMany.mockResolvedValue([]);
    expect((await brandsGet(new NextRequest("http://localhost/api/master/brands"))).status).toBe(200);
    expect(
      (await brandsPost(jsonReq("http://localhost/api/master/brands", "POST", { name: "Acme" })))
        .status
    ).toBe(403);
    expect(
      (
        await brandDelete(new NextRequest(`http://localhost/api/master/brands/${UUID_1}`, { method: "DELETE" }), {
          params: Promise.resolve({ id: UUID_1 }),
        })
      ).status
    ).toBe(403);

    // EDITOR can write, cannot delete
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    expect(
      (
        await brandDelete(new NextRequest(`http://localhost/api/master/brands/${UUID_1}`, { method: "DELETE" }), {
          params: Promise.resolve({ id: UUID_1 }),
        })
      ).status
    ).toBe(403);
  });

  it("rejects duplicate normalized names with 409 Conflict across master entities", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    mockPrisma.brand.findUnique.mockResolvedValueOnce({ id: UUID_1, name: "Kopi Kenangan" });
    const brandRes = await brandsPost(
      jsonReq("http://localhost/api/master/brands", "POST", { name: "  kopi   kenangan  " })
    );
    expect(brandRes.status).toBe(409);

    mockPrisma.staff.findUnique.mockResolvedValueOnce({ id: UUID_2, name: "Salman" });
    const staffRes = await staffPost(
      jsonReq("http://localhost/api/master/staff", "POST", { name: "SALMAN" })
    );
    expect(staffRes.status).toBe(409);

    mockPrisma.leadSource.findUnique.mockResolvedValueOnce({ id: UUID_3, name: "TikTok DM" });
    const lsRes = await leadSourcesPost(
      jsonReq("http://localhost/api/master/lead-sources", "POST", { name: "tiktok  dm" })
    );
    expect(lsRes.status).toBe(409);

    mockPrisma.teamRole.findUnique.mockResolvedValueOnce({ id: UUID_4, name: "Editor" });
    const trRes = await teamRolesPost(
      jsonReq("http://localhost/api/master/team-roles", "POST", { name: " editor " })
    );
    expect(trRes.status).toBe(409);
  });

  it("supports ?q= and ?active= filters on GET endpoints", async () => {
    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    mockPrisma.leadSource.findMany.mockResolvedValue([]);
    mockPrisma.teamRole.findMany.mockResolvedValue([]);
    mockPrisma.staff.findMany.mockResolvedValue([]);

    await leadSourcesGet(new NextRequest("http://localhost/api/master/lead-sources?q=tiktok&active=true"));
    expect(mockPrisma.leadSource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true, OR: expect.any(Array) }),
      })
    );

    await staffGet(new NextRequest("http://localhost/api/master/staff?active=false&type=EXTERNAL"));
    expect(mockPrisma.staff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: false, type: "EXTERNAL" }),
      })
    );

    await teamRolesGet(new NextRequest("http://localhost/api/master/team-roles?q=pm"));
    expect(mockPrisma.teamRole.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: expect.any(Array) }),
      })
    );
  });

  it("serializes Package.basePrice BigInt safely to number on GET and POST", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    mockPrisma.package.findMany.mockResolvedValue([
      {
        id: UUID_1,
        name: "Mapres",
        normalizedName: "mapres",
        basePrice: BigInt(1500000),
        defaultDeliverables: "2 video",
        defaultViewsGuarantee: 50000,
        description: null,
        isActive: true,
        _count: { briefs: 2, campaigns: 1 },
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const getRes = await packagesGet(new NextRequest("http://localhost/api/master/packages"));
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.items[0].basePrice).toBe(1500000);
    expect(getBody.items[0].referenceCount).toBe(3);

    mockPrisma.package.findUnique.mockResolvedValue(null);
    mockPrisma.package.create.mockResolvedValue({
      id: UUID_2,
      name: "Super Bundle",
      normalizedName: "super bundle",
      basePrice: BigInt(3500000),
      defaultDeliverables: null,
      defaultViewsGuarantee: null,
      description: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const postRes = await packagesPost(
      jsonReq("http://localhost/api/master/packages", "POST", {
        name: "Super Bundle",
        basePrice: 3500000,
      })
    );
    expect(postRes.status).toBe(201);
    const postBody = await postRes.json();
    expect(postBody.item.basePrice).toBe(3500000);
  });

  it("soft-deletes referenced master rows and hard-deletes unreferenced ones", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));

    // Referenced Brand -> soft delete (without double-counting contact briefs)
    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Kopi Kenangan",
      _count: { briefs: 2, campaigns: 1, contributionPlans: 0 },
    });
    mockPrisma.brand.update.mockResolvedValueOnce({
      id: UUID_1,
      name: "Kopi Kenangan",
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const softRes = await brandDelete(
      new NextRequest(`http://localhost/api/master/brands/${UUID_1}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    const softBody = await softRes.json();
    expect(softRes.status).toBe(200);
    expect(softBody.softDeleted).toBe(true);
    expect(softBody.referenceCount).toBe(3);
    expect(mockPrisma.brand.delete).not.toHaveBeenCalled();

    // Unreferenced Package -> hard delete
    mockPrisma.package.findUnique.mockResolvedValueOnce({
      id: UUID_2,
      name: "Unused Pkg",
      _count: { briefs: 0, campaigns: 0 },
    });
    mockPrisma.package.delete.mockResolvedValueOnce({ id: UUID_2 });

    const hardRes = await packageDelete(
      new NextRequest(`http://localhost/api/master/packages/${UUID_2}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: UUID_2 }) }
    );
    const hardBody = await hardRes.json();
    expect(hardRes.status).toBe(200);
    expect(hardBody.softDeleted).toBe(false);
    expect(hardBody.referenceCount).toBe(0);
    expect(mockPrisma.package.delete).toHaveBeenCalledWith({ where: { id: UUID_2 } });

    // Staff linked to User -> always soft delete to keep 1:1 User-Staff intact
    mockPrisma.staff.findUnique.mockResolvedValueOnce({
      id: UUID_3,
      name: "Salman",
      userId: UUID_4,
      _count: { briefAssignments: 0, contributionMembers: 0 },
    });
    mockPrisma.staff.update.mockResolvedValueOnce({
      id: UUID_3,
      name: "Salman",
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });
    const staffSoftRes = await staffDelete(
      new NextRequest(`http://localhost/api/master/staff/${UUID_3}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: UUID_3 }) }
    );
    const staffSoftBody = await staffSoftRes.json();
    expect(staffSoftBody.softDeleted).toBe(true);
    expect(mockPrisma.staff.delete).not.toHaveBeenCalled();
  });

  it("falls back to soft-delete when DELETE hits P2003 race condition", async () => {
    const { Prisma } = await import("@prisma/client");
    mockAuth.mockResolvedValue(makeSession("ADMIN"));

    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Race Brand",
      _count: { briefs: 0, campaigns: 0, contributionPlans: 0 },
    });
    mockPrisma.brand.delete.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("FK constraint", {
        code: "P2003",
        clientVersion: "6.19.3",
      })
    );
    mockPrisma.brand.update.mockResolvedValueOnce({
      id: UUID_1,
      name: "Race Brand",
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const res = await brandDelete(
      new NextRequest(`http://localhost/api/master/brands/${UUID_1}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.softDeleted).toBe(true);
    expect(mockPrisma.brand.update).toHaveBeenCalledWith({
      where: { id: UUID_1 },
      data: { isActive: false },
    });
  });

  it("treats empty string basePrice as null (not 0) and rejects malformed logoUrl", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    mockPrisma.package.findUnique.mockResolvedValueOnce(null);
    mockPrisma.package.create.mockResolvedValueOnce({
      id: UUID_1,
      name: "Flexible Pkg",
      normalizedName: "flexible pkg",
      basePrice: null,
      defaultDeliverables: null,
      defaultViewsGuarantee: null,
      description: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const pkgRes = await packagesPost(
      jsonReq("http://localhost/api/master/packages", "POST", {
        name: "Flexible Pkg",
        basePrice: "",
        defaultViewsGuarantee: "",
      })
    );
    expect(pkgRes.status).toBe(201);
    expect(mockPrisma.package.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          basePrice: null,
          defaultViewsGuarantee: null,
        }),
      })
    );

    const badUrlRes = await brandsPost(
      jsonReq("http://localhost/api/master/brands", "POST", {
        name: "Bad URL Brand",
        logoUrl: "https://",
      })
    );
    expect(badUrlRes.status).toBe(400);
  });

  it("supports brand contacts listing and primary switching", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    mockPrisma.brand.findUnique.mockResolvedValue({ id: UUID_1, name: "Wardah" });
    mockPrisma.brandContact.findMany.mockResolvedValue([]);

    const listRes = await contactsGet(
      new NextRequest(`http://localhost/api/master/brands/${UUID_1}/contacts?active=true`),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    expect(listRes.status).toBe(200);

    mockPrisma.brandContact.findUnique.mockResolvedValue(null);
    mockPrisma.brandContact.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.brandContact.create.mockResolvedValue({
      id: UUID_2,
      brandId: UUID_1,
      name: "Budi",
      normalizedName: "budi",
      position: "Brand Manager",
      phone: "08123",
      email: "budi@wardah.id",
      isPrimary: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const createRes = await contactsPost(
      jsonReq(`http://localhost/api/master/brands/${UUID_1}/contacts`, "POST", {
        name: "Budi",
        position: "Brand Manager",
        phone: "08123",
        email: "budi@wardah.id",
        isPrimary: true,
      }),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    expect(createRes.status).toBe(201);
    expect(mockPrisma.brandContact.updateMany).toHaveBeenCalledWith({
      where: { brandId: UUID_1, isPrimary: true },
      data: { isPrimary: false },
    });
  });

  it("returns 409 when PATCH renames a brand to an existing normalized name", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    mockPrisma.brand.findUnique
      .mockResolvedValueOnce({ id: UUID_1, normalizedName: "old brand" })
      .mockResolvedValueOnce({ id: UUID_2, name: "Existing Brand" });

    const res = await brandPatch(
      jsonReq(`http://localhost/api/master/brands/${UUID_1}`, "PATCH", {
        name: "  existing   brand ",
      }),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    expect(res.status).toBe(409);
  });
});

describe("Master Data FK Switch (#7) — Active validation, dual-write & rename reflection", () => {
  it("rejects non-existent or inactive master IDs on POST /api/briefs with 400", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    // Non-existent brand
    mockPrisma.brand.findUnique.mockResolvedValueOnce(null);
    const missingRes = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: UUID_1,
        inquiryDate: "2026-12-06",
      })
    );
    expect(missingRes.status).toBe(400);

    // Inactive brand
    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Old Brand",
      logoUrl: null,
      isActive: false,
    });
    const inactiveRes = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: UUID_1,
        inquiryDate: "2026-12-06",
      })
    );
    expect(inactiveRes.status).toBe(400);

    // Active brand + inactive staff
    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Active Brand",
      logoUrl: null,
      isActive: true,
    });
    mockPrisma.staff.findMany.mockResolvedValueOnce([
      { id: UUID_2, name: "Ex Staff", isActive: false },
    ]);
    const inactiveStaffRes = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: UUID_1,
        inquiryDate: "2026-12-06",
        staffIds: [UUID_2],
      })
    );
    expect(inactiveStaffRes.status).toBe(400);
  });

  it("dual-writes legacy strings and creates BriefAssignee rows on POST /api/briefs", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Kopi Kenangan",
      logoUrl: "https://example.com/logo.png",
      isActive: true,
    });
    mockPrisma.brandContact.findUnique.mockResolvedValueOnce({
      id: UUID_2,
      brandId: UUID_1,
      name: "Budi",
      position: "PM",
      phone: "08123",
      email: null,
      isActive: true,
    });
    mockPrisma.leadSource.findUnique.mockResolvedValueOnce({
      id: UUID_3,
      name: "TikTok DM",
      isActive: true,
    });
    mockPrisma.package.findUnique.mockResolvedValueOnce({
      id: UUID_4,
      name: "Mapres",
      isActive: true,
    });
    mockPrisma.staff.findMany.mockResolvedValueOnce([
      { id: UUID_5, name: "Salman", isActive: true },
    ]);
    mockPrisma.brief.create.mockResolvedValueOnce({
      id: UUID_1,
      brandId: UUID_1,
      brandName: "Kopi Kenangan",
      brandContactId: UUID_2,
      brandContact: "Budi (PM) - 08123",
      leadSourceId: UUID_3,
      source: "TikTok DM",
      packageId: UUID_4,
      packageType: "Mapres",
      assignedTo: "Salman",
      inquiryDate: now,
      startDate: null,
      endDate: null,
      status: "INQUIRY",
      createdAt: now,
      updatedAt: now,
    });

    const res = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: UUID_1,
        brandContactId: UUID_2,
        leadSourceId: UUID_3,
        packageId: UUID_4,
        staffIds: [UUID_5],
        inquiryDate: "2026-12-06",
      })
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.brief.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          brandId: UUID_1,
          brandName: "Kopi Kenangan",
          brandContactId: UUID_2,
          brandContact: "Budi (PM) - 08123",
          leadSourceId: UUID_3,
          source: "TikTok DM",
          packageId: UUID_4,
          packageType: "Mapres",
          assignedTo: "Salman",
          assignees: { create: [{ staffId: UUID_5 }] },
        }),
      })
    );
  });

  it("reflects renamed master brand/package/staff immediately in GET /api/briefs & GET /api/campaigns", async () => {
    mockAuth.mockResolvedValue(makeSession("VIEWER"));

    mockPrisma.brief.findMany.mockResolvedValueOnce([
      {
        id: UUID_1,
        brandId: UUID_2,
        brandName: "Old Brand String",
        brand: { id: UUID_2, name: "Renamed Brand", logoUrl: null, isActive: true },
        brandContactId: null,
        brandContact: null,
        contact: null,
        leadSourceId: UUID_3,
        source: "Old Source",
        leadSource: { id: UUID_3, name: "New Source", isActive: true },
        packageId: UUID_4,
        packageType: "Old Pkg",
        package: { id: UUID_4, name: "New Pkg", isActive: true },
        assignedTo: "Old Staff",
        assignees: [{ staffId: UUID_5, staff: { id: UUID_5, name: "Renamed Staff", isActive: true } }],
        campaign: null,
        inquiryDate: now,
        startDate: null,
        endDate: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const briefRes = await briefsGet(new NextRequest("http://localhost/api/briefs"));
    const briefBody = await briefRes.json();
    expect(briefBody.briefs[0].brandName).toBe("Renamed Brand");
    expect(briefBody.briefs[0].source).toBe("New Source");
    expect(briefBody.briefs[0].packageType).toBe("New Pkg");
    expect(briefBody.briefs[0].assignedTo).toBe("Renamed Staff");

    mockPrisma.campaign.findMany.mockResolvedValueOnce([
      {
        id: UUID_1,
        brandId: UUID_2,
        brandName: "Old Brand String",
        brandLogoUrl: null,
        brand: { id: UUID_2, name: "Renamed Brand", logoUrl: "https://cdn.test/new.png", isActive: true },
        packageId: UUID_4,
        packageType: "Old Pkg",
        package: { id: UUID_4, name: "New Pkg", isActive: true },
        campaignName: "Promo",
        startDate: now,
        endDate: now,
        notes: null,
        _count: { videos: 0 },
        contributionPlan: null,
        createdAt: now,
      },
    ]);

    const campRes = await campaignsGet(new NextRequest("http://localhost/api/campaigns"));
    const campBody = await campRes.json();
    expect(campBody.campaigns[0].brandName).toBe("Renamed Brand");
    expect(campBody.campaigns[0].brandLogoUrl).toBe("https://cdn.test/new.png");
    expect(campBody.campaigns[0].packageType).toBe("New Pkg");
  });

  it("carries brandId, logoUrl, and packageId atomically in convert-to-campaign", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    mockPrisma.brief.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      brandId: UUID_2,
      brandName: "Legacy Name",
      brand: { id: UUID_2, name: "Canonical Brand", logoUrl: "https://cdn.test/logo.png" },
      packageId: UUID_3,
      packageType: "Legacy Pkg",
      package: { id: UUID_3, name: "Mapres Pro" },
      campaignId: null,
      campaignName: "Ramadan 2026",
      startDate: now,
      endDate: now,
      description: "Desc",
      customPrice: 5000000,
    });
    mockPrisma.campaign.create.mockResolvedValueOnce({
      id: UUID_4,
      brandId: UUID_2,
      brandName: "Canonical Brand",
      brandLogoUrl: "https://cdn.test/logo.png",
      campaignName: "Ramadan 2026",
      packageId: UUID_3,
      packageType: "Mapres Pro",
      startDate: now,
      endDate: now,
      createdAt: now,
      updatedAt: now,
    });
    mockPrisma.brief.update.mockResolvedValueOnce({ id: UUID_1, campaignId: UUID_4, status: "ACTIVE" });
    mockCreateDraftPlan.mockResolvedValueOnce({
      id: UUID_5,
      title: "Contribution Plan - Ramadan 2026",
      status: "DRAFT",
      totalAmount: BigInt(5000000),
    });

    const res = await convertBriefPost(
      new NextRequest(`http://localhost/api/briefs/${UUID_1}/convert-to-campaign`, { method: "POST" }),
      { params: Promise.resolve({ id: UUID_1 }) }
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.campaign.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          brandId: UUID_2,
          brandName: "Canonical Brand",
          brandLogoUrl: "https://cdn.test/logo.png",
          packageId: UUID_3,
          packageType: "Mapres Pro",
        }),
      })
    );
    expect(mockCreateDraftPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: UUID_4,
        brandId: UUID_2,
        brandName: "Canonical Brand",
      })
    );
  });

  it("rejects inactive brandId on POST /api/campaigns and POST /api/inhouse/contributions with 400", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));

    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Inactive Brand",
      logoUrl: null,
      isActive: false,
    });
    const campRes = await campaignsPost(
      jsonReq("http://localhost/api/campaigns", "POST", {
        brandId: UUID_1,
        campaignName: "Test Campaign",
        startDate: "2026-12-06",
        endDate: "2026-12-10",
      })
    );
    expect(campRes.status).toBe(400);

    mockPrisma.brand.findUnique.mockResolvedValueOnce({
      id: UUID_1,
      name: "Inactive Brand",
      logoUrl: null,
      isActive: false,
    });
    const contribRes = await contributionsPost(
      jsonReq("http://localhost/api/inhouse/contributions", "POST", {
        title: "Plan Test",
        brandId: UUID_1,
      })
    );
    expect(contribRes.status).toBe(400);
  });
});
