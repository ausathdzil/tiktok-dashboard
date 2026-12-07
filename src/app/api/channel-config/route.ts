import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/channel-config" });

const locationSchema = z.object({
  name: z.string().min(1).max(50),
  percent: z.number().min(0).max(100),
});

const configSchema = z.object({
  channelName: z.string().min(1).max(100),
  channelHandle: z.string().min(1).max(100),
  totalFollowers: z.coerce.number().int().nonnegative().default(0),
  femalePercent: z.coerce.number().min(0).max(100).default(0),
  malePercent: z.coerce.number().min(0).max(100).default(0),
  age18_24Percent: z.coerce.number().min(0).max(100).default(0),
  age25_34Percent: z.coerce.number().min(0).max(100).default(0),
  age35plusPercent: z.coerce.number().min(0).max(100).default(0),
  topLocations: z.array(locationSchema).max(10).default([]),
  brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#DC2626"),
  tagline: z.string().max(200).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.femalePercent + data.malePercent > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["malePercent"],
      message: "Total persentase gender (female + male) tidak boleh melebihi 100%",
    });
  }
  if (data.age18_24Percent + data.age25_34Percent + data.age35plusPercent > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["age35plusPercent"],
      message: "Total persentase kelompok usia tidak boleh melebihi 100%",
    });
  }
  if (data.topLocations.reduce((sum, loc) => sum + loc.percent, 0) > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["topLocations"],
      message: "Total persentase lokasi teratas tidak boleh melebihi 100%",
    });
  }
});

export const GET = withAuth(
  "channel:manage",
  async () => {
    // ChannelConfig is singleton (1 row only for CAU)
    const config = await prisma.channelConfig.findFirst({
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json({ config });
  },
  { log, errorMessage: "Failed to fetch config" }
);

export const POST = withAuth(
  "channel:manage",
  async (req: NextRequest) => {
    const body = await req.json();
    const parsed = configSchema.parse(body);

    // Upsert: kalau udah ada config, update; kalau belum, create
    const existing = await prisma.channelConfig.findFirst();

    const data = {
      ...parsed,
      topLocations: parsed.topLocations,
      tagline: parsed.tagline ?? null,
    };

    const config = existing
      ? await prisma.channelConfig.update({
          where: { id: existing.id },
          data,
        })
      : await prisma.channelConfig.create({ data });

    log.info({ id: config.id }, "Saved channel config");

    return NextResponse.json({ success: true, config });
  },
  { log, errorMessage: "Failed to save config", useFirstZodMessage: true }
);