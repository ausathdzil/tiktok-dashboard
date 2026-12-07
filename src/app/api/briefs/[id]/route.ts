import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import {
  BRIEF_STATUSES,
  getBriefStatusTransitionError,
  isValidBriefStatusTransition,
  isValidDateRange,
} from "@/lib/brief-status";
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

const log = createLogger({ module: "api/briefs/[id]" });

const patchSchema = z.object({
  brandId: z.string().uuid("Brand tidak valid").optional(),
  brandContactId: z.string().uuid("Kontak brand tidak valid").nullable().optional(),
  inquiryDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  leadSourceId: z.string().uuid("Sumber lead tidak valid").nullable().optional(),
  status: z.enum(BRIEF_STATUSES).optional(),

  campaignName: z.string().max(200).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  packageId: z.string().uuid("Paket tidak valid").nullable().optional(),
  customPrice: z.coerce.number().int().min(0).nullable().optional(),
  deliverables: z.string().max(2000).nullable().optional(),
  startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  viewsGuarantee: z.coerce.number().int().min(0).nullable().optional(),
  requirements: z.string().max(2000).nullable().optional(),

  staffIds: z.array(z.string().uuid("ID staf tidak valid")).optional(),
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

export const GET = withAuth<{ id: string }>(
  "brief:read",
  async (_req: NextRequest, { session, params }) => {
    const { id } = await params;

    const brief = await prisma.brief.findUnique({
      where: { id },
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
            startDate: true,
            endDate: true,
          },
        },
      },
    });

    if (!brief) {
      return NextResponse.json({ error: "Brief not found" }, { status: 404 });
    }

    const assignees = brief.assignees ?? [];
    const staffAssignees = assignees.map((a) => ({
      id: a.staff.id,
      name: a.staff.name,
      isActive: a.staff.isActive,
    }));

    return NextResponse.json({
      brief: redactBrief(
        {
          ...brief,
          brandName: brief.brand?.name ?? brief.brandName,
          brandContact: brief.contact
            ? formatBrandContactDisplay(brief.contact)
            : brief.brandContact,
          source: brief.leadSource?.name ?? brief.source,
          packageType: brief.package?.name ?? brief.packageType,
          assignedTo:
            staffAssignees.length > 0
              ? staffAssignees.map((s) => s.name).join(", ")
              : brief.assignedTo,
          staffIds: staffAssignees.map((s) => s.id),
          staffAssignees,
          inquiryDate: brief.inquiryDate.toISOString(),
          startDate: brief.startDate?.toISOString() ?? null,
          endDate: brief.endDate?.toISOString() ?? null,
          createdAt: brief.createdAt.toISOString(),
          updatedAt: brief.updatedAt.toISOString(),
          campaign: brief.campaign
            ? {
                id: brief.campaign.id,
                campaignName: brief.campaign.campaignName,
                brandName: brief.campaign.brand?.name ?? brief.campaign.brandName,
                startDate: brief.campaign.startDate.toISOString(),
                endDate: brief.campaign.endDate.toISOString(),
              }
            : null,
        },
        session.user.role
      ),
    });
  },
  { log, errorMessage: "Failed to get brief" }
);

