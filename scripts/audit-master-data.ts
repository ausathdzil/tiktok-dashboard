#!/usr/bin/env tsx
/**
 * Audit read-only untuk semua kolom free-text yang akan dikonsolidasikan ke Master Data (#4, #5).
 *
 * Usage:
 *   pnpm tsx scripts/audit-master-data.ts
 *   pnpm tsx scripts/audit-master-data.ts --json
 *   pnpm tsx scripts/audit-master-data.ts --json /tmp/master-data-audit.json
 *
 * Script ini berjalan dalam transaksi READ ONLY — tidak mengubah data apa pun.
 * Hasilnya berupa daftar SELECT DISTINCT + hitungan per kolom serta tabel usulan
 * alias mapping untuk ditinjau manual oleh tim (tidak menebak alias otomatis).
 */
import "dotenv/config";
import fs from "fs";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  cleanDisplayName,
  isLegacyAuthRole,
  normalizeMasterName,
  splitCommaNames,
} from "../src/lib/master-data-normalize";

const prisma = new PrismaClient();

const distinctCountRowSchema = z.object({
  raw_value: z.string(),
  row_count: z.coerce.number().int().nonnegative(),
});

const userRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
});

const brandContactRowSchema = z.object({
  brand_name: z.string(),
  brand_contact: z.string(),
  row_count: z.coerce.number().int().nonnegative(),
});

const unmatchedAssigneeRowSchema = z.object({
  plan_id: z.string(),
  plan_title: z.string(),
  task_title: z.string(),
  is_all_team: z.boolean(),
  raw_assignee: z.string(),
});

const unmatchedSplitRowSchema = z.object({
  plan_id: z.string(),
  plan_title: z.string(),
  cost_id: z.string(),
  raw_member_name: z.string(),
  amount: z.coerce.number(),
});

interface VariantGroup {
  normalizedName: string;
  suggestedCanonical: string;
  totalCount: number;
  variants: Array<{ source: string; rawValue: string; count: number }>;
  hasMultipleSpellings: boolean;
}

function groupVariants(
  entries: Array<{ source: string; rawValue: string; count: number }>
): VariantGroup[] {
  const map = new Map<
    string,
    {
      normalizedName: string;
      totalCount: number;
      variants: Array<{ source: string; rawValue: string; count: number }>;
      displayCounts: Map<string, number>;
    }
  >();

  for (const e of entries) {
    const cleaned = cleanDisplayName(e.rawValue);
    if (!cleaned) continue;
    const norm = normalizeMasterName(cleaned);
    let group = map.get(norm);
    if (!group) {
      group = {
        normalizedName: norm,
        totalCount: 0,
        variants: [],
        displayCounts: new Map(),
      };
      map.set(norm, group);
    }
    group.totalCount += e.count;
    group.variants.push(e);
    group.displayCounts.set(cleaned, (group.displayCounts.get(cleaned) ?? 0) + e.count);
  }

  return Array.from(map.values())
    .map((g) => {
      // Pilih ejaan dari users jika ada; selain itu pilih yang paling sering muncul
      // (hanya beda kapital/spasi — bukan menebak alias lintas kata)
      const userVariant = g.variants.find((v) => v.source === "users");
      let suggestedCanonical = userVariant
        ? cleanDisplayName(userVariant.rawValue)
        : g.normalizedName;
      if (!userVariant) {
        let bestCount = -1;
        for (const [disp, cnt] of g.displayCounts.entries()) {
          if (cnt > bestCount || (cnt === bestCount && disp < suggestedCanonical)) {
            bestCount = cnt;
            suggestedCanonical = disp;
          }
        }
      }
      const distinctRaw = new Set(g.variants.map((v) => v.rawValue));
      return {
        normalizedName: g.normalizedName,
        suggestedCanonical,
        totalCount: g.totalCount,
        variants: g.variants,
        hasMultipleSpellings: distinctRaw.size > 1,
      };
    })
    .sort((a, b) => a.normalizedName.localeCompare(b.normalizedName));
}

