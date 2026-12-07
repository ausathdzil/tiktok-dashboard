import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { createDraftContributionPlanForCampaign } from "@/lib/contribution-server";

const log = createLogger({ module: "api/briefs/[id]/convert-to-campaign" });

export const POST = withAuth<{ id: string }>(
  "brief:write",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    const brief = await prisma.brief.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, name: true, logoUrl: true } },
        package: { select: { id: true, name: true } },
      },
    });

    if (!brief) {
      return NextResponse.json({ error: "Brief not found" }, { status: 404 });
    }

    if (brief.campaignId) {
      return NextResponse.json(
        { error: "Brief sudah terhubung ke campaign", campaignId: brief.campaignId },
        { status: 400 }
      );
    }

    if (!brief.campaignName || !brief.startDate || !brief.endDate) {
      return NextResponse.json(
        { error: "Brief belum lengkap. Wajib ada campaignName, startDate, endDate sebelum convert." },
        { status: 400 }
      );
    }

    const resolvedBrandName = brief.brand?.name ?? brief.brandName;
    const resolvedBrandLogo = brief.brand?.logoUrl ?? null;
    const resolvedPackageType = brief.package?.name ?? brief.packageType;

    const result = await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          brandId: brief.brandId,
          brandName: resolvedBrandName,
          brandLogoUrl: resolvedBrandLogo,
          campaignName: brief.campaignName!,
          packageId: brief.packageId,
          packageType: resolvedPackageType,
          startDate: brief.startDate!,
          endDate: brief.endDate!,
          notes: brief.description,
        },
      });

      const updatedBrief = await tx.brief.update({
        where: { id },
        data: {
          campaignId: campaign.id,
          status: "ACTIVE",
        },
      });

      // Auto-create draft Contribution Plan for this campaign
      const contributionPlan = await createDraftContributionPlanForCampaign({
        campaignId: campaign.id,
        brandId: brief.brandId,
        brandName: resolvedBrandName,
        campaignName: brief.campaignName!,
        totalAmount: brief.customPrice ?? 0,
        notes: brief.description ? `Brief: ${brief.description}` : null,
        date: brief.startDate ?? new Date(),
        tx,
      });

      return { campaign, brief: updatedBrief, contributionPlan };
    });

    log.info(
      {
        briefId: id,
        campaignId: result.campaign.id,
        contributionPlanId: result.contributionPlan.id,
        brandId: brief.brandId,
        brand: resolvedBrandName,
      },
      "Converted brief to campaign and created draft contribution plan"
    );

    return NextResponse.json({
      success: true,
      campaign: {
        ...result.campaign,
        startDate: result.campaign.startDate.toISOString(),
        endDate: result.campaign.endDate.toISOString(),
        createdAt: result.campaign.createdAt.toISOString(),
        updatedAt: result.campaign.updatedAt.toISOString(),
      },
      contributionPlan: {
        id: result.contributionPlan.id,
        title: result.contributionPlan.title,
        status: result.contributionPlan.status,
        totalAmount: Number(result.contributionPlan.totalAmount),
      },
    });
  },
  { log, errorMessage: "Failed to convert brief to campaign" }
);