import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/briefs/stats" });

export const GET = withAuth(
  "brief:read",
  async () => {
    const active = await prisma.brief.count({
      where: {
        status: {
          in: ["INQUIRY", "NEGOTIATING", "CONFIRMED", "ACTIVE"],
        },
      },
    });

    return NextResponse.json({ active });
  },
  { log, errorMessage: "Failed to count active briefs" }
);
