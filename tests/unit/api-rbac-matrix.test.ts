import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Prisma, type Role } from "@prisma/client";
import type { Session } from "next-auth";

const {
  mockAuth,
  mockPrisma,
  mockRunScrape,
  mockGenerateRecommendations,
  mockRenderToStream,
  mockImportDailyMetrics,
  mockCreateDraftPlan,
  mockBcryptCompare,
  mockBcryptHash,
} = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockPrisma: {
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    brief: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    campaign: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    campaignVideo: {
      create: vi.fn(),
      delete: vi.fn(),
    },
    channelConfig: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    dailyMetric: {
      findMany: vi.fn(),
    },
    inhouseVideo: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    inhouseWeeklyReport: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    staff: {
      findMany: vi.fn(),
    },
    teamRole: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    contributionPlan: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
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
  mockRunScrape: vi.fn(),
  mockGenerateRecommendations: vi.fn(),
  mockRenderToStream: vi.fn(),
  mockImportDailyMetrics: vi.fn(),
  mockCreateDraftPlan: vi.fn(),
  mockBcryptCompare: vi.fn(),
  mockBcryptHash: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/scrape", () => ({ runScrape: mockRunScrape }));
vi.mock("@/lib/recommendations", () => ({
  generateAndSaveRecommendations: mockGenerateRecommendations,
}));
vi.mock("@react-pdf/renderer", () => ({
  renderToStream: mockRenderToStream,
  Document: "Document",
  Page: "Page",
  Text: "Text",
  View: "View",
  StyleSheet: { create: (s: unknown) => s },
  Svg: "Svg",
  Path: "Path",
  Line: "Line",
  Circle: "Circle",
  Rect: "Rect",
}));
vi.mock("@/components/pdf/ProposalReport", () => ({
  ProposalReportPDF: vi.fn(() => null),
}));
vi.mock("@/components/pdf/CampaignReport", () => ({
  CampaignReportPDF: vi.fn(() => null),
}));
vi.mock("@/components/pdf/InhouseWeeklyReport", () => ({
  InhouseWeeklyReportPDF: vi.fn(() => null),
}));
vi.mock("@/components/pdf/ContributionPlanReport", () => ({
  ContributionPlanReportPDF: vi.fn(() => null),
}));
vi.mock("@/lib/csv-overview-import", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/csv-overview-import")>();
  return {
    ...actual,
    importDailyMetrics: mockImportDailyMetrics,
  };
});
vi.mock("@/lib/contribution-server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contribution-server")>();
  return {
    ...actual,
    createDraftContributionPlanForCampaign: mockCreateDraftPlan,
  };
});
vi.mock("bcryptjs", () => ({
  default: {
    compare: mockBcryptCompare,
    hash: mockBcryptHash,
  },
}));

import { GENERIC_SERVER_ERROR } from "@/lib/authz";
import { POST as changePasswordPost } from "@/app/api/auth/change-password/route";
import { GET as briefsGet, POST as briefsPost } from "@/app/api/briefs/route";
import { GET as briefsStatsGet } from "@/app/api/briefs/stats/route";
import {
  GET as briefByIdGet,
  PATCH as briefByIdPatch,
  DELETE as briefByIdDelete,
} from "@/app/api/briefs/[id]/route";
import { POST as briefConvertPost } from "@/app/api/briefs/[id]/convert-to-campaign/route";
import { GET as briefProposalGet } from "@/app/api/briefs/[id]/proposal/route";
import { GET as campaignsGet, POST as campaignsPost } from "@/app/api/campaigns/route";
import {
  GET as campaignByIdGet,
  DELETE as campaignByIdDelete,
} from "@/app/api/campaigns/[id]/route";
import { GET as campaignReportGet } from "@/app/api/campaigns/[id]/report/route";
import { POST as campaignVideosPost } from "@/app/api/campaigns/[id]/videos/route";
import { DELETE as campaignVideoDelete } from "@/app/api/campaign-videos/[videoId]/route";
import { GET as channelConfigGet, POST as channelConfigPost } from "@/app/api/channel-config/route";
import { GET as cronGet } from "@/app/api/cron/route";
import { POST as importOverviewPost } from "@/app/api/import-overview/route";
import { GET as inhouseGet, POST as inhousePost } from "@/app/api/inhouse/route";
import {
  PATCH as inhouseByIdPatch,
  DELETE as inhouseByIdDelete,
} from "@/app/api/inhouse/[id]/route";
import { PATCH as weeklyReportPatch } from "@/app/api/inhouse/weekly-report/[weeklyReportId]/route";
import { GET as weeklyReportPdfGet } from "@/app/api/inhouse/weekly-report/[weeklyReportId]/pdf/route";
import {
  GET as contributionsGet,
  POST as contributionsPost,
} from "@/app/api/inhouse/contributions/route";
import {
  GET as contributionByIdGet,
  PUT as contributionByIdPut,
  DELETE as contributionByIdDelete,
} from "@/app/api/inhouse/contributions/[id]/route";
import { GET as contributionPdfGet } from "@/app/api/inhouse/contributions/[id]/pdf/route";
import { POST as refreshPost } from "@/app/api/refresh/route";
import { GET as usersGet } from "@/app/api/users/route";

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

