import { NextResponse } from "next/server";

import { runScrape } from "@/lib/scrape";
import { generateAndSaveRecommendations } from "@/lib/recommendations";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";

const log = createLogger({ module: "api/refresh" });

// In-memory rate limit: cuma boleh refresh tiap 60 detik
// Cocok untuk single-user MVP. Untuk multi-user pakai Redis.
let lastRefreshAt = 0;
const RATE_LIMIT_MS = 60_000;

export const POST = withAuth(
  "analytics:refresh",
  async (_req, { session }) => {
    const now = Date.now();
    const secondsSince = (now - lastRefreshAt) / 1000;

    if (secondsSince < RATE_LIMIT_MS / 1000) {
      const waitSec = Math.ceil(RATE_LIMIT_MS / 1000 - secondsSince);
      return NextResponse.json(
        { error: `Rate limited. Wait ${waitSec}s before next refresh.` },
        { status: 429 }
      );
    }

    lastRefreshAt = now;

    log.info({ user: session.user.email }, "Manual refresh triggered");

    const result = await runScrape({ limit: 50 });
    await generateAndSaveRecommendations();

    return NextResponse.json({
      ok: true,
      ...result,
    });
  },
  { log, errorMessage: "Refresh failed" }
);
