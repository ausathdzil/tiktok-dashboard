import { z } from "zod";
import { prisma } from "./prisma";
import { createLogger } from "./logger";

const log = createLogger({ module: "csv-overview-import" });

/**
 * TikTok Studio Overview.csv format:
 * "Date","Video Views","Profile Views","Likes","Comments","Shares"
 * "May 13","22944","273","1617","84","249"
 *
 * Date format: "Month Day" (e.g., "May 13", "April 19") — tahun di-infer.
 */

const rowSchema = z.object({
  dateStr: z.string().min(1),
  videoViews: z.coerce.number().int().nonnegative(),
  profileViews: z.coerce.number().int().nonnegative(),
  likes: z.coerce.number().int().nonnegative(),
  comments: z.coerce.number().int().nonnegative(),
  shares: z.coerce.number().int().nonnegative(),
});

export type ParsedDailyRow = z.infer<typeof rowSchema> & { date: Date };

export interface SkippedCsvRow {
  line: number;
  reason: string;
}

export interface ParseOverviewCsvResult {
  rows: ParsedDailyRow[];
  skipped: SkippedCsvRow[];
}

const MONTHS: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const DATE_PATTERN = /^([A-Za-z]+)\.?\s+(\d{1,2})$/;

/**
 * Parse CSV string ke array of daily metrics dan daftar baris yang dilewati.
 * Year inference: data ordered dari lama → baru, walk backward dari endDate (UTC).
 */
export function parseOverviewCsv(
  csvContent: string,
  endDate: Date = new Date()
): ParseOverviewCsvResult {
  // Strip BOM kalau ada
  const cleaned = csvContent.replace(/^\uFEFF/, "");
  const allLines = cleaned.split(/\r?\n/);
  const nonEmptyCount = allLines.filter((l) => l.trim().length > 0).length;

  if (nonEmptyCount < 2) {
    throw new Error("CSV kosong atau cuma header");
  }

  // Parse semua row dulu (tanpa tahun), pertahankan nomor baris 1-based asli
  const rawRows: {
    line: number;
    monthIdx: number;
    day: number;
    data: Omit<ParsedDailyRow, "date">;
  }[] = [];
  const skipped: SkippedCsvRow[] = [];

  let headerSkipped = false;

  for (let i = 0; i < allLines.length; i++) {
    const lineNum = i + 1;
    const rawLine = allLines[i]!;

    if (!rawLine.trim()) {
      continue;
    }

    if (!headerSkipped) {
      headerSkipped = true;
      continue;
    }

    const cells = parseCsvLine(rawLine);
    if (cells.length < 6) {
      const reason = `Kolom kurang dari 6 (ditemukan ${cells.length})`;
      log.warn({ line: lineNum, columnCount: cells.length, reason }, "Skip invalid row");
      skipped.push({ line: lineNum, reason });
      continue;
    }

    try {
      const parsed = rowSchema.parse({
        dateStr: cells[0],
        videoViews: cells[1],
        profileViews: cells[2],
        likes: cells[3],
        comments: cells[4],
        shares: cells[5],
      });

      const match = parsed.dateStr.trim().match(DATE_PATTERN);
      if (!match) {
        const reason = `Format tanggal tidak valid: "${parsed.dateStr}"`;
        log.warn({ line: lineNum, dateStr: parsed.dateStr, reason }, "Skip invalid row");
        skipped.push({ line: lineNum, reason });
        continue;
      }

      const monthToken = match[1]!;
      const monthIdx = MONTHS[monthToken.toLowerCase()];
      if (monthIdx === undefined) {
        const reason = `Nama bulan tidak dikenal: "${monthToken}"`;
        log.warn({ line: lineNum, dateStr: parsed.dateStr, reason }, "Skip invalid row");
        skipped.push({ line: lineNum, reason });
        continue;
      }

      const day = parseInt(match[2]!, 10);
      if (Number.isNaN(day) || day < 1 || day > 31) {
        const reason = `Tanggal di luar rentang 1..31: ${day}`;
        log.warn({ line: lineNum, dateStr: parsed.dateStr, reason }, "Skip invalid row");
        skipped.push({ line: lineNum, reason });
        continue;
      }

      rawRows.push({
        line: lineNum,
        monthIdx,
        day,
        data: parsed,
      });
    } catch (e) {
      const reason =
        e instanceof z.ZodError
          ? e.issues.map((issue) => `${issue.path.join(".") || "row"}: ${issue.message}`).join("; ")
          : String(e);
      log.warn({ line: lineNum, error: reason }, "Skip invalid row");
      skipped.push({ line: lineNum, reason });
    }
  }

  // Year inference: walk backward dari last row (paling recent)
  const endYear = endDate.getUTCFullYear();
  const result: ParsedDailyRow[] = [];

  let currentYear = endYear;
  let prevMonthIdx: number | null = null;

  for (let i = rawRows.length - 1; i >= 0; i--) {
    const row = rawRows[i]!;

    // Kalau current month > prev month (di iterasi backward) = tahun mundur
    const candidateYear =
      prevMonthIdx !== null && row.monthIdx > prevMonthIdx
        ? currentYear - 1
        : currentYear;

    const date = new Date(Date.UTC(candidateYear, row.monthIdx, row.day));
    const isValidCalendarDate =
      date.getUTCFullYear() === candidateYear &&
      date.getUTCMonth() === row.monthIdx &&
      date.getUTCDate() === row.day;

    if (!isValidCalendarDate) {
      const reason = `Tanggal kalender mustahil: "${row.data.dateStr}" pada tahun ${candidateYear}`;
      log.warn(
        { line: row.line, dateStr: row.data.dateStr, year: candidateYear, reason },
        "Skip impossible calendar date"
      );
      skipped.push({ line: row.line, reason });
      continue;
    }

    currentYear = candidateYear;
    prevMonthIdx = row.monthIdx;
    result.unshift({ ...row.data, date });
  }

  skipped.sort((a, b) => a.line - b.line);
  return { rows: result, skipped };
}