function printSection(title: string) {
  console.log(`\n## ${title}`);
}

function printDistinctTable(
  label: string,
  rows: Array<{ raw_value: string; row_count: number }>
) {
  console.log(`\n### ${label} (${rows.length} distinct)`);
  if (rows.length === 0) {
    console.log("_Tidak ada data._");
    return;
  }
  console.log("| Raw Value | Normalized | Count |");
  console.log("|---|---|---:|");
  for (const r of rows) {
    const escaped = r.raw_value.replace(/\|/g, "\\|");
    console.log(
      `| \`${escaped}\` | \`${normalizeMasterName(r.raw_value)}\` | ${r.row_count} |`
    );
  }
}

function printConsolidatedGroups(label: string, groups: VariantGroup[]) {
  console.log(`\n### Konsolidasi ${label} (${groups.length} entitas ternormalisasi)`);
  if (groups.length === 0) {
    console.log("_Tidak ada data._");
    return;
  }
  console.log("| Normalized Key | Kandidat Kanonik | Total | Varian Sumber | Perlu Cek Ejaan? |");
  console.log("|---|---|---:|---|---|");
  for (const g of groups) {
    const variantSummary = g.variants
      .map((v) => `${v.source}:\`${v.rawValue.replace(/\|/g, "\\|")}\`(${v.count})`)
      .join(", ");
    console.log(
      `| \`${g.normalizedName}\` | ${g.suggestedCanonical} | ${g.totalCount} | ${variantSummary} | ${g.hasMultipleSpellings ? "YA (beda kapital/spasi)" : "—"} |`
    );
  }
}

