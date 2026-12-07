import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Session } from "next-auth";

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockPrisma: {
    brand: {
      findUnique: vi.fn(),
    },
    brief: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    briefAssignee: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    channelConfig: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));

import {
  BRIEF_STATUSES,
  BRIEF_STATUS_TRANSITIONS,
  getBriefStatusTransitionError,
  isValidBriefStatusTransition,
  isValidDateRange,
  type BriefStatusValue,
} from "@/lib/brief-status";
import { POST as briefsPost } from "@/app/api/briefs/route";
import { PATCH as briefByIdPatch } from "@/app/api/briefs/[id]/route";
import { POST as channelConfigPost } from "@/app/api/channel-config/route";

const VALID_BRAND_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeSession(role: "ADMIN" | "EDITOR" | "VIEWER" = "ADMIN"): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      id: "user-admin",
      name: "Admin Test",
      email: "admin@example.com",
      role,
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

function makeBriefRow(overrides: Partial<{
  id: string;
  status: BriefStatusValue;
  startDate: Date | null;
  endDate: Date | null;
}> = {}) {
  const now = new Date("2026-05-01T00:00:00.000Z");
  return {
    id: overrides.id ?? "brief-1",
    brandId: VALID_BRAND_ID,
    brandContactId: null,
    leadSourceId: null,
    packageId: null,
    brandName: "Acme",
    brandContact: null,
    source: null,
    packageType: null,
    assignedTo: null,
    inquiryDate: now,
    status: overrides.status ?? "INQUIRY",
    campaignName: null,
    description: null,
    customPrice: null,
    deliverables: null,
    startDate: overrides.startDate ?? null,
    endDate: overrides.endDate ?? null,
    viewsGuarantee: null,
    requirements: null,
    internalNotes: null,
    brandNotes: null,
    campaignId: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe("brief-status helpers", () => {
  it("defines transitions for all Brief statuses and keeps ARCHIVED terminal", () => {
    for (const status of BRIEF_STATUSES) {
      expect(Array.isArray(BRIEF_STATUS_TRANSITIONS[status])).toBe(true);
    }
    expect(BRIEF_STATUS_TRANSITIONS.ARCHIVED).toEqual([]);
  });

  it("allows same-status no-op and configured transitions, rejects disallowed transitions", () => {
    for (const status of BRIEF_STATUSES) {
      expect(isValidBriefStatusTransition(status, status)).toBe(true);
    }

    expect(isValidBriefStatusTransition("INQUIRY", "NEGOTIATING")).toBe(true);
    expect(isValidBriefStatusTransition("NEGOTIATING", "INQUIRY")).toBe(true);
    expect(isValidBriefStatusTransition("NEGOTIATING", "CONFIRMED")).toBe(true);
    expect(isValidBriefStatusTransition("CONFIRMED", "ACTIVE")).toBe(true);
    expect(isValidBriefStatusTransition("ACTIVE", "DONE")).toBe(true);
    expect(isValidBriefStatusTransition("DONE", "ARCHIVED")).toBe(true);

    // TC-12a & invalid jumps
    expect(isValidBriefStatusTransition("ARCHIVED", "INQUIRY")).toBe(false);
    expect(isValidBriefStatusTransition("INQUIRY", "DONE")).toBe(false);
    expect(isValidBriefStatusTransition("DONE", "NEGOTIATING")).toBe(false);
    expect(isValidBriefStatusTransition("ACTIVE", "CONFIRMED")).toBe(false);
  });

  it("formats clear Indonesian error messages for invalid transitions", () => {
    expect(getBriefStatusTransitionError("ARCHIVED", "INQUIRY")).toContain("ARCHIVED");
    expect(getBriefStatusTransitionError("ARCHIVED", "INQUIRY")).toContain("final");
    const errMsg = getBriefStatusTransitionError("INQUIRY", "DONE");
    expect(errMsg).toContain("INQUIRY");
    expect(errMsg).toContain("DONE");
    expect(errMsg).toContain("NEGOTIATING");
  });

  it("validates date ranges properly", () => {
    const d1 = new Date("2026-05-01");
    const d2 = new Date("2026-05-10");
    expect(isValidDateRange(null, null)).toBe(true);
    expect(isValidDateRange(d1, null)).toBe(true);
    expect(isValidDateRange(null, d2)).toBe(true);
    expect(isValidDateRange(d1, d1)).toBe(true);
    expect(isValidDateRange(d1, d2)).toBe(true);
    expect(isValidDateRange(d2, d1)).toBe(false);
  });
});

describe("Brief status transitions via PATCH /api/briefs/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    mockPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockPrisma) => unknown) => fn(mockPrisma)
    );
  });

  it.each<[BriefStatusValue, BriefStatusValue]>([
    ["ARCHIVED", "INQUIRY"], // TC-12a
    ["INQUIRY", "DONE"],
    ["DONE", "NEGOTIATING"],
  ])("returns 400 on invalid transition %s -> %s", async (from, to) => {
    mockPrisma.brief.findUnique.mockResolvedValue({
      id: "brief-1",
      status: from,
      startDate: null,
      endDate: null,
      brandId: VALID_BRAND_ID,
      brandContactId: null,
      leadSourceId: null,
      packageId: null,
    });

    const res = await briefByIdPatch(
      jsonReq("http://localhost/api/briefs/brief-1", "PATCH", { status: to }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe(getBriefStatusTransitionError(from, to));
    expect(mockPrisma.brief.update).not.toHaveBeenCalled();
  });

  it.each<[BriefStatusValue, BriefStatusValue]>([
    ["INQUIRY", "NEGOTIATING"],
    ["NEGOTIATING", "CONFIRMED"],
    ["CONFIRMED", "ACTIVE"],
    ["ACTIVE", "DONE"],
    ["DONE", "ARCHIVED"],
    ["INQUIRY", "INQUIRY"],
    ["ARCHIVED", "ARCHIVED"],
  ])("returns 200 on valid transition %s -> %s", async (from, to) => {
    mockPrisma.brief.findUnique.mockResolvedValue({
      id: "brief-1",
      status: from,
      startDate: null,
      endDate: null,
      brandId: VALID_BRAND_ID,
      brandContactId: null,
      leadSourceId: null,
      packageId: null,
    });
    mockPrisma.brief.update.mockResolvedValue(makeBriefRow({ status: to }));

    const res = await briefByIdPatch(
      jsonReq("http://localhost/api/briefs/brief-1", "PATCH", { status: to }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.brief.status).toBe(to);
    expect(mockPrisma.brief.update).toHaveBeenCalledTimes(1);
  });
});

describe("Brief date range validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    mockPrisma.brand.findUnique.mockResolvedValue({
      id: VALID_BRAND_ID,
      name: "Acme",
      logoUrl: null,
      isActive: true,
    });
    mockPrisma.$transaction.mockImplementation(
      async (fn: (tx: typeof mockPrisma) => unknown) => fn(mockPrisma)
    );
  });

  it("POST /api/briefs returns 400 when endDate < startDate (TC-12b)", async () => {
    const res = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: VALID_BRAND_ID,
        inquiryDate: "2026-05-01",
        startDate: "2026-05-10",
        endDate: "2026-05-01",
      })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Tanggal selesai tidak boleh lebih awal dari tanggal mulai");
    expect(body.details[0]?.path).toEqual(["endDate"]);
    expect(mockPrisma.brief.create).not.toHaveBeenCalled();
  });

  it("POST /api/briefs succeeds when endDate >= startDate", async () => {
    mockPrisma.brief.create.mockResolvedValue(
      makeBriefRow({
        startDate: new Date("2026-05-01"),
        endDate: new Date("2026-05-10"),
      })
    );

    const res = await briefsPost(
      jsonReq("http://localhost/api/briefs", "POST", {
        brandId: VALID_BRAND_ID,
        inquiryDate: "2026-05-01",
        startDate: "2026-05-01",
        endDate: "2026-05-10",
      })
    );

    expect(res.status).toBe(200);
    expect(mockPrisma.brief.create).toHaveBeenCalledTimes(1);
  });

  it("PATCH /api/briefs/[id] returns 400 when payload has endDate < startDate", async () => {
    const res = await briefByIdPatch(
      jsonReq("http://localhost/api/briefs/brief-1", "PATCH", {
        startDate: "2026-05-10",
        endDate: "2026-05-05",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Tanggal selesai tidak boleh lebih awal dari tanggal mulai");
    expect(mockPrisma.brief.update).not.toHaveBeenCalled();
  });

  it("PATCH /api/briefs/[id] returns 400 on partial PATCH where new endDate < stored startDate", async () => {
    mockPrisma.brief.findUnique.mockResolvedValue({
      id: "brief-1",
      status: "INQUIRY",
      startDate: new Date("2026-05-10T00:00:00.000Z"),
      endDate: new Date("2026-05-20T00:00:00.000Z"),
      brandId: VALID_BRAND_ID,
      brandContactId: null,
      leadSourceId: null,
      packageId: null,
    });

    const res = await briefByIdPatch(
      jsonReq("http://localhost/api/briefs/brief-1", "PATCH", {
        endDate: "2026-05-05",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Tanggal selesai tidak boleh lebih awal dari tanggal mulai");
    expect(mockPrisma.brief.update).not.toHaveBeenCalled();
  });

  it("PATCH /api/briefs/[id] returns 400 on partial PATCH where new startDate > stored endDate", async () => {
    mockPrisma.brief.findUnique.mockResolvedValue({
      id: "brief-1",
      status: "INQUIRY",
      startDate: new Date("2026-05-01T00:00:00.000Z"),
      endDate: new Date("2026-05-10T00:00:00.000Z"),
      brandId: VALID_BRAND_ID,
      brandContactId: null,
      leadSourceId: null,
      packageId: null,
    });

    const res = await briefByIdPatch(
      jsonReq("http://localhost/api/briefs/brief-1", "PATCH", {
        startDate: "2026-05-15",
      }),
      { params: Promise.resolve({ id: "brief-1" }) }
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Tanggal selesai tidak boleh lebih awal dari tanggal mulai");
    expect(mockPrisma.brief.update).not.toHaveBeenCalled();
  });
});

describe("Channel config percentage validation via POST /api/channel-config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    mockPrisma.channelConfig.findFirst.mockResolvedValue(null);
    mockPrisma.channelConfig.create.mockResolvedValue({ id: "cfg-1" });
  });

  it("returns 400 when femalePercent + malePercent > 100 (TC-16b)", async () => {
    const res = await channelConfigPost(
      jsonReq("http://localhost/api/channel-config", "POST", {
        channelName: "CAU",
        channelHandle: "@cau",
        femalePercent: 80,
        malePercent: 80,
      })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Total persentase gender (female + male) tidak boleh melebihi 100%");
    expect(body.details[0]?.path).toEqual(["malePercent"]);
    expect(mockPrisma.channelConfig.create).not.toHaveBeenCalled();
  });

  it("returns 400 when age group percentages exceed 100%", async () => {
    const res = await channelConfigPost(
      jsonReq("http://localhost/api/channel-config", "POST", {
        channelName: "CAU",
        channelHandle: "@cau",
        age18_24Percent: 50,
        age25_34Percent: 35,
        age35plusPercent: 20,
      })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Total persentase kelompok usia tidak boleh melebihi 100%");
    expect(body.details[0]?.path).toEqual(["age35plusPercent"]);
    expect(mockPrisma.channelConfig.create).not.toHaveBeenCalled();
  });

  it("returns 400 when topLocations percentages exceed 100%", async () => {
    const res = await channelConfigPost(
      jsonReq("http://localhost/api/channel-config", "POST", {
        channelName: "CAU",
        channelHandle: "@cau",
        topLocations: [
          { name: "Jakarta", percent: 65 },
          { name: "Bandung", percent: 40 },
        ],
      })
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Total persentase lokasi teratas tidak boleh melebihi 100%");
    expect(body.details[0]?.path).toEqual(["topLocations"]);
    expect(mockPrisma.channelConfig.create).not.toHaveBeenCalled();
  });

  it("returns 200 when all percentage totals are <= 100% (TC-16a)", async () => {
    const res = await channelConfigPost(
      jsonReq("http://localhost/api/channel-config", "POST", {
        channelName: "CAU",
        channelHandle: "@cau",
        femalePercent: 60,
        malePercent: 40,
        age18_24Percent: 50,
        age25_34Percent: 30,
        age35plusPercent: 20,
        topLocations: [
          { name: "Jakarta", percent: 45 },
          { name: "Surabaya", percent: 30 },
        ],
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(mockPrisma.channelConfig.create).toHaveBeenCalledTimes(1);
  });
});
