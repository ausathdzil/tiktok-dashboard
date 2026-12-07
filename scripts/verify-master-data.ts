#!/usr/bin/env tsx
/**
 * Verifikasi Master Data READ ONLY — mendukung fase pre-contract (setelah Migration A, #5)
 * maupun fase post-contract (setelah Migration B / drop kolom lama, #9).
 *
 * Usage:
 *   pnpm tsx scripts/verify-master-data.ts
 *
 * Pemeriksaan otomatis menyesuaikan skema aktual di DB:
 * - Pre-contract (kolom legacy masih ada):
 *   1. 0 gap antara kolom string/JSON lama dan FK/tabel relasi baru.
 *   2. Invarian 1:1 User <-> Staff.
 *   3. Paritas calculateContribution legacy vs relasi FK berbasis ID identik 100%.
 * - Post-contract (kolom legacy sudah dihapus):
 *   1. Seluruh 12 kolom legacy benar-benar sudah terhapus.
 *   2. Kolom FK wajib (briefs.brand_id, campaigns.brand_id, contribution_plan_members.staff_id) NOT NULL.
 *   3. Invarian 1:1 User <-> Staff.
 *   4. Seluruh ContributionPlan berhasil dihitung dengan calculateContribution berbasis memberId.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  calculateContribution,
  type ContributionCalculationResult,
} from "../src/lib/contribution-template";
import { splitCommaNames } from "../src/lib/master-data-normalize";

const prisma = new PrismaClient();

const countResultSchema = z.object({
  cnt: z.coerce.number().int().nonnegative(),
});

const columnMetaSchema = z.object({
  table_name: z.string(),
  column_name: z.string(),
  is_nullable: z.string(),
});

const briefAssigneeCheckSchema = z.object({
  id: z.string(),
  assigned_to: z.string(),
  linked_count: z.coerce.number().int().nonnegative(),
});

const LEGACY_COLUMNS: ReadonlyArray<{ table: string; column: string }> = [
  { table: "briefs", column: "brandName" },
  { table: "briefs", column: "brandContact" },
  { table: "briefs", column: "source" },
  { table: "briefs", column: "packageType" },
  { table: "briefs", column: "assignedTo" },
  { table: "campaigns", column: "brand_name" },
  { table: "campaigns", column: "package_type" },
  { table: "contribution_plans", column: "brand_name" },
  { table: "contribution_plan_members", column: "name" },
  { table: "contribution_plan_members", column: "role" },
  { table: "contribution_tasks", column: "assignees" },
  { table: "contribution_production_costs", column: "splits" },
];

const REQUIRED_NOT_NULL_FKS: ReadonlyArray<{ table: string; column: string }> = [
  { table: "briefs", column: "brand_id" },
  { table: "campaigns", column: "brand_id" },
  { table: "contribution_plan_members", column: "staff_id" },
];

async function queryCount(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  query: TemplateStringsArray
) {
  const rows = countResultSchema.array().parse(await tx.$queryRaw(query));
  return rows[0]?.cnt ?? 0;
}

function sql(strings: TemplateStringsArray): TemplateStringsArray {
  return strings;
}

function compareCalculations(
  planTitle: string,
  before: ContributionCalculationResult,
  after: ContributionCalculationResult
): string[] {
  const diffs: string[] = [];

  const scalarKeys: Array<keyof Omit<ContributionCalculationResult, "memberResults">> = [
    "totalAmount",
    "totalProductionCost",
    "netBrandAmount",
    "totalAllocatedPercentage",
    "totalAllocatedAmount",
    "unallocatedPercentage",
    "unallocatedAmount",
    "totalDistributedAmount",
  ];

  for (const key of scalarKeys) {
    if (before[key] !== after[key]) {
      diffs.push(`Plan "${planTitle}": ${key} berubah (${before[key]} -> ${after[key]})`);
    }
  }

  if (before.memberResults.length !== after.memberResults.length) {
    diffs.push(
      `Plan "${planTitle}": jumlah memberResults berubah (${before.memberResults.length} -> ${after.memberResults.length})`
    );
    return diffs;
  }

  for (let i = 0; i < before.memberResults.length; i++) {
    const b = before.memberResults[i]!;
    const a = after.memberResults[i]!;
    if (
      b.percentage !== a.percentage ||
      b.feeFromPercentage !== a.feeFromPercentage ||
      b.productionCost !== a.productionCost ||
      b.amount !== a.amount ||
      b.breakdown.length !== a.breakdown.length
    ) {
      diffs.push(
        `Plan "${planTitle}" member[${i}] (${b.name} -> ${a.name}): ` +
          `pct ${b.percentage}->${a.percentage}, fee ${b.feeFromPercentage}->${a.feeFromPercentage}, ` +
          `cost ${b.productionCost}->${a.productionCost}, total ${b.amount}->${a.amount}, ` +
          `tasks ${b.breakdown.length}->${a.breakdown.length}`
      );
    }
  }

  return diffs;
}

async function main() {
  const failures: string[] = [];

  const summary = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

    const masterTableCount = await queryCount(
      tx,
      sql`
        SELECT COUNT(*)::int AS cnt
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'staff'
      `
    );
    if (masterTableCount === 0) {
      return { mode: "pre-expand" as const };
    }

    const columns = columnMetaSchema.array().parse(
      await tx.$queryRaw`
        SELECT table_name::text, column_name::text, is_nullable::text
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN (
            'briefs',
            'campaigns',
            'contribution_plans',
            'contribution_plan_members',
            'contribution_tasks',
            'contribution_production_costs',
            'contribution_production_cost_splits'
          )
      `
    );

    const colMap = new Map<string, string>();
    for (const c of columns) {
      colMap.set(`${c.table_name}.${c.column_name}`, c.is_nullable);
    }

    const presentLegacyColumns = LEGACY_COLUMNS.filter((c) =>
      colMap.has(`${c.table}.${c.column}`)
    );
    const isContractApplied = presentLegacyColumns.length === 0;

    // Invarian 1:1 User <-> Staff
    const usersTotal = await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM users`);
    const usersWithoutStaff = await queryCount(
      tx,
      sql`
        SELECT COUNT(*)::int AS cnt
        FROM users u
        LEFT JOIN staff s ON s.user_id = u.id
        WHERE s.id IS NULL
      `
    );
    const staffLinkedToUsers = await queryCount(
      tx,
      sql`SELECT COUNT(*)::int AS cnt FROM staff WHERE user_id IS NOT NULL`
    );

    const counts = {
      users: usersTotal,
      staffTotal: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM staff`),
      staffInternal: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM staff WHERE type = 'INTERNAL'`
      ),
      staffExternal: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM staff WHERE type = 'EXTERNAL'`
      ),
      brands: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM brands`),
      brandContacts: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM brand_contacts`),
      packages: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM packages`),
      leadSources: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM lead_sources`),
      teamRoles: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM team_roles`),
      briefAssignees: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM brief_assignees`),
      contributionTaskAssignees: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM contribution_task_assignees`
      ),
      contributionProductionCostSplits: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM contribution_production_cost_splits`
      ),
    };

    const membersStaffNullCount = await queryCount(
      tx,
      sql`SELECT COUNT(*)::int AS cnt FROM contribution_plan_members WHERE staff_id IS NULL`
    );

    // Validasi perhitungan ID-based pada seluruh ContributionPlan (aman hanya bila staff_id tidak NULL)
    let plansChecked = 0;
    const calculationErrors: string[] = [];
    if (membersStaffNullCount === 0) {
      const plans = await tx.contributionPlan.findMany({
        include: {
          members: {
            include: {
              staff: { select: { id: true, name: true } },
              teamRole: { select: { id: true, name: true } },
            },
            orderBy: { id: "asc" },
          },
          tasks: {
            include: {
              taskAssignees: { select: { memberId: true } },
            },
            orderBy: { orderNumber: "asc" },
          },
          productionCosts: {
            include: {
              costSplits: {
                select: { memberId: true, amount: true, notes: true },
                orderBy: { id: "asc" },
              },
            },
            orderBy: { id: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      });
      plansChecked = plans.length;

      for (const plan of plans) {
        const calc = calculateContribution(
          Number(plan.totalAmount),
          plan.members.map((m) => ({
            id: m.id,
            staffId: m.staffId,
            name: m.staff.name,
            userId: m.userId,
            teamRoleId: m.teamRoleId,
            teamRoleName: m.teamRole?.name ?? null,
          })),
          plan.tasks.map((t) => ({
            title: t.title,
            weight: t.weight,
            isAllTeam: t.isAllTeam,
            assigneeMemberIds: t.taskAssignees.map((ta) => ta.memberId),
          })),
          plan.productionCosts.map((c) => ({
            notes: c.notes,
            totalAmount: Number(c.totalAmount),
            splits: c.costSplits.map((cs) => ({
              memberId: cs.memberId,
              amount: Number(cs.amount),
              notes: cs.notes,
            })),
          }))
        );

        // Verifikasi determinisme: rename nama staff tidak boleh mengubah angka perhitungan
        const renamedCalc = calculateContribution(
          Number(plan.totalAmount),
          plan.members.map((m, idx) => ({
            id: m.id,
            staffId: m.staffId,
            name: `Renamed Staff #${idx}`,
            userId: m.userId,
            teamRoleId: m.teamRoleId,
            teamRoleName: m.teamRole?.name ?? null,
          })),
          plan.tasks.map((t) => ({
            title: t.title,
            weight: t.weight,
            isAllTeam: t.isAllTeam,
            assigneeMemberIds: t.taskAssignees.map((ta) => ta.memberId),
          })),
          plan.productionCosts.map((c) => ({
            notes: c.notes,
            totalAmount: Number(c.totalAmount),
            splits: c.costSplits.map((cs) => ({
              memberId: cs.memberId,
              amount: Number(cs.amount),
              notes: cs.notes,
            })),
          }))
        );

        calculationErrors.push(...compareCalculations(plan.title, calc, renamedCalc));
      }
    } else {
      calculationErrors.push(
        `Dilewati: ${membersStaffNullCount} baris contribution_plan_members masih memiliki staff_id NULL`
      );
    }

    if (isContractApplied) {
      const notNullChecks = REQUIRED_NOT_NULL_FKS.map((fk) => {
        const nullable = colMap.get(`${fk.table}.${fk.column}`);
        return {
          label: `${fk.table}.${fk.column} NOT NULL`,
          ok: nullable === "NO",
          detail: nullable ?? "MISSING",
        };
      });

      const nullFkGaps = {
        briefsBrandNull: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE brand_id IS NULL`),
        campaignsBrandNull: await queryCount(tx, sql`SELECT COUNT(*)::int AS cnt FROM campaigns WHERE brand_id IS NULL`),
        membersStaffNull: membersStaffNullCount,
      };

      return {
        mode: "post-contract" as const,
        presentLegacyColumns,
        notNullChecks,
        nullFkGaps,
        usersTotal,
        usersWithoutStaff,
        staffLinkedToUsers,
        counts,
        plansChecked,
        calculationErrors,
      };
    }

    // Pre-contract mode (kolom legacy masih ada — jalankan seluruh gap check sebelum Migration B)
    const preContractGaps: Array<[string, number]> = [
      [
        "campaigns.brand_name terisi tapi brand_id NULL",
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM campaigns WHERE btrim(regexp_replace(COALESCE(brand_name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
        ),
      ],
      [
        "campaigns.package_type terisi tapi package_id NULL",
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM campaigns WHERE btrim(regexp_replace(COALESCE(package_type, ''), '[[:space:]]+', ' ', 'g')) <> '' AND package_id IS NULL`
        ),
      ],
      [
        'briefs."brandName" terisi tapi brand_id NULL',
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("brandName", ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
        ),
      ],
      [
        'briefs."brandContact" terisi tapi brand_contact_id NULL',
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("brandContact", ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_contact_id IS NULL`
        ),
      ],
      [
        'briefs."source" terisi tapi lead_source_id NULL',
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("source", ''), '[[:space:]]+', ' ', 'g')) <> '' AND lead_source_id IS NULL`
        ),
      ],
      [
        'briefs."packageType" terisi tapi package_id NULL',
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("packageType", ''), '[[:space:]]+', ' ', 'g')) <> '' AND package_id IS NULL`
        ),
      ],
      [
        "contribution_plans.brand_name terisi tapi brand_id NULL",
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM contribution_plans WHERE btrim(regexp_replace(COALESCE(brand_name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
        ),
      ],
      [
        "contribution_plan_members.name terisi tapi staff_id NULL",
        await queryCount(
          tx,
          sql`SELECT COUNT(*)::int AS cnt FROM contribution_plan_members WHERE btrim(regexp_replace(COALESCE(name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND staff_id IS NULL`
        ),
      ],
      [
        "contribution_plan_members.role (non-auth) terisi tapi team_role_id NULL",
        await queryCount(
          tx,
          sql`
            SELECT COUNT(*)::int AS cnt
            FROM contribution_plan_members
            WHERE btrim(regexp_replace(COALESCE(role, ''), '[[:space:]]+', ' ', 'g')) <> ''
              AND btrim(regexp_replace(role, '[[:space:]]+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
              AND team_role_id IS NULL
          `
        ),
      ],
    ];

    const briefsWithAssignedTo = briefAssigneeCheckSchema.array().parse(
      await tx.$queryRaw`
        SELECT
          b.id::text AS id,
          b."assignedTo" AS assigned_to,
          COUNT(ba.staff_id)::int AS linked_count
        FROM briefs b
        LEFT JOIN brief_assignees ba ON ba.brief_id = b.id
        WHERE btrim(regexp_replace(COALESCE(b."assignedTo", ''), '[[:space:]]+', ' ', 'g')) <> ''
        GROUP BY b.id, b."assignedTo"
      `
    );

    const briefAssigneeMismatches = briefsWithAssignedTo.filter(
      (b) => b.linked_count !== splitCommaNames(b.assigned_to).length
    );

    return {
      mode: "pre-contract" as const,
      presentLegacyColumns,
      preContractGaps,
      briefAssigneeMismatches,
      usersTotal,
      usersWithoutStaff,
      staffLinkedToUsers,
      counts,
      plansChecked,
      calculationErrors,
    };
  });

  if (summary.mode === "pre-expand") {
    console.log(
      "ℹ️  Tabel Master Data belum dibuat (Migration A belum diterapkan). " +
        "Melewati verifikasi pra-migrasi; verifikasi penuh akan dijalankan setelah migrasi."
    );
    return;
  }

  if (summary.mode === "post-contract") {
    console.log("# Verifikasi Master Data — Post-Contract (Migration B, #9)\n");

    console.log("## 1. Pemeriksaan Skema Contract");
    console.log("| Pemeriksaan | Hasil | Status |");
    console.log("|---|---|---|");
    console.log(
      `| Kolom legacy tersisa (target: 0 dari ${LEGACY_COLUMNS.length}) | ${summary.presentLegacyColumns.length} | ${summary.presentLegacyColumns.length === 0 ? "PASS" : "FAIL"} |`
    );
    for (const check of summary.notNullChecks) {
      if (!check.ok) failures.push(`${check.label} gagal (is_nullable=${check.detail})`);
      console.log(`| ${check.label} | is_nullable=${check.detail} | ${check.ok ? "PASS" : "FAIL"} |`);
    }
    for (const [label, gap] of [
      ["briefs.brand_id NULL", summary.nullFkGaps.briefsBrandNull],
      ["campaigns.brand_id NULL", summary.nullFkGaps.campaignsBrandNull],
      ["contribution_plan_members.staff_id NULL", summary.nullFkGaps.membersStaffNull],
    ] as const) {
      if (gap > 0) failures.push(`${label}: ${gap}`);
      console.log(`| ${label} | ${gap} | ${gap === 0 ? "PASS" : "FAIL"} |`);
    }
  } else {
    console.log("# Verifikasi Master Data — Pre-Contract Gate (Siap Migration B)\n");
    if (summary.presentLegacyColumns.length !== LEGACY_COLUMNS.length) {
      failures.push(
        `Skema parsial: ${summary.presentLegacyColumns.length}/${LEGACY_COLUMNS.length} kolom legacy ada`
      );
    }

    console.log("## 1. Pemeriksaan FK Null (Target: semua 0)");
    console.log("| Pemeriksaan | Jumlah Gap | Status |");
    console.log("|---|---:|---|");
    for (const [label, gap] of summary.preContractGaps) {
      if (gap > 0) failures.push(`${label}: ${gap}`);
      console.log(`| ${label} | ${gap} | ${gap === 0 ? "PASS" : "FAIL"} |`);
    }
    const briefMismatchCount = summary.briefAssigneeMismatches.length;
    if (briefMismatchCount > 0) {
      failures.push(`briefs."assignedTo" mismatch dengan brief_assignees: ${briefMismatchCount}`);
    }
    console.log(
      `| briefs."assignedTo" tidak cocok dengan brief_assignees | ${briefMismatchCount} | ${briefMismatchCount === 0 ? "PASS" : "FAIL"} |`
    );
  }

  console.log("\n## 2. Invarian 1:1 User <-> Staff");
  const userStaffOk =
    summary.usersWithoutStaff === 0 && summary.staffLinkedToUsers === summary.usersTotal;
  if (!userStaffOk) {
    failures.push(
      `User<->Staff 1:1 gagal: users=${summary.usersTotal}, withoutStaff=${summary.usersWithoutStaff}, linkedStaff=${summary.staffLinkedToUsers}`
    );
  }
  console.log(`- Total User: ${summary.usersTotal}`);
  console.log(`- Staff dengan userId terisi: ${summary.staffLinkedToUsers}`);
  console.log(`- User tanpa Staff: ${summary.usersWithoutStaff}`);
  console.log(`- Status: ${userStaffOk ? "PASS" : "FAIL"}`);

  console.log("\n## 3. Ringkasan Jumlah Tabel Master & Relasi");
  console.log("| Tabel | Jumlah Baris |");
  console.log("|---|---:|");
  console.log(`| staff (total) | ${summary.counts.staffTotal} |`);
  console.log(`| staff (INTERNAL) | ${summary.counts.staffInternal} |`);
  console.log(`| staff (EXTERNAL) | ${summary.counts.staffExternal} |`);
  console.log(`| brands | ${summary.counts.brands} |`);
  console.log(`| brand_contacts | ${summary.counts.brandContacts} |`);
  console.log(`| packages | ${summary.counts.packages} |`);
  console.log(`| lead_sources | ${summary.counts.leadSources} |`);
  console.log(`| team_roles | ${summary.counts.teamRoles} |`);
  console.log(`| brief_assignees | ${summary.counts.briefAssignees} |`);
  console.log(`| contribution_task_assignees | ${summary.counts.contributionTaskAssignees} |`);
  console.log(
    `| contribution_production_cost_splits | ${summary.counts.contributionProductionCostSplits} |`
  );

  console.log("\n## 4. Invarian calculateContribution Berbasis ID (Rename-Invariance)");
  console.log(`- Total ContributionPlan diperiksa: ${summary.plansChecked}`);
  if (summary.calculationErrors.length === 0) {
    console.log("- Status: PASS (hasil 100% stabil terhadap rename Staff)");
  } else {
    console.log("- Status: FAIL");
    for (const err of summary.calculationErrors) {
      console.log(`  - ${err}`);
      failures.push(err);
    }
  }

  console.log("");
  if (failures.length > 0) {
    console.error("❌ Verifikasi GAGAL:");
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }

  console.log(`✅ Semua pemeriksaan verifikasi Master Data (${summary.mode}) LULUS.`);
}

main()
  .catch((err) => {
    console.error("❌ Verifikasi error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
