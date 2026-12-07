import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";

import { parseOverviewCsv, importDailyMetrics } from "@/lib/csv-overview-import";
import { createLogger } from "@/lib/logger";
import { getSessionOrThrow, requireRole, handleAuthError } from "@/lib/auth-helpers";

const log = createLogger({ module: "api/import-overview" });

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionOrThrow();
    requireRole(session, [Role.ADMIN]);
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }

    if (!file.name.toLowerCase().endsWith(".csv")) {
      return NextResponse.json({ error: "File harus .csv" }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      const limitMb = MAX_FILE_SIZE_BYTES / 1024 / 1024;
      const actualMb = (file.size / 1024 / 1024).toFixed(2);
      return NextResponse.json(
        { error: `File terlalu besar (${actualMb} MB). Maksimal ${limitMb} MB.` },
        { status: 413 }
      );
    }

    const csvContent = await file.text();
    let parsed: ReturnType<typeof parseOverviewCsv>;
    try {
      parsed = parseOverviewCsv(csvContent);
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      log.warn({ error: msg }, "CSV parse failed");
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const { rows, skipped } = parsed;

    if (rows.length === 0) {
      log.warn({ skippedCount: skipped.length, skipped }, "Import skipped all rows");
      return NextResponse.json(
        { error: "No valid rows found", skippedCount: skipped.length, skipped },
        { status: 400 }
      );
    }

    const result = await importDailyMetrics(rows);

    log.info(
      { ...result, totalParsed: rows.length, skippedCount: skipped.length },
      "Import success"
    );

    return NextResponse.json({
      success: true,
      totalParsed: rows.length,
      inserted: result.inserted,
      updated: result.updated,
      skippedCount: skipped.length,
      skipped,
      dateRange: {
        from: rows[0]!.date.toISOString().slice(0, 10),
        to: rows[rows.length - 1]!.date.toISOString().slice(0, 10),
      },
    });
  } catch (err) {
    const authResp = handleAuthError(err);
    if (authResp) return authResp;
    const msg = err instanceof Error ? err.message : String(err);
    log.error({ error: msg }, "Import failed");
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}