function jsonReq(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function resetMocksForSuccess() {
  vi.clearAllMocks();

  mockPrisma.user.findUnique.mockResolvedValue({
    id: "user-1",
    email: "u@example.com",
    passwordHash: "hashed",
  });
  mockPrisma.user.findMany.mockResolvedValue([]);
  mockPrisma.user.update.mockResolvedValue({});
  mockBcryptCompare.mockResolvedValue(true);
  mockBcryptHash.mockResolvedValue("new-hash");

  mockPrisma.brief.findMany.mockResolvedValue([]);
  mockPrisma.brief.count.mockResolvedValue(3);
  mockPrisma.brief.findUnique.mockResolvedValue(null);
  mockPrisma.brief.create.mockResolvedValue({
    id: "brief-1",
    brandName: "Acme",
    status: "INQUIRY",
    inquiryDate: new Date("2026-01-01T00:00:00Z"),
    startDate: null,
    endDate: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  });
  mockPrisma.brief.update.mockResolvedValue({
    id: "brief-1",
    brandName: "Acme",
    status: "INQUIRY",
    inquiryDate: new Date("2026-01-01T00:00:00Z"),
    startDate: null,
    endDate: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  });
  mockPrisma.brief.delete.mockResolvedValue({});

  mockPrisma.campaign.findMany.mockResolvedValue([]);
  mockPrisma.campaign.findUnique.mockResolvedValue(null);
  mockPrisma.campaign.create.mockResolvedValue({
    id: "camp-1",
    brandName: "Acme",
    campaignName: "Launch",
    startDate: new Date("2026-05-01T00:00:00Z"),
    endDate: new Date("2026-05-02T00:00:00Z"),
  });
  mockCreateDraftPlan.mockResolvedValue({
    id: "cp-draft-1",
    title: "Draft Plan",
    status: "DRAFT",
    totalAmount: BigInt(0),
  });
  mockPrisma.campaign.delete.mockResolvedValue({});
  mockPrisma.campaignVideo.delete.mockResolvedValue({});

  mockPrisma.channelConfig.findFirst.mockResolvedValue(null);
  mockPrisma.channelConfig.create.mockResolvedValue({ id: "cfg-1" });
  mockPrisma.channelConfig.update.mockResolvedValue({ id: "cfg-1" });
  mockPrisma.dailyMetric.findMany.mockResolvedValue([]);

  mockPrisma.inhouseVideo.findMany.mockResolvedValue([]);
  mockPrisma.inhouseVideo.findUnique.mockResolvedValue(null);
  const sampleInhouseVideo = {
    id: "ih-1",
    tiktokUrl: "https://www.tiktok.com/@u/video/1234567890",
    tiktokVideoId: "1234567890",
    caption: null,
    weekNumber: 1,
    month: 5,
    year: 2026,
    views: BigInt(100),
    likes: BigInt(10),
    comments: BigInt(2),
    shares: BigInt(1),
    evaluation: null,
    postedAt: null,
    weeklyReportId: "wr-1",
    createdAt: new Date("2026-05-01T00:00:00Z"),
    updatedAt: new Date("2026-05-01T00:00:00Z"),
  };
  mockPrisma.inhouseVideo.create.mockResolvedValue(sampleInhouseVideo);
  mockPrisma.inhouseVideo.update.mockResolvedValue(sampleInhouseVideo);
  mockPrisma.inhouseVideo.delete.mockResolvedValue({});

  mockPrisma.inhouseWeeklyReport.findMany.mockResolvedValue([]);
  mockPrisma.inhouseWeeklyReport.findUnique.mockResolvedValue(null);
  mockPrisma.inhouseWeeklyReport.upsert.mockResolvedValue({ id: "wr-1" });
  mockPrisma.inhouseWeeklyReport.update.mockResolvedValue({
    id: "wr-1",
    weekNumber: 1,
    month: 5,
    year: 2026,
    weekSummary: "Summary",
    generatedAt: null,
    createdAt: new Date("2026-05-01T00:00:00Z"),
    updatedAt: new Date("2026-05-01T00:00:00Z"),
  });

  const now = new Date("2026-05-01T00:00:00Z");
  mockPrisma.staff.findMany.mockResolvedValue([]);
  mockPrisma.teamRole.findMany.mockResolvedValue([]);
  mockPrisma.teamRole.count.mockResolvedValue(0);

  mockPrisma.contributionPlan.findMany.mockResolvedValue([]);
  mockPrisma.contributionPlan.findUnique.mockResolvedValue(null);
  mockPrisma.contributionPlan.create.mockResolvedValue({
    id: "cp-1",
    campaignId: null,
    title: "Plan",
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
    title: "Plan",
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
  mockPrisma.contributionPlan.delete.mockResolvedValue({});
  mockPrisma.contributionTask.create.mockResolvedValue({ id: "task-1" });
  mockPrisma.contributionPlanMember.create.mockResolvedValue({ id: "mem-1" });
  mockPrisma.contributionProductionCost.create.mockResolvedValue({ id: "pc-1" });

  mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => unknown) =>
    fn(mockPrisma)
  );
  mockRunScrape.mockResolvedValue({ scraped: 0 });
  mockGenerateRecommendations.mockResolvedValue(undefined);
  mockRenderToStream.mockResolvedValue(new ReadableStream());
}

interface EndpointCase {
  name: string;
  call: () => Promise<Response>;
  allowed: Record<Role, boolean>;
}

const ENDPOINTS: EndpointCase[] = [
  {
    name: "POST /api/auth/change-password",
    call: () =>
      changePasswordPost(
        jsonReq("http://localhost/api/auth/change-password", "POST", {
          currentPassword: "oldpassword",
          newPassword: "newpassword123",
          confirmPassword: "newpassword123",
        })
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "GET /api/briefs",
    call: () => briefsGet(new NextRequest("http://localhost/api/briefs")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "POST /api/briefs",
    call: () =>
      briefsPost(
        jsonReq("http://localhost/api/briefs", "POST", {
          brandName: "Acme",
          inquiryDate: "2026-05-01",
        })
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/briefs/stats",
    call: () => briefsStatsGet(new NextRequest("http://localhost/api/briefs/stats")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "GET /api/briefs/[id]",
    call: () =>
      briefByIdGet(new NextRequest("http://localhost/api/briefs/b1"), {
        params: Promise.resolve({ id: "b1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "PATCH /api/briefs/[id]",
    call: () =>
      briefByIdPatch(jsonReq("http://localhost/api/briefs/b1", "PATCH", { brandName: "Acme 2" }), {
        params: Promise.resolve({ id: "b1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "DELETE /api/briefs/[id]",
    call: () =>
      briefByIdDelete(new NextRequest("http://localhost/api/briefs/b1", { method: "DELETE" }), {
        params: Promise.resolve({ id: "b1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "POST /api/briefs/[id]/convert-to-campaign",
    call: () =>
      briefConvertPost(
        new NextRequest("http://localhost/api/briefs/b1/convert-to-campaign", { method: "POST" }),
        { params: Promise.resolve({ id: "b1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/briefs/[id]/proposal",
    call: () =>
      briefProposalGet(new NextRequest("http://localhost/api/briefs/b1/proposal"), {
        params: Promise.resolve({ id: "b1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/campaigns",
    call: () => campaignsGet(new NextRequest("http://localhost/api/campaigns")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "POST /api/campaigns",
    call: () =>
      campaignsPost(
        jsonReq("http://localhost/api/campaigns", "POST", {
          brandName: "Acme",
          campaignName: "Launch",
          startDate: "2026-05-01",
          endDate: "2026-05-02",
        })
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/campaigns/[id]",
    call: () =>
      campaignByIdGet(new NextRequest("http://localhost/api/campaigns/c1"), {
        params: Promise.resolve({ id: "c1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "DELETE /api/campaigns/[id]",
    call: () =>
      campaignByIdDelete(
        new NextRequest("http://localhost/api/campaigns/c1", { method: "DELETE" }),
        { params: Promise.resolve({ id: "c1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/campaigns/[id]/report",
    call: () =>
      campaignReportGet(new NextRequest("http://localhost/api/campaigns/c1/report"), {
        params: Promise.resolve({ id: "c1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "POST /api/campaigns/[id]/videos",
    call: () =>
      campaignVideosPost(
        jsonReq("http://localhost/api/campaigns/c1/videos", "POST", {
          videoTitle: "Vid 1",
          postedAt: "2026-05-01",
          views: 100,
          likes: 10,
          comments: 1,
          shares: 1,
        }),
        { params: Promise.resolve({ id: "c1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "DELETE /api/campaign-videos/[videoId]",
    call: () =>
      campaignVideoDelete(
        new NextRequest("http://localhost/api/campaign-videos/v1", { method: "DELETE" }),
        { params: Promise.resolve({ videoId: "v1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/channel-config",
    call: () => channelConfigGet(new NextRequest("http://localhost/api/channel-config")),
    allowed: { ADMIN: true, EDITOR: false, VIEWER: false },
  },
  {
    name: "POST /api/channel-config",
    call: () =>
      channelConfigPost(
        jsonReq("http://localhost/api/channel-config", "POST", {
          channelName: "CAU",
          channelHandle: "@cau",
        })
      ),
    allowed: { ADMIN: true, EDITOR: false, VIEWER: false },
  },
  {
    name: "POST /api/import-overview",
    call: () => {
      const fd = new FormData();
      return importOverviewPost(
        new NextRequest("http://localhost/api/import-overview", {
          method: "POST",
          body: fd,
        })
      );
    },
    allowed: { ADMIN: true, EDITOR: false, VIEWER: false },
  },
  {
    name: "GET /api/inhouse",
    call: () => inhouseGet(new NextRequest("http://localhost/api/inhouse?month=5&year=2026")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "POST /api/inhouse",
    call: () =>
      inhousePost(
        jsonReq("http://localhost/api/inhouse", "POST", {
          tiktokUrl: "https://www.tiktok.com/@u/video/1234567890",
          weekNumber: 1,
          month: 5,
          year: 2026,
          views: 100,
          likes: 10,
          comments: 1,
          shares: 1,
        })
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "PATCH /api/inhouse/[id]",
    call: () =>
      inhouseByIdPatch(jsonReq("http://localhost/api/inhouse/ih1", "PATCH", { views: 200 }), {
        params: Promise.resolve({ id: "ih1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "DELETE /api/inhouse/[id]",
    call: () =>
      inhouseByIdDelete(new NextRequest("http://localhost/api/inhouse/ih1", { method: "DELETE" }), {
        params: Promise.resolve({ id: "ih1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "PATCH /api/inhouse/weekly-report/[weeklyReportId]",
    call: () =>
      weeklyReportPatch(
        jsonReq("http://localhost/api/inhouse/weekly-report/wr1", "PATCH", {
          weekSummary: "Good week",
        }),
        { params: Promise.resolve({ weeklyReportId: "wr1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/inhouse/weekly-report/[weeklyReportId]/pdf",
    call: () =>
      weeklyReportPdfGet(
        new NextRequest("http://localhost/api/inhouse/weekly-report/wr1/pdf"),
        { params: Promise.resolve({ weeklyReportId: "wr1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "GET /api/inhouse/contributions",
    call: () => contributionsGet(new NextRequest("http://localhost/api/inhouse/contributions")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "POST /api/inhouse/contributions",
    call: () =>
      contributionsPost(
        jsonReq("http://localhost/api/inhouse/contributions", "POST", { title: "Plan A" })
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/inhouse/contributions/[id]",
    call: () =>
      contributionByIdGet(new NextRequest("http://localhost/api/inhouse/contributions/cp1"), {
        params: Promise.resolve({ id: "cp1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
  {
    name: "PUT /api/inhouse/contributions/[id]",
    call: () =>
      contributionByIdPut(
        jsonReq("http://localhost/api/inhouse/contributions/cp1", "PUT", { title: "Plan B" }),
        { params: Promise.resolve({ id: "cp1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "DELETE /api/inhouse/contributions/[id]",
    call: () =>
      contributionByIdDelete(
        new NextRequest("http://localhost/api/inhouse/contributions/cp1", { method: "DELETE" }),
        { params: Promise.resolve({ id: "cp1" }) }
      ),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/inhouse/contributions/[id]/pdf",
    call: () =>
      contributionPdfGet(new NextRequest("http://localhost/api/inhouse/contributions/cp1/pdf"), {
        params: Promise.resolve({ id: "cp1" }),
      }),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "POST /api/refresh",
    call: () => refreshPost(new NextRequest("http://localhost/api/refresh", { method: "POST" })),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
  },
  {
    name: "GET /api/users",
    call: () => usersGet(new NextRequest("http://localhost/api/users")),
    allowed: { ADMIN: true, EDITOR: true, VIEWER: true },
  },
];

describe("API RBAC matrix (Role x Endpoint)", () => {
  beforeEach(() => {
    resetMocksForSuccess();
  });

  for (const endpoint of ENDPOINTS) {
    describe(endpoint.name, () => {
      it("returns 401 when unauthenticated", async () => {
        mockAuth.mockResolvedValue(null);
        const res = await endpoint.call();
        expect(res.status).toBe(401);
      });

      for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) {
        const isAllowed = endpoint.allowed[role];
        it(`${role} is ${isAllowed ? "allowed" : "forbidden (403)"}`, async () => {
          mockAuth.mockResolvedValue(makeSession(role));
          const res = await endpoint.call();
          if (isAllowed) {
            expect(res.status).not.toBe(401);
            expect(res.status).not.toBe(403);
            expect(res.status).toBeLessThan(500);
          } else {
            expect(res.status).toBe(403);
          }
        });
      }
    });
  }
});

describe("API special behaviors & regressions", () => {
  beforeEach(() => {
    resetMocksForSuccess();
  });

  it("GET /api/inhouse/weekly-report/[id]/pdf does not update DB for VIEWER, but updates for EDITOR", async () => {
    const reportRow = {
      id: "wr-1",
      weekNumber: 1,
      month: 5,
      year: 2026,
      weekSummary: "Summary",
      videos: [],
    };
    mockPrisma.inhouseWeeklyReport.findUnique.mockResolvedValue(reportRow);

    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    const viewerRes = await weeklyReportPdfGet(
      new NextRequest("http://localhost/api/inhouse/weekly-report/wr-1/pdf"),
      { params: Promise.resolve({ weeklyReportId: "wr-1" }) }
    );
    expect(viewerRes.status).toBe(200);
    expect(mockPrisma.inhouseWeeklyReport.update).not.toHaveBeenCalled();

    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    const editorRes = await weeklyReportPdfGet(
      new NextRequest("http://localhost/api/inhouse/weekly-report/wr-1/pdf"),
      { params: Promise.resolve({ weeklyReportId: "wr-1" }) }
    );
    expect(editorRes.status).toBe(200);
    expect(mockPrisma.inhouseWeeklyReport.update).toHaveBeenCalledTimes(1);
  });

  it("DELETE /api/inhouse/[id] stays idempotent on Prisma P2025", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    mockPrisma.inhouseVideo.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Not found", {
        code: "P2025",
        clientVersion: "6.19.3",
      })
    );

    const res = await inhouseByIdDelete(
      new NextRequest("http://localhost/api/inhouse/missing", { method: "DELETE" }),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, alreadyDeleted: true });
  });

  it("never leaks internal err.message on 500 across routes", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const internalSecret = "prisma://secret-host:5432 connection refused";
    mockPrisma.brief.findMany.mockRejectedValue(new Error(internalSecret));
    mockPrisma.user.findMany.mockRejectedValue(new Error(internalSecret));

    const briefsRes = await briefsGet(new NextRequest("http://localhost/api/briefs"));
    expect(briefsRes.status).toBe(500);
    expect(await briefsRes.json()).toEqual({ error: GENERIC_SERVER_ERROR });

    const usersRes = await usersGet(new NextRequest("http://localhost/api/users"));
    expect(usersRes.status).toBe(500);
    expect(await usersRes.json()).toEqual({ error: GENERIC_SERVER_ERROR });
  });

  it("GET /api/cron validates Bearer secret with timingSafeEqual and hides 500 error details", async () => {
    const noHeaderRes = await cronGet(new NextRequest("http://localhost/api/cron"));
    expect(noHeaderRes.status).toBe(401);

    const wrongRes = await cronGet(
      new NextRequest("http://localhost/api/cron", {
        headers: { authorization: "Bearer wrong_secret" },
      })
    );
    expect(wrongRes.status).toBe(401);

    const okRes = await cronGet(
      new NextRequest("http://localhost/api/cron", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      })
    );
    expect(okRes.status).toBe(200);

    mockRunScrape.mockRejectedValueOnce(new Error("sensitive scrape stack trace"));
    const errRes = await cronGet(
      new NextRequest("http://localhost/api/cron", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      })
    );
    expect(errRes.status).toBe(500);
    const errBody = await errRes.json();
    expect(errBody.error).toBe(GENERIC_SERVER_ERROR);
    expect(JSON.stringify(errBody)).not.toContain("sensitive scrape");
  });
});
