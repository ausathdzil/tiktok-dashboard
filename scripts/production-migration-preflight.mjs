// Read-only release checks for parameterized Production DB migrations (#9).
// This file NEVER resolves, mutates, or applies migrations.
import { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_PRODUCTION_REF = "qwsjbmaaexmzximstzqz";
const DEFAULT_PREVIEW_REF = "vacjzdfggjsssxerklbg";
const MIGRATION_NAME_REGEX = /^\d{14}_[a-z0-9_]+$/;

export class GateError extends Error {}

function requireGate(condition, message) {
  if (!condition) throw new GateError(message);
}

/**
 * Parse comma- or whitespace-separated allowlist of Prisma migration folder names.
 */
export function parseExpectedMigrations(raw) {
  requireGate(typeof raw === "string" && raw.trim().length > 0, "EXPECTED_MIGRATIONS is required");
  const items = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  requireGate(items.length > 0, "EXPECTED_MIGRATIONS must contain at least one migration name");
  const seen = new Set();
  for (const name of items) {
    requireGate(
      MIGRATION_NAME_REGEX.test(name),
      `Invalid migration name format: ${name} (expected YYYYMMDDHHMMSS_name)`
    );
    requireGate(!seen.has(name), `Duplicate migration in EXPECTED_MIGRATIONS: ${name}`);
    seen.add(name);
  }
  return items;
}

/**
 * Verify both DATABASE_URL and DIRECT_URL target the expected Production Supabase
 * instance over TLS on direct/session port 5432, and explicitly reject Preview DBs.
 */
export function verifyIdentity(environment) {
  requireGate(
    !environment.PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK,
    "Advisory-lock bypass is forbidden"
  );
  const prodRef = (environment.PRODUCTION_SUPABASE_REF || DEFAULT_PRODUCTION_REF).trim();
  const previewRef = (environment.PREVIEW_SUPABASE_REF || DEFAULT_PREVIEW_REF).trim();
  requireGate(prodRef.length > 0 && prodRef !== previewRef, "Invalid Supabase project refs");

  for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
    let url;
    try {
      url = new URL(environment[name]);
    } catch {
      throw new GateError(`${name}: missing/invalid URL (value suppressed)`);
    }
    let decoded;
    try {
      decoded = decodeURIComponent(url.href);
    } catch {
      throw new GateError(`${name}: invalid encoding`);
    }
    const pooled =
      /^aws-\d+-ap-southeast-1\.pooler\.supabase\.com$/.test(url.hostname) &&
      decodeURIComponent(url.username) === `postgres.${prodRef}`;
    const direct =
      url.hostname === `db.${prodRef}.supabase.co` &&
      decodeURIComponent(url.username) === "postgres";

    requireGate(
      !decoded.includes(previewRef) && (pooled || direct),
      `${name}: Production identity check failed`
    );
    requireGate(
      ["postgres:", "postgresql:"].includes(url.protocol) && Boolean(url.password),
      `${name}: PostgreSQL credential configuration invalid`
    );
    requireGate(
      (url.port || "5432") === "5432",
      `${name}: only direct/session port 5432 is allowed (never 6543 transaction pooler)`
    );
    requireGate(url.pathname === "/postgres", `${name}: unexpected database name`);
    requireGate(
      ["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode")),
      `${name}: TLS (sslmode=require|verify-ca|verify-full) is required`
    );
    requireGate(
      !url.searchParams.has("pgbouncer"),
      `${name}: transaction-pooling (pgbouncer) parameter is forbidden`
    );
    requireGate(
      !url.searchParams.has("options") && !url.searchParams.has("sslaccept"),
      `${name}: unreviewed connection options forbidden`
    );
    requireGate(
      !url.searchParams.has("schema") || url.searchParams.get("schema") === "public",
      `${name}: unexpected schema`
    );
    const allowed = new Set([
      "sslmode",
      "schema",
      "connection_limit",
      "pool_timeout",
      "connect_timeout",
      "socket_timeout",
    ]);
    const keys = [...url.searchParams.keys()];
    requireGate(
      keys.every((key) => allowed.has(key)) && new Set(keys).size === keys.length,
      `${name}: unknown or duplicate connection parameters`
    );
  }
}

