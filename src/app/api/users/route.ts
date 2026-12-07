import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/authz";
import { createLogger } from "@/lib/logger";

const log = createLogger({ module: "api/users" });

export const GET = withAuth(
  "user:list",
  async () => {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        role: true,
      },
      orderBy: { name: "asc" },
    });

    return NextResponse.json({ users });
  },
  { log, errorMessage: "Failed to fetch users" }
);
