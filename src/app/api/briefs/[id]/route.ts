import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/briefs/[id]" });

const BRIEF_STATUSES = [
  "INQUIRY",
  "NEGOTIATING",
  "CONFIRMED",
  "ACTIVE",
  "DONE",
  "ARCHIVED",
] as const;

const PACKAGE_TYPES = ["Mapres", "Kating Gaul", "Cumlaude", "Custom"] as const;

const patchSchema = z.object({
  brandName: z.string().min(1).max(100).optional(),
  brandContact: z.string().max(200).nullable().optional(),
  inquiryDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  source: z.string().max(50).nullable().optional(),
  status: z.enum(BRIEF_STATUSES).optional(),

  campaignName: z.string().max(200).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  packageType: z.enum(PACKAGE_TYPES).nullable().optional(),
  customPrice: z.coerce.number().int().min(0).nullable().optional(),
  deliverables: z.string().max(2000).nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  viewsGuarantee: z.coerce.number().int().min(0).nullable().optional(),
  requirements: z.string().max(2000).nullable().optional(),

  assignedTo: z.string().max(100).nullable().optional(),
  internalNotes: z.string().max(5000).nullable().optional(),
  brandNotes: z.string().max(5000).nullable().optional(),
});

export const GET = withAuth<{ id: string }>(
  "brief:read",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;

    const brief = await prisma.brief.findUnique({
      where: { id },
      include: {
        campaign: {
          select: { id: true, campaignName: true, brandName: true, startDate: true, endDate: true },
        },
      },
    });

    if (!brief) {
      return NextResponse.json({ error: "Brief not found" }, { status: 404 });
    }

    return NextResponse.json({
      brief: {
        ...brief,
        inquiryDate: brief.inquiryDate.toISOString(),
        startDate: brief.startDate?.toISOString() ?? null,
        endDate: brief.endDate?.toISOString() ?? null,
        createdAt: brief.createdAt.toISOString(),
        updatedAt: brief.updatedAt.toISOString(),
        campaign: brief.campaign
          ? {
              ...brief.campaign,
              startDate: brief.campaign.startDate.toISOString(),
              endDate: brief.campaign.endDate.toISOString(),
            }
          : null,
      },
    });
  },
  { log, errorMessage: "Failed to get brief" }
);

export const PATCH = withAuth<{ id: string }>(
  "brief:write",
  async (req: NextRequest, { params }) => {
    const { id } = await params;
    const body = await req.json();
    const parsed = patchSchema.parse(body);

    const data: Record<string, unknown> = {};

    if (parsed.brandName !== undefined) data.brandName = parsed.brandName;
    if (parsed.brandContact !== undefined) data.brandContact = parsed.brandContact;
    if (parsed.inquiryDate !== undefined) data.inquiryDate = new Date(parsed.inquiryDate);
    if (parsed.source !== undefined) data.source = parsed.source;
    if (parsed.status !== undefined) data.status = parsed.status;

    if (parsed.campaignName !== undefined) data.campaignName = parsed.campaignName;
    if (parsed.description !== undefined) data.description = parsed.description;
    if (parsed.packageType !== undefined) data.packageType = parsed.packageType;
    if (parsed.customPrice !== undefined) data.customPrice = parsed.customPrice;
    if (parsed.deliverables !== undefined) data.deliverables = parsed.deliverables;
    if (parsed.startDate !== undefined) data.startDate = parsed.startDate ? new Date(parsed.startDate) : null;
    if (parsed.endDate !== undefined) data.endDate = parsed.endDate ? new Date(parsed.endDate) : null;
    if (parsed.viewsGuarantee !== undefined) data.viewsGuarantee = parsed.viewsGuarantee;
    if (parsed.requirements !== undefined) data.requirements = parsed.requirements;

    if (parsed.assignedTo !== undefined) data.assignedTo = parsed.assignedTo;
    if (parsed.internalNotes !== undefined) data.internalNotes = parsed.internalNotes;
    if (parsed.brandNotes !== undefined) data.brandNotes = parsed.brandNotes;

    const brief = await prisma.brief.update({
      where: { id },
      data,
    });

    log.info({ id, status: brief.status }, "Updated brief");

    return NextResponse.json({
      success: true,
      brief: {
        ...brief,
        inquiryDate: brief.inquiryDate.toISOString(),
        startDate: brief.startDate?.toISOString() ?? null,
        endDate: brief.endDate?.toISOString() ?? null,
        createdAt: brief.createdAt.toISOString(),
        updatedAt: brief.updatedAt.toISOString(),
      },
    });
  },
  { log, errorMessage: "Failed to update brief", notFoundMessage: "Brief not found" }
);

export const DELETE = withAuth<{ id: string }>(
  "brief:delete",
  async (_req: NextRequest, { params }) => {
    const { id } = await params;
    await prisma.brief.delete({ where: { id } });
    log.info({ id }, "Deleted brief");
    return NextResponse.json({ success: true });
  },
  { log, errorMessage: "Failed to delete brief", notFoundMessage: "Brief not found" }
);