import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { createDraftContributionPlanForCampaign } from "@/lib/contribution-server";

const log = createLogger({ module: "api/campaigns" });

const PACKAGE_TYPES = ["Mapres", "Kating Gaul", "Cumlaude", "Custom"] as const;

const campaignSchema = z.object({
  brandName: z.string().min(1).max(100),
  brandLogoUrl: z.string().url().nullable().optional(),
  campaignName: z.string().min(1).max(200),
  packageType: z.enum(PACKAGE_TYPES).nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  notes: z.string().max(2000).nullable().optional(),
});

export const GET = withAuth(
  "campaign:read",
  async () => {
    const campaigns = await prisma.campaign.findMany({
      include: {
        _count: { select: { videos: true } },
        contributionPlan: { select: { id: true, title: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      campaigns: campaigns.map((c) => ({
        id: c.id,
        brandName: c.brandName,
        brandLogoUrl: c.brandLogoUrl,
        campaignName: c.campaignName,
        packageType: c.packageType,
        startDate: c.startDate.toISOString(),
        endDate: c.endDate.toISOString(),
        notes: c.notes,
        videoCount: c._count.videos,
        createdAt: c.createdAt.toISOString(),
        contributionPlan: c.contributionPlan,
      })),
    });
  },
  { log, errorMessage: "Failed to list campaigns" }
);

export const POST = withAuth(
  "campaign:write",
  async (req: NextRequest) => {
    const body = await req.json();
    const parsed = campaignSchema.parse(body);

    const startDate = new Date(parsed.startDate);
    const endDate = new Date(parsed.endDate);

    if (endDate < startDate) {
      return NextResponse.json(
        { error: "End date harus setelah start date" },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          brandName: parsed.brandName,
          brandLogoUrl: parsed.brandLogoUrl ?? null,
          campaignName: parsed.campaignName,
          packageType: parsed.packageType ?? null,
          startDate,
          endDate,
          notes: parsed.notes ?? null,
        },
      });

      const contributionPlan = await createDraftContributionPlanForCampaign({
        campaignId: campaign.id,
        brandName: parsed.brandName,
        campaignName: parsed.campaignName,
        totalAmount: 0,
        notes: parsed.notes ?? null,
        date: startDate,
        tx,
      });

      return { campaign, contributionPlan };
    });

    log.info(
      {
        id: result.campaign.id,
        brand: result.campaign.brandName,
        contributionPlanId: result.contributionPlan.id,
      },
      "Created campaign and draft contribution plan"
    );

    return NextResponse.json({
      success: true,
      campaign: result.campaign,
      contributionPlan: {
        id: result.contributionPlan.id,
        title: result.contributionPlan.title,
        status: result.contributionPlan.status,
        totalAmount: Number(result.contributionPlan.totalAmount),
      },
    });
  },
  { log, errorMessage: "Failed to create campaign" }
);
