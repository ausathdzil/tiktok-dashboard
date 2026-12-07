import { NextRequest, NextResponse } from "next/server";
import { runScrape } from "@/lib/scrape";
import { generateAndSaveRecommendations } from "@/lib/recommendations";
import { env } from "@/lib/env";
import { createLogger } from "@/lib/logger";
import { GENERIC_SERVER_ERROR, verifyBearerToken } from "@/lib/authz";

const log = createLogger({ module: "api/cron" });

// Increase Vercel function timeout for cron (max 60s on Hobby, 300s on Pro)
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  // Verify Vercel Cron secret atau manual secret (constant-time comparison)
  const authHeader = req.headers.get("authorization");

  if (!verifyBearerToken(authHeader, env.CRON_SECRET)) {
    log.warn({ ip: req.headers.get("x-forwarded-for") }, "Unauthorized cron call");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    log.info("Cron job started");

    const scrapeResult = await runScrape({ limit: 50 });
    await generateAndSaveRecommendations();

    log.info(scrapeResult, "Cron job completed");

    return NextResponse.json({
      ok: true,
      timestamp: new Date().toISOString(),
      ...scrapeResult,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error({ error: msg }, "Cron job failed");
    return NextResponse.json(
      {
        error: GENERIC_SERVER_ERROR,
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
