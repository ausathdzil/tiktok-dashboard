import { NextRequest, NextResponse } from "next/server";
import { renderToStream } from "@react-pdf/renderer";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import {
  ContributionPlanReportPDF,
  ContributionPlanReportData,
} from "@/components/pdf/ContributionPlanReport";
import { calculateContribution, type ProductionCostSplit } from "@/lib/contribution-template";

const log = createLogger({ module: "api/inhouse/contributions/[id]/pdf" });

function parseProductionCostSplits(value: unknown): ProductionCostSplit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const split = item as Record<string, unknown>;
    if (
      typeof split.memberName !== "string" ||
      typeof split.amount !== "number" ||
      !Number.isFinite(split.amount)
    ) return [];
    return [{
      memberName: split.memberName,
      amount: split.amount,
      notes: typeof split.notes === "string" ? split.notes : undefined,
    }];
  });
}

export const GET = withAuth<{ id: string }>(
  "contribution:write",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    const plan = await prisma.contributionPlan.findUnique({
      where: { id },
      include: {
        brand: { select: { name: true } },
        members: { orderBy: { name: "asc" } },
        tasks: { orderBy: { orderNumber: "asc" } },
        productionCosts: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!plan) {
      return NextResponse.json(
        { error: "Contribution plan tidak ditemukan" },
        { status: 404 }
      );
    }

    const totalAmount = Number(plan.totalAmount);
    const serializedProductionCosts = (plan.productionCosts || []).map((c) => ({
      id: c.id,
      notes: c.notes || "",
      totalAmount: Number(c.totalAmount),
      splits: parseProductionCostSplits(c.splits),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));

    const calculation = calculateContribution(
      totalAmount,
      plan.members.map((m) => ({ name: m.name, userId: m.userId })),
      plan.tasks.map((t) => ({
        title: t.title,
        weight: t.weight,
        isAllTeam: t.isAllTeam,
        assignees: t.assignees,
      })),
      serializedProductionCosts
    );

    const channelConfig = await prisma.channelConfig.findFirst({
      orderBy: { updatedAt: "desc" },
    });

    const pdfData: ContributionPlanReportData = {
      title: plan.title,
      brandName: plan.brand?.name ?? plan.brandName,
      totalAmount,
      objective: plan.objective,
      planType: plan.planType,
      howTo: plan.howTo,
      notes: plan.notes,
      date: plan.date ? plan.date.toISOString() : new Date().toISOString(),
      status: plan.status || "ACTIVE",
      channelConfig: {
        channelName: channelConfig?.channelName || "Circle Anak UPN",
        channelHandle: channelConfig?.channelHandle || "@abangabanganthis",
      },
      members: plan.members.map((m) => ({
        name: m.name,
        role: m.role,
      })),
      tasks: plan.tasks.map((t) => ({
        orderNumber: t.orderNumber,
        title: t.title,
        weight: t.weight,
        details: t.details,
        isAllTeam: t.isAllTeam,
        assignees: t.assignees,
        notes: t.notes,
      })),
      productionCosts: serializedProductionCosts.map((c) => ({
        notes: c.notes,
        totalAmount: c.totalAmount,
        splits: c.splits,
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
