import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/campaign-videos/[videoId]" });

export const DELETE = withAuth<{ videoId: string }>(
  "campaign:write",
  async (_req: NextRequest, { params }) => {
    const { videoId } = await params;

    await prisma.campaignVideo.delete({ where: { id: videoId } });

    log.info({ videoId }, "Deleted campaign video");

    return NextResponse.json({ success: true });
  },
  { log, errorMessage: "Failed to delete video", notFoundMessage: "Video not found" }
);
