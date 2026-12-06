#!/usr/bin/env tsx
/**
 * Verifikasi pasca-migrasi Migration A (expand + backfill Master Data, #5).
 *
 * Usage:
 *   pnpm tsx scripts/verify-master-data.ts
 *
 * Script ini berjalan READ ONLY dan memeriksa:
 * 1. Tidak ada baris dengan kolom string lama terisi tetapi FK masih NULL (0 gap).
 * 2. Setiap User punya tepat satu Staff dengan userId unik (1:1).
 * 3. Ringkasan jumlah baris di semua tabel master dan tabel relasi baru.
 * 4. Paritas calculateContribution sebelum (kolom string/JSON lama) vs sesudah
 *    (relasi FK staff/taskAssignees/costSplits) identik untuk semua plan yang ada.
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

const briefAssigneeCheckSchema = z.object({
  id: z.string(),
  assigned_to: z.string(),
  linked_count: z.coerce.number().int().nonnegative(),
});

const costSplitSchema = z.object({
  memberName: z.string().optional().default(""),
  amount: z.coerce.number().optional().default(0),
  notes: z.string().optional(),
});

function parseLegacySplits(raw: unknown): Array<{
  memberName: string;
  amount: number;
  notes?: string;
}> {
  if (!Array.isArray(raw)) return [];
  const result: Array<{ memberName: string; amount: number; notes?: string }> = [];
  for (const item of raw) {
    const parsed = costSplitSchema.safeParse(item);
    if (parsed.success) {
      result.push(parsed.data);
    }
  }
  return result;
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
      continue;
    }

    for (let j = 0; j < b.breakdown.length; j++) {
      const bt = b.breakdown[j]!;
      const at = a.breakdown[j]!;
      if (
        bt.taskTitle !== at.taskTitle ||
        bt.taskWeight !== at.taskWeight ||
        Math.abs(bt.shareWeight - at.shareWeight) > 1e-9
      ) {
        diffs.push(
          `Plan "${planTitle}" member[${i}] task[${j}]: ` +
            `"${bt.taskTitle}"(${bt.shareWeight}) -> "${at.taskTitle}"(${at.shareWeight})`
        );
      }
    }
  }

  return diffs;
}

async function queryCount(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], sql: TemplateStringsArray) {
  const rows = countResultSchema.array().parse(await tx.$queryRaw(sql));
  return rows[0]?.cnt ?? 0;
}

async function main() {
  const failures: string[] = [];

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

    // 1. Cek 0 baris dengan string terisi tapi FK null
    const fkGaps = {
      campaignsBrandNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM campaigns WHERE btrim(regexp_replace(COALESCE(brand_name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
      ),
      campaignsPackageNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM campaigns WHERE btrim(regexp_replace(COALESCE(package_type, ''), '[[:space:]]+', ' ', 'g')) <> '' AND package_id IS NULL`
      ),
      briefsBrandNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("brandName", ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
      ),
      briefsBrandContactNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("brandContact", ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_contact_id IS NULL`
      ),
      briefsLeadSourceNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("source", ''), '[[:space:]]+', ' ', 'g')) <> '' AND lead_source_id IS NULL`
      ),
      briefsPackageNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM briefs WHERE btrim(regexp_replace(COALESCE("packageType", ''), '[[:space:]]+', ' ', 'g')) <> '' AND package_id IS NULL`
      ),
      contributionPlansBrandNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM contribution_plans WHERE btrim(regexp_replace(COALESCE(brand_name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND brand_id IS NULL`
      ),
      contributionMembersStaffNull: await queryCount(
        tx,
        sql`SELECT COUNT(*)::int AS cnt FROM contribution_plan_members WHERE btrim(regexp_replace(COALESCE(name, ''), '[[:space:]]+', ' ', 'g')) <> '' AND staff_id IS NULL`
      ),
      contributionMembersWorkRoleNull: await queryCount(
        tx,
        sql`
          SELECT COUNT(*)::int AS cnt
          FROM contribution_plan_members
          WHERE btrim(regexp_replace(COALESCE(role, ''), '[[:space:]]+', ' ', 'g')) <> ''
            AND btrim(regexp_replace(role, '[[:space:]]+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
            AND team_role_id IS NULL
        `
      ),
      contributionMembersLegacyAuthRoles: await queryCount(
        tx,
        sql`
          SELECT COUNT(*)::int AS cnt
          FROM contribution_plan_members
          WHERE btrim(regexp_replace(COALESCE(role, ''), '[[:space:]]+', ' ', 'g')) IN ('ADMIN', 'EDITOR', 'VIEWER')
        `
      ),
      unmatchedTaskAssignees: await queryCount(
        tx,
        sql`
          SELECT COUNT(*)::int AS cnt
          FROM contribution_tasks t
          CROSS JOIN LATERAL unnest(t.assignees) AS raw_assignee
          WHERE t.is_all_team = false
            AND btrim(regexp_replace(COALESCE(raw_assignee, ''), '[[:space:]]+', ' ', 'g')) <> ''
            AND lower(btrim(regexp_replace(raw_assignee, '[[:space:]]+', ' ', 'g'))) <> 'all team'
            AND NOT EXISTS (
              SELECT 1
              FROM contribution_task_assignees cta
              JOIN contribution_plan_members m ON m.id = cta.member_id
              WHERE cta.task_id = t.id
                AND lower(btrim(regexp_replace(m.name, '[[:space:]]+', ' ', 'g'))) =
                    lower(btrim(regexp_replace(raw_assignee, '[[:space:]]+', ' ', 'g')))
            )
        `
      ),
      unmatchedCostSplits: await queryCount(
        tx,
        sql`
          SELECT COUNT(*)::int AS cnt
          FROM contribution_production_costs c
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(c.splits) = 'array' THEN c.splits ELSE '[]'::jsonb END
          ) AS elem
          WHERE btrim(regexp_replace(COALESCE(elem->>'memberName', ''), '[[:space:]]+', ' ', 'g')) <> ''
            AND NOT EXISTS (
              SELECT 1
              FROM contribution_production_cost_splits cs
              JOIN contribution_plan_members m ON m.id = cs.member_id
              WHERE cs.cost_id = c.id
                AND lower(btrim(regexp_replace(m.name, '[[:space:]]+', ' ', 'g'))) =
                    lower(btrim(regexp_replace(COALESCE(elem->>'memberName', ''), '[[:space:]]+', ' ', 'g')))
            )
        `
      ),
    };

    // Cek Brief.assignedTo vs brief_assignees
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

    const briefAssigneeMismatches = briefsWithAssignedTo.filter((b) => {
      const expectedTokens = splitCommaNames(b.assigned_to).length;
      return b.linked_count !== expectedTokens;
    });

    // 2. Cek 1:1 User <-> Staff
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

    // 3. Ringkasan jumlah tabel master & relasi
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

    // 4. Cek paritas calculateContribution sebelum vs sesudah untuk semua ContributionPlan
    const plans = await tx.contributionPlan.findMany({
      include: {
        members: {
          include: { staff: true },
          orderBy: { id: "asc" },
        },
        tasks: {
          include: {
            taskAssignees: {
              include: {
                member: { include: { staff: true } },
              },
            },
          },
          orderBy: { orderNumber: "asc" },
        },
        productionCosts: {
          include: {
            costSplits: {
              include: {
                member: { include: { staff: true } },
              },
              orderBy: { id: "asc" },
            },
          },
          orderBy: { id: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    const calculationDiffs: string[] = [];
    for (const plan of plans) {
      const totalAmount = Number(plan.totalAmount);

      const legacyCalc = calculateContribution(
        totalAmount,
        plan.members.map((m) => ({ name: m.name, userId: m.userId })),
        plan.tasks.map((t) => ({
          title: t.title,
          weight: t.weight,
          isAllTeam: t.isAllTeam,
          assignees: t.assignees,
        })),
        plan.productionCosts.map((c) => ({
          notes: c.notes,
          totalAmount: Number(c.totalAmount),
          splits: parseLegacySplits(c.splits),
        }))
      );

      const fkCalc = calculateContribution(
        totalAmount,
        plan.members.map((m) => ({
          name: m.staff?.name ?? m.name,
          userId: m.userId,
        })),
        plan.tasks.map((t) => ({
          title: t.title,
          weight: t.weight,
          isAllTeam: t.isAllTeam,
          assignees: t.taskAssignees.map((ta) => ta.member.staff?.name ?? ta.member.name),
        })),
        plan.productionCosts.map((c) => ({
          notes: c.notes,
          totalAmount: Number(c.totalAmount),
          splits: c.costSplits.map((cs) => ({
            memberName: cs.member.staff?.name ?? cs.member.name,
            amount: Number(cs.amount),
            notes: cs.notes ?? "",
          })),
        }))
      );

      calculationDiffs.push(...compareCalculations(plan.title, legacyCalc, fkCalc));
    }

    return {
      fkGaps,
      briefAssigneeMismatches,
      usersTotal,
      usersWithoutStaff,
      staffLinkedToUsers,
      counts,
      plansChecked: plans.length,
      calculationDiffs,
    };
  });

  // Evaluasi gate
  const gapChecks: Array<[string, number]> = [
    ["campaigns.brand_name terisi tapi brand_id NULL", result.fkGaps.campaignsBrandNull],
    ["campaigns.package_type terisi tapi package_id NULL", result.fkGaps.campaignsPackageNull],
    ['briefs."brandName" terisi tapi brand_id NULL', result.fkGaps.briefsBrandNull],
    ['briefs."brandContact" terisi tapi brand_contact_id NULL', result.fkGaps.briefsBrandContactNull],
    ['briefs."source" terisi tapi lead_source_id NULL', result.fkGaps.briefsLeadSourceNull],
    ['briefs."packageType" terisi tapi package_id NULL', result.fkGaps.briefsPackageNull],
    [
      "contribution_plans.brand_name terisi tapi brand_id NULL",
      result.fkGaps.contributionPlansBrandNull,
    ],
    [
      "contribution_plan_members.name terisi tapi staff_id NULL",
      result.fkGaps.contributionMembersStaffNull,
    ],
    [
      "contribution_plan_members.role (non-auth) terisi tapi team_role_id NULL",
      result.fkGaps.contributionMembersWorkRoleNull,
    ],
    [
      "contribution_tasks.assignees (non-all-team) tidak terpetakan ke contribution_task_assignees",
      result.fkGaps.unmatchedTaskAssignees,
    ],
    [
      "contribution_production_costs.splits tidak terpetakan ke contribution_production_cost_splits",
      result.fkGaps.unmatchedCostSplits,
    ],
  ];

  console.log("# Verifikasi Migration A (Expand + Backfill Master Data)\n");

  console.log("## 1. Pemeriksaan FK Null (Target: semua 0)");
  console.log("| Pemeriksaan | Jumlah Gap | Status |");
  console.log("|---|---:|---|");
  for (const [label, gap] of gapChecks) {
    const ok = gap === 0;
    if (!ok) failures.push(`${label}: ${gap}`);
    console.log(`| ${label} | ${gap} | ${ok ? "PASS" : "FAIL"} |`);
  }

  const briefMismatchCount = result.briefAssigneeMismatches.length;
  if (briefMismatchCount > 0) {
    failures.push(`briefs."assignedTo" mismatch dengan brief_assignees: ${briefMismatchCount}`);
  }
  console.log(
    `| briefs."assignedTo" tidak cocok dengan brief_assignees | ${briefMismatchCount} | ${briefMismatchCount === 0 ? "PASS" : "FAIL"} |`
  );
  console.log(
    `| _(Info)_ contribution_plan_members.role berisi role AUTH (ADMIN/EDITOR/VIEWER, sengaja dibiarkan team_role_id=NULL) | ${result.fkGaps.contributionMembersLegacyAuthRoles} | INFO |`
  );

  console.log("\n## 2. Invarian 1:1 User <-> Staff");
  const userStaffOk =
    result.usersWithoutStaff === 0 && result.staffLinkedToUsers === result.usersTotal;
  if (!userStaffOk) {
    failures.push(
      `User<->Staff 1:1 gagal: users=${result.usersTotal}, withoutStaff=${result.usersWithoutStaff}, linkedStaff=${result.staffLinkedToUsers}`
    );
  }
  console.log(`- Total User: ${result.usersTotal}`);
  console.log(`- Staff dengan userId terisi: ${result.staffLinkedToUsers}`);
  console.log(`- User tanpa Staff: ${result.usersWithoutStaff}`);
  console.log(`- Status: ${userStaffOk ? "PASS" : "FAIL"}`);

  console.log("\n## 3. Ringkasan Jumlah Tabel Master & Relasi");
  console.log("| Tabel | Jumlah Baris |");
  console.log("|---|---:|");
  console.log(`| staff (total) | ${result.counts.staffTotal} |`);
  console.log(`| staff (INTERNAL) | ${result.counts.staffInternal} |`);
  console.log(`| staff (EXTERNAL) | ${result.counts.staffExternal} |`);
  console.log(`| brands | ${result.counts.brands} |`);
  console.log(`| brand_contacts | ${result.counts.brandContacts} |`);
  console.log(`| packages | ${result.counts.packages} |`);
  console.log(`| lead_sources | ${result.counts.leadSources} |`);
  console.log(`| team_roles | ${result.counts.teamRoles} |`);
  console.log(`| brief_assignees | ${result.counts.briefAssignees} |`);
  console.log(`| contribution_task_assignees | ${result.counts.contributionTaskAssignees} |`);
  console.log(
    `| contribution_production_cost_splits | ${result.counts.contributionProductionCostSplits} |`
  );

  console.log("\n## 4. Paritas calculateContribution (Before vs After)");
  console.log(`- Total ContributionPlan diperiksa: ${result.plansChecked}`);
  if (result.calculationDiffs.length === 0) {
    console.log("- Status: PASS (hasil 100% identik untuk seluruh plan)");
  } else {
    console.log("- Status: FAIL");
    for (const diff of result.calculationDiffs) {
      console.log(`  - ${diff}`);
      failures.push(diff);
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

  console.log("✅ Semua pemeriksaan verifikasi Migration A LULUS.");
}

// Helper tag untuk meneruskan template SQL ke Prisma $queryRaw
function sql(strings: TemplateStringsArray): TemplateStringsArray {
  return strings;
}

main()
  .catch((err) => {
    console.error("❌ Verifikasi error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
