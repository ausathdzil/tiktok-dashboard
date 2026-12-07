import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { createDraftContributionPlanForCampaign } from "@/lib/contribution-server";
import {
  handleMasterDataError,
  resolveActiveBrand,
  resolveActivePackage,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/campaigns" });

const campaignSchema = z.object({
  brandId: z.string().uuid("Brand wajib dipilih dari Master Data"),
  brandLogoUrl: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^https?:\/\/.+/i.test(v),
      "URL logo harus diawali http:// atau https://"
    )
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  campaignName: z.string().min(1, "Campaign name wajib diisi").max(200),
  packageId: z.string().uuid("Paket tidak valid").nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  notes: z.string().max(2000).nullable().optional(),
});

export const GET = withAuth(
  "campaign:read",
  async () => {
    const campaigns = await prisma.campaign.findMany({
      include: {
        brand: { select: { id: true, name: true, logoUrl: true, isActive: true } },
        package: { select: { id: true, name: true, isActive: true } },
        _count: { select: { videos: true } },
        contributionPlan: { select: { id: true, title: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      campaigns: campaigns.map((c) => ({
        id: c.id,
        brandId: c.brandId,
        brandName: c.brand?.name ?? c.brandName,
        brandLogoUrl: c.brand?.logoUrl ?? c.brandLogoUrl,
        campaignName: c.campaignName,
        packageId: c.packageId,
        packageType: c.package?.name ?? c.packageType,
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
    try {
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

      const brand = await resolveActiveBrand(prisma, parsed.brandId);
      const pkg = parsed.packageId
        ? await resolveActivePackage(prisma, parsed.packageId)
        : null;

      const resolvedLogoUrl = parsed.brandLogoUrl ?? brand.logoUrl ?? null;

      const result = await prisma.$transaction(async (tx) => {
        const campaign = await tx.campaign.create({
          data: {
            brandId: brand.id,
            brandName: brand.name,
            brandLogoUrl: resolvedLogoUrl,
            campaignName: parsed.campaignName,
            packageId: pkg?.id ?? null,
            packageType: pkg?.name ?? null,
            startDate,
            endDate,
            notes: parsed.notes ?? null,
          },
        });

        const contributionPlan = await createDraftContributionPlanForCampaign({
          campaignId: campaign.id,
          brandId: brand.id,
          brandName: brand.name,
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
          brandId: brand.id,
          brand: brand.name,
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
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  { log, errorMessage: "Failed to create campaign", useFirstZodMessage: true }
);
