import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/campaigns/[id]" });

export const GET = withAuth<{ id: string }>(
  "campaign:read",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        brief: {
          select: { id: true, brandName: true, status: true, inquiryDate: true },
        },
        videos: {
          orderBy: { postedAt: "desc" },
        },
        contributionPlan: {
          select: {
            id: true,
            title: true,
            status: true,
            totalAmount: true,
            createdAt: true,
          },
        },
      },
    });

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    return NextResponse.json({
      campaign: {
        ...campaign,
        startDate: campaign.startDate.toISOString(),
        endDate: campaign.endDate.toISOString(),
        createdAt: campaign.createdAt.toISOString(),
        updatedAt: campaign.updatedAt.toISOString(),
        contributionPlan: campaign.contributionPlan
          ? {
              ...campaign.contributionPlan,
              totalAmount: Number(campaign.contributionPlan.totalAmount),
              createdAt: campaign.contributionPlan.createdAt.toISOString(),
            }
          : null,
        videos: campaign.videos.map((v) => ({
          ...v,
          views: Number(v.views),
          likes: Number(v.likes),
          comments: Number(v.comments),
          shares: Number(v.shares),
          saves: Number(v.saves),
          postedAt: v.postedAt.toISOString(),
          createdAt: v.createdAt.toISOString(),
        })),
      },
    });
  },
  { log, errorMessage: "Failed to get campaign" }
);

export const DELETE = withAuth<{ id: string }>(
  "campaign:delete",
  async (req: NextRequest, { params }) => {
    const { id } = await params;

    const shouldDeletePlan = req.nextUrl.searchParams.get("deleteContributionPlan") === "true";

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      select: { id: true, brandName: true },
    });

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    let deletedPlanCount = 0;

    await prisma.$transaction(async (tx) => {
      if (shouldDeletePlan) {
        const deleteResult = await tx.contributionPlan.deleteMany({
          where: { campaignId: id },
        });
        deletedPlanCount = deleteResult.count;
      }

      await tx.campaign.delete({ where: { id } });
    });

    log.info(
      { id, brand: campaign.brandName, shouldDeletePlan, deletedPlanCount },
      "Deleted campaign"
    );

    return NextResponse.json({
      success: true,
      deletedContributionPlan: shouldDeletePlan && deletedPlanCount > 0,
      deletedPlanCount,
    });
  },
  { log, errorMessage: "Failed to delete campaign", notFoundMessage: "Campaign not found" }
);
