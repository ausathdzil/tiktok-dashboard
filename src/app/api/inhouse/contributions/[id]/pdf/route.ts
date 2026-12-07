import { NextRequest, NextResponse } from "next/server";
import { renderToStream } from "@react-pdf/renderer";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import {
  ContributionPlanReportPDF,
  ContributionPlanReportData,
} from "@/components/pdf/ContributionPlanReport";
import {
  calculateContributionForPlan,
  CONTRIBUTION_PLAN_INCLUDE,
  serializeContributionPlan,
} from "@/lib/contribution-server";

const log = createLogger({ module: "api/inhouse/contributions/[id]/pdf" });

export const GET = withAuth<{ id: string }>(
  "contribution:write",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    const plan = await prisma.contributionPlan.findUnique({
      where: { id },
      include: CONTRIBUTION_PLAN_INCLUDE,
    });

    if (!plan) {
      return NextResponse.json(
        { error: "Contribution plan tidak ditemukan" },
        { status: 404 }
      );
    }

    const serializedPlan = serializeContributionPlan(plan);
    const calculation = calculateContributionForPlan(serializedPlan);

    const channelConfig = await prisma.channelConfig.findFirst({
      orderBy: { updatedAt: "desc" },
    });

    const pdfData: ContributionPlanReportData = {
      title: serializedPlan.title,
      brandName: serializedPlan.brandName,
      totalAmount: serializedPlan.totalAmount,
      objective: serializedPlan.objective,
      planType: serializedPlan.planType,
      howTo: serializedPlan.howTo,
      notes: serializedPlan.notes,
      date: serializedPlan.date || new Date().toISOString(),
      status: serializedPlan.status || "ACTIVE",
      channelConfig: {
        channelName: channelConfig?.channelName || "Circle Anak UPN",
        channelHandle: channelConfig?.channelHandle || "@abangabanganthis",
      },
      members: serializedPlan.members.map((m) => ({
        name: m.name,
        role: m.teamRoleName,
      })),
      tasks: serializedPlan.tasks.map((t) => ({
        orderNumber: t.orderNumber,
        title: t.title,
        weight: t.weight,
        details: t.details,
        isAllTeam: t.isAllTeam,
        assignees: t.assignees,
        notes: t.notes,
      })),
      productionCosts: serializedPlan.productionCosts.map((c) => ({
        notes: c.notes,
        totalAmount: c.totalAmount,
        splits: c.splits.map((s) => ({
          memberName: s.memberName || "Vendor / Eksternal",
          amount: s.amount,
          notes: s.notes,
        })),
      })),
      calculation: {
        totalProductionCost: calculation.totalProductionCost,
        netBrandAmount: calculation.netBrandAmount,
        totalAllocatedPercentage: calculation.totalAllocatedPercentage,
        totalAllocatedAmount: calculation.totalAllocatedAmount,
        unallocatedPercentage: calculation.unallocatedPercentage,
        unallocatedAmount: calculation.unallocatedAmount,
        totalDistributedAmount: calculation.totalDistributedAmount,
        memberResults: calculation.memberResults.map((m) => ({
          name: m.name,
          percentage: m.percentage,
          feeFromPercentage: m.feeFromPercentage,
          productionCost: m.productionCost,
          amount: m.amount,
        })),
      },
    };

    const pdfStream = await renderToStream(
      ContributionPlanReportPDF({ data: pdfData })
    );

    log.info({ id, title: plan.title }, "Generated contribution plan PDF");

    const safeTitle = plan.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const filename = `${safeTitle || "contribution-plan"}.pdf`;

    return new NextResponse(pdfStream as unknown as ReadableStream, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
  { log, errorMessage: "Failed to generate contribution PDF" }
);
