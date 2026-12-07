import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/inhouse/weekly-report/[id]" });

const patchSchema = z.object({
  weekSummary: z.string().max(5000),
});

export const PATCH = withAuth<{ weeklyReportId: string }>(
  "inhouse:write",
  async (req: NextRequest, { params }) => {
    const { weeklyReportId } = await params;
    const body = await req.json();
    const parsed = patchSchema.parse(body);

    const report = await prisma.inhouseWeeklyReport.update({
      where: { id: weeklyReportId },
      data: { weekSummary: parsed.weekSummary },
    });

    log.info({ id: weeklyReportId }, "Updated weekly report summary");

    return NextResponse.json({
      success: true,
      weeklyReport: {
        id: report.id,
        weekNumber: report.weekNumber,
        month: report.month,
        year: report.year,
        weekSummary: report.weekSummary,
        generatedAt: report.generatedAt ? report.generatedAt.toISOString() : null,
        createdAt: report.createdAt.toISOString(),
        updatedAt: report.updatedAt.toISOString(),
      },
    });
  },
  {
    log,
    errorMessage: "Failed to update weekly report",
    notFoundMessage: "Weekly report not found",
  }
);