/** Naive CSV parser yang handle quoted fields */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Import parsed rows ke database. Idempotent: upsert by date.
 */
export async function importDailyMetrics(
  rows: ParsedDailyRow[]
): Promise<{ inserted: number; updated: number }> {
  let inserted = 0;
  let updated = 0;

  for (const row of rows) {
    const existing = await prisma.dailyMetric.findUnique({
      where: { date: row.date },
    });

    await prisma.dailyMetric.upsert({
      where: { date: row.date },
      create: {
        date: row.date,
        videoViews: BigInt(row.videoViews),
        profileViews: BigInt(row.profileViews),
        likes: BigInt(row.likes),
        comments: BigInt(row.comments),
        shares: BigInt(row.shares),
      },
      update: {
        videoViews: BigInt(row.videoViews),
        profileViews: BigInt(row.profileViews),
        likes: BigInt(row.likes),
        comments: BigInt(row.comments),
        shares: BigInt(row.shares),
      },
    });

    if (existing) updated++;
    else inserted++;
  }

  log.info({ inserted, updated }, "Imported daily metrics");
  return { inserted, updated };
}

/**
 * Helper: aggregate daily metrics untuk report.
 */
export async function getChannelOverview(opts: { days?: number } = {}) {
  const days = opts.days ?? 365;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const metrics = await prisma.dailyMetric.findMany({
    where: { date: { gte: cutoff } },
    orderBy: { date: "asc" },
  });

  if (metrics.length === 0) {
    return null;
  }

  const totalViews = metrics.reduce((sum, m) => sum + Number(m.videoViews), 0);
  const totalLikes = metrics.reduce((sum, m) => sum + Number(m.likes), 0);
  const totalComments = metrics.reduce((sum, m) => sum + Number(m.comments), 0);
  const totalShares = metrics.reduce((sum, m) => sum + Number(m.shares), 0);
  const totalProfileViews = metrics.reduce((sum, m) => sum + Number(m.profileViews), 0);

  // Last 30 days
  const last30Cutoff = new Date();
  last30Cutoff.setDate(last30Cutoff.getDate() - 30);
  const last30 = metrics.filter((m) => m.date >= last30Cutoff);
  const last30Views = last30.reduce((sum, m) => sum + Number(m.videoViews), 0);

  // Top viral day
  const topDay = metrics.reduce(
    (max, m) => (Number(m.videoViews) > Number(max.videoViews) ? m : max),
    metrics[0]!
  );

  return {
    daysTracked: metrics.length,
    totalViews,
    totalLikes,
    totalComments,
    totalShares,
    totalProfileViews,
    likeRate: totalViews ? (totalLikes / totalViews) * 100 : 0,
    commentRate: totalViews ? (totalComments / totalViews) * 100 : 0,
    shareRate: totalViews ? (totalShares / totalViews) * 100 : 0,
    profileCtr: totalViews ? (totalProfileViews / totalViews) * 100 : 0,
    last30Views,
    avgViewsPerDay: Math.round(totalViews / metrics.length),
    topViralDay: {
      date: topDay.date,
      views: Number(topDay.videoViews),
      likes: Number(topDay.likes),
    },
    timeseries: metrics.map((m) => ({
      date: m.date,
      views: Number(m.videoViews),
      likes: Number(m.likes),
      comments: Number(m.comments),
      shares: Number(m.shares),
    })),
  };
}