import { describe, expect, it } from "vitest";
import {
  GateError,
  parseExpectedMigrations,
  verifyCountRetention,
  verifyDeployOutput,
  verifyIdentity,
  verifyRepository,
  verifyStatusOutput,
} from "../../scripts/production-migration-preflight.mjs";

describe("production-migration-preflight generalized gates (#9)", () => {
  it("parses comma/whitespace-separated expected migrations and rejects invalid/duplicate names", () => {
    expect(
      parseExpectedMigrations(
        "20261206125523_add_master_data_expand_backfill, 20261207180000_contract_drop_legacy_master_columns"
      )
    ).toEqual([
      "20261206125523_add_master_data_expand_backfill",
      "20261207180000_contract_drop_legacy_master_columns",
    ]);

    expect(() => parseExpectedMigrations("")).toThrow(GateError);
    expect(() => parseExpectedMigrations("not_a_timestamp")).toThrow(GateError);
    expect(() =>
      parseExpectedMigrations(
        "20261207180000_contract_drop_legacy_master_columns,20261207180000_contract_drop_legacy_master_columns"
      )
    ).toThrow(GateError);
  });

  it("verifies repository contains Migration B and rejects unknown migration names", () => {
    const repoMigrations = verifyRepository([
      "20261207180000_contract_drop_legacy_master_columns",
    ]);
    expect(repoMigrations).toContain(
      "20261207180000_contract_drop_legacy_master_columns"
    );

    expect(() =>
      verifyRepository(["20990101000000_nonexistent_migration"])
    ).toThrow(GateError);
  });

  it("enforces production DB identity, TLS, direct port 5432, and rejects preview DB / pgbouncer", () => {
    const validEnv = {
      DATABASE_URL:
        "postgresql://postgres.qwsjbmaaexmzximstzqz:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require",
      DIRECT_URL:
        "postgresql://postgres:secret@db.qwsjbmaaexmzximstzqz.supabase.co:5432/postgres?sslmode=require",
    };
    expect(() => verifyIdentity(validEnv)).not.toThrow();

    // Reject preview ref
    expect(() =>
      verifyIdentity({
        ...validEnv,
        DIRECT_URL:
          "postgresql://postgres:secret@db.vacjzdfggjsssxerklbg.supabase.co:5432/postgres?sslmode=require",
      })
    ).toThrow(GateError);

    // Reject transaction pooler port 6543 / pgbouncer
    expect(() =>
      verifyIdentity({
        ...validEnv,
        DATABASE_URL:
          "postgresql://postgres.qwsjbmaaexmzximstzqz:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true",
      })
    ).toThrow(GateError);

    // Reject missing TLS
    expect(() =>
      verifyIdentity({
        ...validEnv,
        DIRECT_URL:
          "postgresql://postgres:secret@db.qwsjbmaaexmzximstzqz.supabase.co:5432/postgres",
      })
    ).toThrow(GateError);

    // Reject advisory-lock bypass
    expect(() =>
      verifyIdentity({
        ...validEnv,
        PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "1",
      })
    ).toThrow(GateError);
  });

  it("validates prisma migrate status and deploy outputs against exact allowlisted migrations", () => {
    const expected = ["20261207180000_contract_drop_legacy_master_columns"];

    expect(() =>
      verifyStatusOutput(
        "before",
        {
          status: 1,
          stdout:
            "Following migration have not yet been applied:\n20261207180000_contract_drop_legacy_master_columns\n",
          stderr: "",
        },
        expected
      )
    ).not.toThrow();

    // Reject extra unapproved pending migration
    expect(() =>
      verifyStatusOutput(
        "before",
        {
          status: 1,
          stdout:
            "Following migrations have not yet been applied:\n20261207180000_contract_drop_legacy_master_columns\n20261208000000_unapproved_extra\n",
          stderr: "",
        },
        expected
      )
    ).toThrow(GateError);

    expect(() =>
      verifyStatusOutput(
        "final",
        { status: 0, stdout: "Database schema is up to date!\n", stderr: "" },
        expected
      )
    ).not.toThrow();

    expect(() =>
      verifyDeployOutput(
        {
          status: 0,
          stdout:
            "Applying migration `20261207180000_contract_drop_legacy_master_columns`\n\n" +
            "The following migration(s) have been applied:\n\nmigrations/\n  └─ 20261207180000_contract_drop_legacy_master_columns/\n    └─ migration.sql\n\nAll migrations have been successfully applied.\n",
          stderr: "",
        },
        expected
      )
    ).not.toThrow();

    expect(() =>
      verifyDeployOutput(
        {
          status: 0,
          stdout:
            "Applying migration `20261207180000_contract_drop_legacy_master_columns`\n" +
            "Applying migration `20261208000000_extra`\n" +
            "The following migration(s) have been applied:\n20261207180000_contract_drop_legacy_master_columns\n20261208000000_extra\nAll migrations have been successfully applied.",
          stderr: "",
        },
        expected
      )
    ).toThrow(GateError);
  });

  it("verifies row-count retention before vs after migration", () => {
    expect(() =>
      verifyCountRetention(
        { users: 4, briefs: 5, campaigns: 6, brands: 3 },
        { users: 4, briefs: 5, campaigns: 6, brands: 4, staff: 5 }
      )
    ).not.toThrow();

    expect(() =>
      verifyCountRetention(
        { users: 4, briefs: 5 },
        { users: 4, briefs: 4 }
      )
    ).toThrow(GateError);

    expect(() =>
      verifyCountRetention({ users: 4, briefs: 5 }, { users: 4 })
    ).toThrow(GateError);
  });
});