async function runAudit() {
  return prisma.$transaction(async (tx) => {
    // Kunci transaksi sebagai READ ONLY agar dipastikan tidak ada mutasi.
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

    const users = userRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT id::text, name, email, role::text
        FROM users
        ORDER BY created_at ASC, name ASC
      `
    );

    const briefBrands = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT "brandName" AS raw_value, COUNT(*)::int AS row_count
        FROM briefs
        WHERE btrim(COALESCE("brandName", '')) <> ''
        GROUP BY "brandName"
        ORDER BY row_count DESC, "brandName" ASC
      `
    );

    const campaignBrands = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT brand_name AS raw_value, COUNT(*)::int AS row_count
        FROM campaigns
        WHERE btrim(COALESCE(brand_name, '')) <> ''
        GROUP BY brand_name
        ORDER BY row_count DESC, brand_name ASC
      `
    );

    const contributionBrands = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT brand_name AS raw_value, COUNT(*)::int AS row_count
        FROM contribution_plans
        WHERE btrim(COALESCE(brand_name, '')) <> ''
        GROUP BY brand_name
        ORDER BY row_count DESC, brand_name ASC
      `
    );

    const briefContacts = brandContactRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT "brandName" AS brand_name, "brandContact" AS brand_contact, COUNT(*)::int AS row_count
        FROM briefs
        WHERE btrim(COALESCE("brandContact", '')) <> ''
        GROUP BY "brandName", "brandContact"
        ORDER BY "brandName" ASC, row_count DESC
      `
    );

    const briefSources = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT "source" AS raw_value, COUNT(*)::int AS row_count
        FROM briefs
        WHERE btrim(COALESCE("source", '')) <> ''
        GROUP BY "source"
        ORDER BY row_count DESC, "source" ASC
      `
    );

    const briefPackages = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT "packageType" AS raw_value, COUNT(*)::int AS row_count
        FROM briefs
        WHERE btrim(COALESCE("packageType", '')) <> ''
        GROUP BY "packageType"
        ORDER BY row_count DESC, "packageType" ASC
      `
    );

    const campaignPackages = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT package_type AS raw_value, COUNT(*)::int AS row_count
        FROM campaigns
        WHERE btrim(COALESCE(package_type, '')) <> ''
        GROUP BY package_type
        ORDER BY row_count DESC, package_type ASC
      `
    );

    const briefAssignedToRaw = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT "assignedTo" AS raw_value, COUNT(*)::int AS row_count
        FROM briefs
        WHERE btrim(COALESCE("assignedTo", '')) <> ''
        GROUP BY "assignedTo"
        ORDER BY row_count DESC, "assignedTo" ASC
      `
    );

    const memberNames = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT name AS raw_value, COUNT(*)::int AS row_count
        FROM contribution_plan_members
        WHERE btrim(COALESCE(name, '')) <> ''
        GROUP BY name
        ORDER BY row_count DESC, name ASC
      `
    );

    const memberRoles = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT role AS raw_value, COUNT(*)::int AS row_count
        FROM contribution_plan_members
        WHERE btrim(COALESCE(role, '')) <> ''
        GROUP BY role
        ORDER BY row_count DESC, role ASC
      `
    );

    const taskAssignees = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT a AS raw_value, COUNT(*)::int AS row_count
        FROM contribution_tasks t,
        LATERAL unnest(t.assignees) AS a
        WHERE btrim(COALESCE(a, '')) <> ''
        GROUP BY a
        ORDER BY row_count DESC, a ASC
      `
    );

    const costSplitMemberNames = distinctCountRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT COALESCE(elem->>'memberName', '') AS raw_value, COUNT(*)::int AS row_count
        FROM contribution_production_costs c,
        LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(c.splits) = 'array' THEN c.splits ELSE '[]'::jsonb END
        ) AS elem
        WHERE btrim(COALESCE(elem->>'memberName', '')) <> ''
        GROUP BY COALESCE(elem->>'memberName', '')
        ORDER BY row_count DESC, raw_value ASC
      `
    );

    // Deteksi assignee task yang tidak cocok dengan member di plan yang sama (potensi typo/alias!)
    const unmatchedTaskAssignees = unmatchedAssigneeRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT
          p.id::text AS plan_id,
          p.title AS plan_title,
          t.title AS task_title,
          t.is_all_team,
          a AS raw_assignee
        FROM contribution_tasks t
        JOIN contribution_plans p ON p.id = t.plan_id
        CROSS JOIN LATERAL unnest(t.assignees) AS a
        WHERE t.is_all_team = false
          AND btrim(COALESCE(a, '')) <> ''
          AND lower(regexp_replace(btrim(a), '[[:space:]]+', ' ', 'g')) <> 'all team'
          AND NOT EXISTS (
            SELECT 1
            FROM contribution_plan_members m
            WHERE m.plan_id = t.plan_id
              AND lower(regexp_replace(btrim(m.name), '[[:space:]]+', ' ', 'g')) =
                  lower(regexp_replace(btrim(a), '[[:space:]]+', ' ', 'g'))
          )
        ORDER BY p.title ASC, t.order_number ASC, a ASC
      `
    );

    // Deteksi split biaya produksi yang memberName-nya tidak cocok dengan member plan
    const unmatchedCostSplits = unmatchedSplitRowSchema.array().parse(
      await tx.$queryRaw`
        SELECT
          p.id::text AS plan_id,
          p.title AS plan_title,
          c.id::text AS cost_id,
          COALESCE(elem->>'memberName', '') AS raw_member_name,
          COALESCE(NULLIF(btrim(elem->>'amount'), '')::numeric, 0) AS amount
        FROM contribution_production_costs c
        JOIN contribution_plans p ON p.id = c.plan_id
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(c.splits) = 'array' THEN c.splits ELSE '[]'::jsonb END
        ) AS elem
        WHERE btrim(COALESCE(elem->>'memberName', '')) <> ''
          AND NOT EXISTS (
            SELECT 1
            FROM contribution_plan_members m
            WHERE m.plan_id = c.plan_id
              AND lower(regexp_replace(btrim(m.name), '[[:space:]]+', ' ', 'g')) =
                  lower(regexp_replace(btrim(COALESCE(elem->>'memberName', '')), '[[:space:]]+', ' ', 'g'))
          )
        ORDER BY p.title ASC, c.id ASC
      `
    );

    return {
      users,
      briefBrands,
      campaignBrands,
      contributionBrands,
      briefContacts,
      briefSources,
      briefPackages,
      campaignPackages,
      briefAssignedToRaw,
      memberNames,
      memberRoles,
      taskAssignees,
      costSplitMemberNames,
      unmatchedTaskAssignees,
      unmatchedCostSplits,
    };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const jsonFlagIdx = args.indexOf("--json");
  const wantJson = jsonFlagIdx !== -1;
  const jsonOutputPath = wantJson ? args[jsonFlagIdx + 1] : undefined;

  const legacyColRows = z
    .object({ cnt: z.coerce.number().int() })
    .array()
    .parse(
      await prisma.$queryRaw`
        SELECT COUNT(*)::int AS cnt
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'briefs'
          AND column_name = 'brandName'
      `
    );
  if ((legacyColRows[0]?.cnt ?? 0) === 0) {
    console.log(
      "ℹ️  Kolom legacy sudah dihapus oleh Migration B (contract phase, #9). " +
        "Jalankan `pnpm tsx scripts/verify-master-data.ts` untuk verifikasi post-contract."
    );
    return;
  }

  const data = await runAudit();

  // Pecah Brief.assignedTo berdasarkan koma untuk menghitung token PIC individual
  const briefAssigneeTokenCounts = new Map<string, number>();
  for (const row of data.briefAssignedToRaw) {
    for (const token of splitCommaNames(row.raw_value)) {
      briefAssigneeTokenCounts.set(
        token,
        (briefAssigneeTokenCounts.get(token) ?? 0) + row.row_count
      );
    }
  }
  const briefAssigneeTokens = Array.from(briefAssigneeTokenCounts.entries())
    .map(([raw_value, row_count]) => ({ raw_value, row_count }))
    .sort((a, b) => b.row_count - a.row_count || a.raw_value.localeCompare(b.raw_value));

  const brandGroups = groupVariants([
    ...data.briefBrands.map((r) => ({ source: "briefs", rawValue: r.raw_value, count: r.row_count })),
    ...data.campaignBrands.map((r) => ({ source: "campaigns", rawValue: r.raw_value, count: r.row_count })),
    ...data.contributionBrands.map((r) => ({
      source: "contribution_plans",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
  ]);

  const staffGroups = groupVariants([
    ...data.users.map((u) => ({ source: "users", rawValue: u.name, count: 1 })),
    ...briefAssigneeTokens.map((r) => ({
      source: "briefs.assignedTo",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
    ...data.memberNames.map((r) => ({
      source: "contribution_plan_members",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
    ...data.taskAssignees
      .filter((r) => normalizeMasterName(r.raw_value) !== "all team")
      .map((r) => ({
        source: "contribution_tasks.assignees",
        rawValue: r.raw_value,
        count: r.row_count,
      })),
    ...data.costSplitMemberNames.map((r) => ({
      source: "contribution_production_costs.splits",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
  ]);

  const packageGroups = groupVariants([
    ...data.briefPackages.map((r) => ({
      source: "briefs.packageType",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
    ...data.campaignPackages.map((r) => ({
      source: "campaigns.package_type",
      rawValue: r.raw_value,
      count: r.row_count,
    })),
  ]);

  const leadSourceGroups = groupVariants(
    data.briefSources.map((r) => ({
      source: "briefs.source",
      rawValue: r.raw_value,
      count: r.row_count,
    }))
  );

  const authRoleRows = data.memberRoles.filter((r) => isLegacyAuthRole(r.raw_value));
  const workRoleRows = data.memberRoles.filter((r) => !isLegacyAuthRole(r.raw_value));
  const teamRoleGroups = groupVariants(
    workRoleRows.map((r) => ({
      source: "contribution_plan_members.role",
      rawValue: r.raw_value,
      count: r.row_count,
    }))
  );

  // Template alias mapping kosong untuk ditinjau manual (jangan menebak alias otomatis)
  const aliasMappingTemplate = {
    _note:
      "Tinjau daftar konsolidasi di bawah. Isi mapping 'normalized_variant': 'Nama Kanonik' HANYA setelah disepakati tim (jangan menebak alias otomatis).",
    brands: Object.fromEntries(brandGroups.map((g) => [g.normalizedName, g.suggestedCanonical])),
    staff: Object.fromEntries(staffGroups.map((g) => [g.normalizedName, g.suggestedCanonical])),
    packages: Object.fromEntries(
      packageGroups.map((g) => [g.normalizedName, g.suggestedCanonical])
    ),
    leadSources: Object.fromEntries(
      leadSourceGroups.map((g) => [g.normalizedName, g.suggestedCanonical])
    ),
    teamRoles: Object.fromEntries(
      teamRoleGroups.map((g) => [g.normalizedName, g.suggestedCanonical])
    ),
  };

  const report = {
    auditedAt: new Date().toISOString(),
    summary: {
      users: data.users.length,
      brandsNormalized: brandGroups.length,
      brandContactsDistinct: data.briefContacts.length,
      staffNormalized: staffGroups.length,
      packagesNormalized: packageGroups.length,
      leadSourcesNormalized: leadSourceGroups.length,
      teamRolesNormalized: teamRoleGroups.length,
      legacyAuthRolesInMembers: authRoleRows.reduce((s, r) => s + r.row_count, 0),
      unmatchedTaskAssignees: data.unmatchedTaskAssignees.length,
      unmatchedCostSplits: data.unmatchedCostSplits.length,
    },
    raw: {
      ...data,
      briefAssigneeTokens,
    },
    consolidated: {
      brands: brandGroups,
      staff: staffGroups,
      packages: packageGroups,
      leadSources: leadSourceGroups,
      teamRoles: teamRoleGroups,
    },
    aliasMappingTemplate,
  };

  if (wantJson) {
    const serialized = JSON.stringify(report, null, 2);
    if (jsonOutputPath) {
      fs.writeFileSync(jsonOutputPath, serialized + "\n", "utf8");
      console.log(`Audit JSON disimpan ke: ${jsonOutputPath}`);
    } else {
      console.log(serialized);
    }
    return;
  }

  console.log("# Audit Master Data (Read-Only)");
  console.log(`Waktu audit: ${report.auditedAt}`);

  printSection("Ringkasan");
  console.log("| Kategori | Jumlah |");
  console.log("|---|---:|");
  console.log(`| Users (akan dipetakan 1:1 ke Staff INTERNAL) | ${report.summary.users} |`);
  console.log(`| Brand unik ternormalisasi | ${report.summary.brandsNormalized} |`);
  console.log(`| BrandContact (pasangan brand + kontak) | ${report.summary.brandContactsDistinct} |`);
  console.log(`| Staff unik ternormalisasi | ${report.summary.staffNormalized} |`);
  console.log(`| Package unik ternormalisasi | ${report.summary.packagesNormalized} |`);
  console.log(`| LeadSource unik ternormalisasi | ${report.summary.leadSourcesNormalized} |`);
  console.log(`| TeamRole unik ternormalisasi (non-auth) | ${report.summary.teamRolesNormalized} |`);
  console.log(
    `| ContributionPlanMember.role berisi role AUTH (ADMIN/EDITOR/VIEWER) | ${report.summary.legacyAuthRolesInMembers} |`
  );
  console.log(
    `| Assignee task tidak cocok dengan member plan | ${report.summary.unmatchedTaskAssignees} |`
  );
  console.log(
    `| Split biaya tidak cocok dengan member plan | ${report.summary.unmatchedCostSplits} |`
  );

  printSection("1. Users (Baseline Staff INTERNAL 1:1)");
  if (data.users.length === 0) {
    console.log("_Tidak ada user._");
  } else {
    console.log("| Name | Normalized | Email | Auth Role |");
    console.log("|---|---|---|---|");
    for (const u of data.users) {
      console.log(`| ${u.name} | \`${normalizeMasterName(u.name)}\` | ${u.email} | ${u.role} |`);
    }
  }

  printSection("2. Brand");
  printDistinctTable('briefs."brandName"', data.briefBrands);
  printDistinctTable("campaigns.brand_name", data.campaignBrands);
  printDistinctTable("contribution_plans.brand_name", data.contributionBrands);
  printConsolidatedGroups("Brand", brandGroups);

  printSection("3. BrandContact");
  console.log(`\n### briefs."brandContact" (${data.briefContacts.length} distinct)`);
  if (data.briefContacts.length === 0) {
    console.log("_Tidak ada data._");
  } else {
    console.log("| Brand | BrandContact | Normalized Contact | Count |");
    console.log("|---|---|---|---:|");
    for (const r of data.briefContacts) {
      console.log(
        `| ${r.brand_name.replace(/\|/g, "\\|")} | \`${r.brand_contact.replace(/\|/g, "\\|")}\` | \`${normalizeMasterName(r.brand_contact)}\` | ${r.row_count} |`
      );
    }
  }

  printSection("4. Package & LeadSource");
  printDistinctTable('briefs."packageType"', data.briefPackages);
  printDistinctTable("campaigns.package_type", data.campaignPackages);
  printConsolidatedGroups("Package", packageGroups);
  printDistinctTable('briefs."source"', data.briefSources);
  printConsolidatedGroups("LeadSource", leadSourceGroups);

  printSection("5. Staff & Contribution Members");
  printDistinctTable('briefs."assignedTo" (raw)', data.briefAssignedToRaw);
  printDistinctTable('briefs."assignedTo" (split koma)', briefAssigneeTokens);
  printDistinctTable("contribution_plan_members.name", data.memberNames);
  printDistinctTable("contribution_tasks.assignees", data.taskAssignees);
  printDistinctTable("contribution_production_costs.splits[].memberName", data.costSplitMemberNames);
  printConsolidatedGroups("Staff", staffGroups);

  printSection("6. TeamRole (ContributionPlanMember.role)");
  printDistinctTable("contribution_plan_members.role (peran kerja)", workRoleRows);
  printDistinctTable(
    "contribution_plan_members.role (role AUTH — tidak dimasukkan ke team_roles)",
    authRoleRows
  );
  printConsolidatedGroups("TeamRole", teamRoleGroups);

  printSection("7. Temuan Anomali / Perlu Tinjauan Manual");
  if (data.unmatchedTaskAssignees.length === 0 && data.unmatchedCostSplits.length === 0) {
    console.log("Tidak ada assignee task atau split biaya yang tidak cocok dengan member plan.");
  } else {
    if (data.unmatchedTaskAssignees.length > 0) {
      console.log("\n### Unmatched Task Assignees (potensi typo/alias — tinjau manual!)");
      console.log("| Plan | Task | Raw Assignee |");
      console.log("|---|---|---|");
      for (const u of data.unmatchedTaskAssignees) {
        console.log(`| ${u.plan_title} | ${u.task_title} | \`${u.raw_assignee}\` |`);
      }
    }
    if (data.unmatchedCostSplits.length > 0) {
      console.log("\n### Unmatched Production Cost Splits (potensi typo/alias — tinjau manual!)");
      console.log("| Plan | Cost ID | Raw memberName | Amount |");
      console.log("|---|---|---|---:|");
      for (const u of data.unmatchedCostSplits) {
        console.log(`| ${u.plan_title} | \`${u.cost_id}\` | \`${u.raw_member_name}\` | ${u.amount} |`);
      }
    }
  }

  printSection("8. Template Alias Mapping (Untuk Tinjauan Manual Tim)");
  console.log("```json");
  console.log(JSON.stringify(aliasMappingTemplate, null, 2));
  console.log("```");
}

main()
  .catch((err) => {
    console.error("❌ Audit master data gagal:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