export const PATCH = withAuth<{ id: string }>(
  "brief:write",
  async (req: NextRequest, { params }) => {
    try {
      const { id } = await params;
      const body = await req.json();
      const parsed = patchSchema.parse(body);

      const existing = await prisma.brief.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          startDate: true,
          endDate: true,
          brandId: true,
          brandContactId: true,
          leadSourceId: true,
          packageId: true,
        },
      });
      if (!existing) {
        return NextResponse.json({ error: "Brief not found" }, { status: 404 });
      }

      if (
        parsed.status !== undefined &&
        !isValidBriefStatusTransition(existing.status, parsed.status)
      ) {
        return NextResponse.json(
          { error: getBriefStatusTransitionError(existing.status, parsed.status) },
          { status: 400 }
        );
      }

      const effectiveStartDate =
        parsed.startDate !== undefined
          ? parsed.startDate
            ? new Date(parsed.startDate)
            : null
          : existing.startDate;
      const effectiveEndDate =
        parsed.endDate !== undefined
          ? parsed.endDate
            ? new Date(parsed.endDate)
            : null
          : existing.endDate;
      if (!isValidDateRange(effectiveStartDate, effectiveEndDate)) {
        return NextResponse.json(
          { error: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai" },
          { status: 400 }
        );
      }

      const data: Record<string, unknown> = {};
      let effectiveBrandId = existing.brandId;

      if (parsed.brandId !== undefined) {
        if (parsed.brandId !== existing.brandId) {
          const brand = await resolveActiveBrand(prisma, parsed.brandId);
          data.brandId = brand.id;
          data.brandName = brand.name;
          effectiveBrandId = brand.id;
          // Jika brand berubah dan brandContactId tidak ikut dikirim, reset kontak lama
          if (parsed.brandContactId === undefined) {
            data.brandContactId = null;
            data.brandContact = null;
          }
        } else {
          // Brand sama seperti saat ini: sinkronkan nama terkini (izinkan simpan brief lama yang brand-nya nonaktif)
          const currentBrand = await prisma.brand.findUnique({
            where: { id: parsed.brandId },
            select: { name: true },
          });
          if (currentBrand) data.brandName = currentBrand.name;
        }
      }

      if (parsed.brandContactId !== undefined) {
        if (parsed.brandContactId === null) {
          data.brandContactId = null;
          data.brandContact = null;
        } else if (
          parsed.brandContactId !== existing.brandContactId ||
          effectiveBrandId !== existing.brandId
        ) {
          if (!effectiveBrandId) {
            return NextResponse.json(
              { error: "Pilih brand terlebih dahulu sebelum memilih kontak" },
              { status: 400 }
            );
          }
          const contact = await resolveActiveBrandContact(
            prisma,
            parsed.brandContactId,
            effectiveBrandId
          );
          data.brandContactId = contact.id;
          data.brandContact = formatBrandContactDisplay(contact);
        }
      }

      if (parsed.leadSourceId !== undefined) {
        if (parsed.leadSourceId === null) {
          data.leadSourceId = null;
          data.source = null;
        } else if (parsed.leadSourceId !== existing.leadSourceId) {
          const source = await resolveActiveLeadSource(prisma, parsed.leadSourceId);
          data.leadSourceId = source.id;
          data.source = source.name;
        }
      }

      if (parsed.packageId !== undefined) {
        if (parsed.packageId === null) {
          data.packageId = null;
          data.packageType = null;
        } else if (parsed.packageId !== existing.packageId) {
          const pkg = await resolveActivePackage(prisma, parsed.packageId);
          data.packageId = pkg.id;
          data.packageType = pkg.name;
        }
      }

      let staffList: Array<{ id: string; name: string }> | null = null;
      if (parsed.staffIds !== undefined) {
        // Izinkan mempertahankan staf existing yang mungkin sudah dinonaktifkan; hanya staf baru yg harus aktif
        const uniqueIds = Array.from(new Set(parsed.staffIds));
        if (uniqueIds.length === 0) {
          staffList = [];
          data.assignedTo = null;
        } else {
          const existingAssignees = await prisma.briefAssignee.findMany({
            where: { briefId: id },
            select: { staffId: true },
          });
          const existingSet = new Set(existingAssignees.map((a) => a.staffId));
          const newlyAdded = uniqueIds.filter((sid) => !existingSet.has(sid));
          if (newlyAdded.length > 0) {
            await resolveActiveStaffList(prisma, newlyAdded);
          }
          const allStaff = await prisma.staff.findMany({
            where: { id: { in: uniqueIds } },
            select: { id: true, name: true },
          });
          if (allStaff.length !== uniqueIds.length) {
            return NextResponse.json(
              { error: "Satu atau lebih staf tidak ditemukan" },
              { status: 400 }
            );
          }
          const byId = new Map(allStaff.map((s) => [s.id, s]));
          staffList = uniqueIds.map((sid) => byId.get(sid)!);
          data.assignedTo = staffList.map((s) => s.name).join(", ");
        }
      }

      if (parsed.inquiryDate !== undefined) data.inquiryDate = new Date(parsed.inquiryDate);
      if (parsed.status !== undefined) data.status = parsed.status;
      if (parsed.campaignName !== undefined) data.campaignName = parsed.campaignName;
      if (parsed.description !== undefined) data.description = parsed.description;
      if (parsed.customPrice !== undefined) data.customPrice = parsed.customPrice;
      if (parsed.deliverables !== undefined) data.deliverables = parsed.deliverables;
      if (parsed.startDate !== undefined) {
        data.startDate = parsed.startDate ? new Date(parsed.startDate) : null;
      }
      if (parsed.endDate !== undefined) {
        data.endDate = parsed.endDate ? new Date(parsed.endDate) : null;
      }
      if (parsed.viewsGuarantee !== undefined) data.viewsGuarantee = parsed.viewsGuarantee;
      if (parsed.requirements !== undefined) data.requirements = parsed.requirements;
      if (parsed.internalNotes !== undefined) data.internalNotes = parsed.internalNotes;
      if (parsed.brandNotes !== undefined) data.brandNotes = parsed.brandNotes;

      const brief = await prisma.$transaction(async (tx) => {
        if (staffList !== null) {
          await tx.briefAssignee.deleteMany({ where: { briefId: id } });
          if (staffList.length > 0) {
            await tx.briefAssignee.createMany({
              data: staffList.map((s) => ({ briefId: id, staffId: s.id })),
            });
          }
        }
        return tx.brief.update({
          where: { id },
          data,
        });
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
    } catch (err) {
      const handled = handleMasterDataError(err);
      if (handled) return handled;
      throw err;
    }
  },
  {
    log,
    errorMessage: "Failed to update brief",
    notFoundMessage: "Brief not found",
    useFirstZodMessage: true,
  }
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