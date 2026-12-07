import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { BRIEF_STATUSES, isValidDateRange } from "@/lib/brief-status";
import { redactBrief } from "@/lib/redact";
import {
  formatBrandContactDisplay,
  handleMasterDataError,
  resolveActiveBrand,
  resolveActiveBrandContact,
  resolveActiveLeadSource,
  resolveActivePackage,
  resolveActiveStaffList,
} from "@/lib/master-data-server";

const log = createLogger({ module: "api/briefs" });

const briefSchema = z.object({
  brandId: z.string().uuid("Brand wajib dipilih dari Master Data"),
  brandContactId: z.string().uuid("Kontak brand tidak valid").nullable().optional(),
  inquiryDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  leadSourceId: z.string().uuid("Sumber lead tidak valid").nullable().optional(),
  status: z.enum(BRIEF_STATUSES).default("INQUIRY"),

  campaignName: z.string().max(200).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  packageId: z.string().uuid("Paket tidak valid").nullable().optional(),
  customPrice: z.coerce.number().int().min(0).nullable().optional(),
  deliverables: z.string().max(2000).nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  viewsGuarantee: z.coerce.number().int().min(0).nullable().optional(),
  requirements: z.string().max(2000).nullable().optional(),

  staffIds: z.array(z.string().uuid("ID staf tidak valid")).optional().default([]),
  internalNotes: z.string().max(5000).nullable().optional(),
  brandNotes: z.string().max(5000).nullable().optional(),
}).refine(
  (data) =>
    isValidDateRange(
      data.startDate ? new Date(data.startDate) : null,
      data.endDate ? new Date(data.endDate) : null
    ),
  {
    message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai",
    path: ["endDate"],
  }
);

export const GET = withAuth(
  "brief:read",
  async (req: NextRequest, { session }) => {
    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status");

    const where =
      statusFilter &&
      BRIEF_STATUSES.includes(statusFilter as (typeof BRIEF_STATUSES)[number])
        ? { status: statusFilter as (typeof BRIEF_STATUSES)[number] }
        : {};

    const briefs = await prisma.brief.findMany({
      where,
      include: {
        brand: { select: { id: true, name: true, logoUrl: true, isActive: true } },
        contact: {
          select: { id: true, name: true, position: true, phone: true, email: true, isActive: true },
        },
        leadSource: { select: { id: true, name: true, isActive: true } },
        package: { select: { id: true, name: true, isActive: true } },
        assignees: {
          include: { staff: { select: { id: true, name: true, isActive: true } } },
          orderBy: { createdAt: "asc" },
        },
        campaign: {
          select: {
            id: true,
            campaignName: true,
            brandName: true,
            brand: { select: { name: true } },
          },
        },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({
      briefs: briefs.map((b) => {
        const assignees = b.assignees ?? [];
        const staffAssignees = assignees.map((a) => ({
          id: a.staff.id,
          name: a.staff.name,
          isActive: a.staff.isActive,
        }));
        return redactBrief(
          {
            ...b,
            // Baca nama terkini dari master relation terlebih dahulu (fallback ke kolom legacy)
            brandName: b.brand?.name ?? b.brandName,
            brandContact: b.contact ? formatBrandContactDisplay(b.contact) : b.brandContact,
            source: b.leadSource?.name ?? b.source,
            packageType: b.package?.name ?? b.packageType,
            assignedTo:
              staffAssignees.length > 0
                ? staffAssignees.map((s) => s.name).join(", ")
                : b.assignedTo,
            staffIds: staffAssignees.map((s) => s.id),
            staffAssignees,
            campaign: b.campaign
              ? {
                  id: b.campaign.id,
                  campaignName: b.campaign.campaignName,
                  brandName: b.campaign.brand?.name ?? b.campaign.brandName,
                }
              : null,
            inquiryDate: b.inquiryDate.toISOString(),
            startDate: b.startDate?.toISOString() ?? null,
            endDate: b.endDate?.toISOString() ?? null,
            createdAt: b.createdAt.toISOString(),
            updatedAt: b.updatedAt.toISOString(),
          },
          session.user.role
        );
      }),
    });
  },
  { log, errorMessage: "Failed to list briefs" }
);

export const POST = withAuth(
  "brief:write",
  async (req: NextRequest) => {
    try {
      const body = await req.json();
      const parsed = briefSchema.parse(body);

      // Validasi semua master IDs harus ada dan aktif (400 jika tidak ada/nonaktif)
      const brand = await resolveActiveBrand(prisma, parsed.brandId);
      const contact = parsed.brandContactId
        ? await resolveActiveBrandContact(prisma, parsed.brandContactId, brand.id)
        : null;
      const leadSource = parsed.leadSourceId
        ? await resolveActiveLeadSource(prisma, parsed.leadSourceId)
        : null;
      const pkg = parsed.packageId
        ? await resolveActivePackage(prisma, parsed.packageId)
        : null;
      const staffList = await resolveActiveStaffList(prisma, parsed.staffIds);

      const brief = await prisma.brief.create({
        data: {
          // FK master data
          brandId: brand.id,
          brandContactId: contact?.id ?? null,
          leadSourceId: leadSource?.id ?? null,
          packageId: pkg?.id ?? null,
          // Dual-write kolom string legacy selama fase transisi (#7)
          brandName: brand.name,
          brandContact: contact ? formatBrandContactDisplay(contact) : null,
          source: leadSource?.name ?? null,
          packageType: pkg?.name ?? null,
          assignedTo:
            staffList.length > 0 ? staffList.map((s) => s.name).join(", ") : null,

          inquiryDate: new Date(parsed.inquiryDate),
          status: parsed.status,
          campaignName: parsed.campaignName ?? null,
          description: parsed.description ?? null,
          customPrice: parsed.customPrice ?? null,
          deliverables: parsed.deliverables ?? null,
          startDate: parsed.startDate ? new Date(parsed.startDate) : null,
          endDate: parsed.endDate ? new Date(parsed.endDate) : null,
          viewsGuarantee: parsed.viewsGuarantee ?? null,
          requirements: parsed.requirements ?? null,
          internalNotes: parsed.internalNotes ?? null,
          brandNotes: parsed.brandNotes ?? null,

          ...(staffList.length > 0
            ? {
                assignees: {
                  create: staffList.map((s) => ({ staffId: s.id })),
                },
              }
            : {}),
        },
      });

      log.info({ id: brief.id, brandId: brand.id, brand: brand.name, status: brief.status }, "Created brief");

      return NextResponse.json({
        success: true,
        brief: {
          ...brief,
          staffIds: staffList.map((s) => s.id),
          staffAssignees: staffList.map((s) => ({ id: s.id, name: s.name })),
          inquiryDate: brief.inquiryDate.toISOString(),
          startDate: brief.startDate?.toISOString() ?? null,
          endDate: brief.endDate?.toISOString() ?? null,
          createdAt: brief.createdAt.toISOString(),
          updatedAt: brief.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  { log, errorMessage: "Failed to create brief", useFirstZodMessage: true }
);