function listRepositoryMigrations(migrationsDir = "prisma/migrations") {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function migrationSql(name, migrationsDir = "prisma/migrations") {
  return readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
}

/**
 * Verify all allowlisted migrations exist in prisma/migrations and contain non-empty SQL.
 */
export function verifyRepository(expectedMigrations, migrationsDir = "prisma/migrations") {
  const repoMigrations = listRepositoryMigrations(migrationsDir);
  requireGate(repoMigrations.length > 0, "No migrations found in prisma/migrations");
  for (const name of repoMigrations) {
    requireGate(MIGRATION_NAME_REGEX.test(name), `Unexpected migration directory: ${name}`);
    const sqlPath = join(migrationsDir, name, "migration.sql");
    requireGate(existsSync(sqlPath), `Missing migration.sql for ${name}`);
    requireGate(readFileSync(sqlPath, "utf8").trim().length > 0, `Empty migration.sql for ${name}`);
  }
  const repoSet = new Set(repoMigrations);
  for (const expected of expectedMigrations) {
    requireGate(
      repoSet.has(expected),
      `Allowlisted migration not found in repository: ${expected}`
    );
  }
  return repoMigrations;
}

/**
 * Verify _prisma_migrations ledger integrity (completion, checksums, exact pending set).
 */
export function verifyLedger(
  rows,
  stage,
  expectedMigrations,
  repoMigrations,
  migrationsDir = "prisma/migrations"
) {
  const expectedSet = new Set(expectedMigrations);
  const expectedApplied =
    stage === "before"
      ? repoMigrations.filter((name) => !expectedSet.has(name))
      : repoMigrations;

  requireGate(
    rows.length === expectedApplied.length,
    `Ledger count differs (${stage}): expected ${expectedApplied.length}, actual ${rows.length}`
  );

  const actualNames = rows.map((row) => row.migration_name).sort();
  requireGate(
    JSON.stringify(actualNames) === JSON.stringify([...expectedApplied].sort()),
    `Unexpected, duplicate, or missing migration record in ledger (${stage})`
  );

  for (const row of rows) {
    requireGate(
      Boolean(row.finished_at) && !row.rolled_back_at,
      `Incomplete or rolled-back migration in ledger: ${row.migration_name}`
    );
    const stepCount = Number(row.applied_steps_count);
    requireGate(
      Number.isInteger(stepCount) && stepCount >= 0,
      `Unexpected step count for ${row.migration_name}`
    );
    const sql = migrationSql(row.migration_name, migrationsDir);
    const lf = sql.replace(/\r\n/g, "\n");
    const hashes = [sql, lf, lf.replace(/\n/g, "\r\n")].map((value) =>
      createHash("sha256").update(value).digest("hex")
    );
    requireGate(
      hashes.includes(row.checksum),
      `Migration checksum mismatch: ${row.migration_name}`
    );
  }
}

/**
 * Verify `prisma migrate status` matches expected pending allowlist (before) or up-to-date (final).
 */
export function verifyStatusOutput(stage, result, expectedMigrations) {
  const pending = stage === "before" ? [...expectedMigrations].sort() : [];
  const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  requireGate(
    !result.error && result.status === (pending.length ? 1 : 0),
    `Prisma status failed or returned unexpected exit code during ${stage} (raw output suppressed)`
  );
  requireGate(
    !/\bP\d{4}\b|Error:|failed migrations|diverge|modified after/i.test(text),
    "Prisma status reported an error or migration history conflict (raw output suppressed)"
  );
  const foundNames = [...new Set(text.match(/\b\d{14}_[a-z0-9_]+\b/g) ?? [])].sort();
  requireGate(
    JSON.stringify(foundNames) === JSON.stringify(pending),
    `Prisma pending migrations differ from allowlist: expected=[${pending.join(", ")}], actual=[${foundNames.join(", ")}]`
  );
  requireGate(
    pending.length
      ? /Following migration.*not yet been applied/s.test(text)
      : /Database schema is up to date/.test(text),
    `Prisma status did not confirm expected ${stage} state`
  );
  console.log(`PRISMA STATUS (${stage}): PASS; pending=${pending.join(", ") || "none"}`);
}

/**
 * Verify `prisma migrate deploy` applied the exact allowlisted migrations and nothing else.
 */
export function verifyDeployOutput(result, expectedMigrations) {
  const expectedSorted = [...expectedMigrations].sort();
  const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const summary = text.match(
    /The following migration\(s\) have been applied:\s*([\s\S]*?)All migrations have been successfully applied\./
  );
  const applied = [...new Set(summary?.[1].match(/\b\d{14}_[a-z0-9_]+\b/g) ?? [])].sort();
  const attempted = [...text.matchAll(/Applying migration `([^`]+)`/g)].map(
    (match) => match[1]
  );
  const expectedSet = new Set(expectedSorted);
  requireGate(
    !result.error &&
      result.status === 0 &&
      JSON.stringify(applied) === JSON.stringify(expectedSorted) &&
      attempted.length === expectedSorted.length &&
      attempted.every((name) => expectedSet.has(name)),
    "Deploy failed or applied an unexpected migration; inspect live ledger immediately (raw output suppressed)"
  );
}

/**
 * Verify no existing business tables lost rows during migration.
 */
export function verifyCountRetention(beforeCounts, afterCounts) {
  for (const [table, beforeCount] of Object.entries(beforeCounts)) {
    requireGate(
      Object.prototype.hasOwnProperty.call(afterCounts, table),
      `Table missing after migration: ${table}`
    );
    const afterCount = afterCounts[table];
    requireGate(
      typeof afterCount === "number" && afterCount >= beforeCount,
      `Row count decreased on table "${table}": before=${beforeCount}, after=${afterCount}`
    );
  }
}

async function capturePublicTableCounts(tx) {
  const tables = await tx.$queryRawUnsafe(`
    SELECT tablename::text AS name
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `);
  const counts = {};
  for (const { name } of tables) {
    requireGate(/^[a-zA-Z0-9_]+$/.test(name), `Unexpected table identifier: ${name}`);
    const [row] = await tx.$queryRawUnsafe(
      `SELECT count(*)::text AS count FROM public."${name}"`
    );
    counts[name] = Number(row.count);
  }
  return counts;
}

function verifyStatus(stage, expectedMigrations) {
  const result = spawnSync(
    "timeout",
    [
      "--signal=TERM",
      "--kill-after=15s",
      "90s",
      "pnpm",
      "exec",
      "prisma",
      "migrate",
      "status",
    ],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }
  );
  verifyStatusOutput(stage, result, expectedMigrations);
}

async function main() {
  const stage = process.argv[2];
  requireGate(
    ["identity", "before", "final"].includes(stage),
    "Explicit verification stage required: identity | before | final"
  );
  verifyIdentity(process.env);
  console.log("PRODUCTION DB IDENTITY: PASS");
  if (stage === "identity") return;

  const expectedMigrations = parseExpectedMigrations(process.env.EXPECTED_MIGRATIONS || "");
  const repoMigrations = verifyRepository(expectedMigrations);
  verifyStatus(stage, expectedMigrations);

  const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL, log: [] });
  try {
    const snapshot = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const [mode] = await tx.$queryRawUnsafe(
          "SELECT current_setting('transaction_read_only') AS mode"
        );
        requireGate(mode.mode === "on", "Read-only transaction guard failed");

        const ledger = await tx.$queryRawUnsafe(`
          SELECT migration_name, checksum, finished_at, applied_steps_count, rolled_back_at
          FROM public._prisma_migrations
          ORDER BY started_at
        `);
        const counts = await capturePublicTableCounts(tx);
        return { ledger, counts };
      },
      { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 60000 }
    );

    verifyLedger(snapshot.ledger, stage, expectedMigrations, repoMigrations);

    const baselineDir = process.env.RUNNER_TEMP || "/tmp";
    const baselinePath = join(baselineDir, "production-migration-counts.json");

    if (stage === "before") {
      writeFileSync(baselinePath, JSON.stringify(snapshot.counts), { mode: 0o600 });
    } else if (stage === "final") {
      requireGate(existsSync(baselinePath), "Missing pre-migration row count snapshot");
      const beforeCounts = JSON.parse(readFileSync(baselinePath, "utf8"));
      verifyCountRetention(beforeCounts, snapshot.counts);
    }

    console.log(`LEDGER & ROW COUNTS (${stage}): PASS`);
    for (const [table, count] of Object.entries(snapshot.counts)) {
      console.log(`  ${table}: ${count}`);
    }

    if (process.env.GITHUB_STEP_SUMMARY) {
      const rowsSummary = Object.entries(snapshot.counts)
        .map(([table, count]) => `| \`${table}\` | ${count} |`)
        .join("\n");
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `\n### Database verification: \`${stage}\` — PASS\n\n` +
          `Applied ledger records: **${snapshot.ledger.length}** · Allowlisted migrations: \`${expectedMigrations.join(", ")}\`\n\n` +
          `| Table | Rows |\n|---|---:|\n${rowsSummary}\n`
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

// Importing the pure checks for unit tests / offline audit never connects to a database.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Never log a Prisma/native error object: it can contain SQL or credentials.
    const safe =
      error instanceof GateError
        ? error.message
        : "Database verification failed; raw diagnostics suppressed";
    console.error(`FAIL: ${safe}`);
    process.exitCode = 1;
  });
}
