-- CreateEnum
CREATE TYPE "StaffType" AS ENUM ('INTERNAL', 'EXTERNAL');

-- AlterTable
ALTER TABLE "briefs" ADD COLUMN     "brand_contact_id" UUID,
ADD COLUMN     "brand_id" UUID,
ADD COLUMN     "lead_source_id" UUID,
ADD COLUMN     "package_id" UUID;

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "brand_id" UUID,
ADD COLUMN     "package_id" UUID;

-- AlterTable
ALTER TABLE "contribution_plan_members" ADD COLUMN     "staff_id" UUID,
ADD COLUMN     "team_role_id" UUID;

-- AlterTable
ALTER TABLE "contribution_plans" ADD COLUMN     "brand_id" UUID;

-- CreateTable
CREATE TABLE "staff" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "nickname" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "type" "StaffType" NOT NULL DEFAULT 'INTERNAL',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brands" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "logo_url" TEXT,
    "industry" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_contacts" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "position" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "base_price" BIGINT,
    "default_deliverables" TEXT,
    "default_views_guarantee" INTEGER,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_sources" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_roles" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "team_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_assignees" (
    "brief_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_assignees_pkey" PRIMARY KEY ("brief_id","staff_id")
);

-- CreateTable
CREATE TABLE "contribution_task_assignees" (
    "task_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_task_assignees_pkey" PRIMARY KEY ("task_id","member_id")
);

-- CreateTable
CREATE TABLE "contribution_production_cost_splits" (
    "id" UUID NOT NULL,
    "cost_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contribution_production_cost_splits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_normalized_name_key" ON "staff"("normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_id_key" ON "staff"("user_id");

-- CreateIndex
CREATE INDEX "staff_is_active_idx" ON "staff"("is_active");

-- CreateIndex
CREATE INDEX "staff_type_idx" ON "staff"("type");

-- CreateIndex
CREATE UNIQUE INDEX "brands_normalized_name_key" ON "brands"("normalized_name");

-- CreateIndex
CREATE INDEX "brands_is_active_idx" ON "brands"("is_active");

-- CreateIndex
CREATE INDEX "brand_contacts_brand_id_idx" ON "brand_contacts"("brand_id");

-- CreateIndex
CREATE INDEX "brand_contacts_is_active_idx" ON "brand_contacts"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "brand_contacts_brand_id_normalized_name_key" ON "brand_contacts"("brand_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "packages_normalized_name_key" ON "packages"("normalized_name");

-- CreateIndex
CREATE INDEX "packages_is_active_idx" ON "packages"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "lead_sources_normalized_name_key" ON "lead_sources"("normalized_name");

-- CreateIndex
CREATE INDEX "lead_sources_is_active_idx" ON "lead_sources"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "team_roles_normalized_name_key" ON "team_roles"("normalized_name");

-- CreateIndex
CREATE INDEX "team_roles_is_active_idx" ON "team_roles"("is_active");

-- CreateIndex
CREATE INDEX "brief_assignees_staff_id_idx" ON "brief_assignees"("staff_id");

-- CreateIndex
CREATE INDEX "contribution_task_assignees_member_id_idx" ON "contribution_task_assignees"("member_id");

-- CreateIndex
CREATE INDEX "contribution_production_cost_splits_cost_id_idx" ON "contribution_production_cost_splits"("cost_id");

-- CreateIndex
CREATE INDEX "contribution_production_cost_splits_member_id_idx" ON "contribution_production_cost_splits"("member_id");

-- CreateIndex
CREATE INDEX "briefs_brand_id_idx" ON "briefs"("brand_id");

-- CreateIndex
CREATE INDEX "briefs_brand_contact_id_idx" ON "briefs"("brand_contact_id");

-- CreateIndex
CREATE INDEX "briefs_lead_source_id_idx" ON "briefs"("lead_source_id");

-- CreateIndex
CREATE INDEX "briefs_package_id_idx" ON "briefs"("package_id");

-- CreateIndex
CREATE INDEX "campaigns_brand_id_idx" ON "campaigns"("brand_id");

-- CreateIndex
CREATE INDEX "campaigns_package_id_idx" ON "campaigns"("package_id");

-- CreateIndex
CREATE INDEX "contribution_plan_members_staff_id_idx" ON "contribution_plan_members"("staff_id");

-- CreateIndex
CREATE INDEX "contribution_plan_members_team_role_id_idx" ON "contribution_plan_members"("team_role_id");

-- CreateIndex
CREATE INDEX "contribution_plans_brand_id_idx" ON "contribution_plans"("brand_id");

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_brand_contact_id_fkey" FOREIGN KEY ("brand_contact_id") REFERENCES "brand_contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_lead_source_id_fkey" FOREIGN KEY ("lead_source_id") REFERENCES "lead_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_plans" ADD CONSTRAINT "contribution_plans_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_plan_members" ADD CONSTRAINT "contribution_plan_members_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_plan_members" ADD CONSTRAINT "contribution_plan_members_team_role_id_fkey" FOREIGN KEY ("team_role_id") REFERENCES "team_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_contacts" ADD CONSTRAINT "brand_contacts_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_assignees" ADD CONSTRAINT "brief_assignees_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_assignees" ADD CONSTRAINT "brief_assignees_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_task_assignees" ADD CONSTRAINT "contribution_task_assignees_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "contribution_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_task_assignees" ADD CONSTRAINT "contribution_task_assignees_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "contribution_plan_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_production_cost_splits" ADD CONSTRAINT "contribution_production_cost_splits_cost_id_fkey" FOREIGN KEY ("cost_id") REFERENCES "contribution_production_costs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contribution_production_cost_splits" ADD CONSTRAINT "contribution_production_cost_splits_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "contribution_plan_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Backfill Phase (Additive & Idempotent — legacy string columns stay intact)
-- Normalisasi SQL: lower(btrim(regexp_replace(COALESCE(val, ''), '\s+', ' ', 'g')))
-- Catatan: alias mapping lintas-kata TIDAK ditebak otomatis; jika audit
-- staging/produksi menemukan varian alias, tinjau manual bersama tim terlebih
-- dahulu sebelum eksekusi produksi (#5, #9).
-- ============================================================================

-- 1. Seed default master rows untuk Package, LeadSource, dan TeamRole (idempotent)
INSERT INTO "packages" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), v.name, lower(btrim(regexp_replace(v.name, '\s+', ' ', 'g'))), true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('Mapres'),
  ('Kating Gaul'),
  ('Cumlaude'),
  ('Custom')
) AS v(name)
ON CONFLICT ("normalized_name") DO NOTHING;

INSERT INTO "lead_sources" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), v.name, lower(btrim(regexp_replace(v.name, '\s+', ' ', 'g'))), true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('TikTok DM'),
  ('Instagram DM'),
  ('Email'),
  ('WhatsApp'),
  ('Referral'),
  ('Other')
) AS v(name)
ON CONFLICT ("normalized_name") DO NOTHING;

INSERT INTO "team_roles" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), v.name, lower(btrim(regexp_replace(v.name, '\s+', ' ', 'g'))), true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('Creator'),
  ('Editor'),
  ('Talent'),
  ('Scriptwriter'),
  ('PM')
) AS v(name)
ON CONFLICT ("normalized_name") DO NOTHING;

-- 2. Backfill brands dari campaigns, briefs ("brandName"), dan contribution_plans
WITH all_brands AS (
  SELECT
    btrim(regexp_replace("brand_name", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("brand_name", '\s+', ' ', 'g'))) AS norm_name,
    NULLIF(btrim(regexp_replace(COALESCE("brand_logo_url", ''), '\s+', ' ', 'g')), '') AS logo_url,
    1 AS priority,
    "updated_at" AS sort_ts
  FROM "campaigns"
  WHERE btrim(regexp_replace(COALESCE("brand_name", ''), '\s+', ' ', 'g')) <> ''

  UNION ALL

  SELECT
    btrim(regexp_replace("brandName", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("brandName", '\s+', ' ', 'g'))) AS norm_name,
    NULL::text AS logo_url,
    2 AS priority,
    "updatedAt" AS sort_ts
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("brandName", ''), '\s+', ' ', 'g')) <> ''

  UNION ALL

  SELECT
    btrim(regexp_replace("brand_name", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("brand_name", '\s+', ' ', 'g'))) AS norm_name,
    NULL::text AS logo_url,
    3 AS priority,
    "updated_at" AS sort_ts
  FROM "contribution_plans"
  WHERE btrim(regexp_replace(COALESCE("brand_name", ''), '\s+', ' ', 'g')) <> ''
),
ranked_brands AS (
  SELECT DISTINCT ON (norm_name)
    norm_name,
    display_name
  FROM all_brands
  ORDER BY norm_name, priority ASC, sort_ts DESC
),
brand_logos AS (
  SELECT DISTINCT ON (norm_name)
    norm_name,
    logo_url
  FROM all_brands
  WHERE logo_url IS NOT NULL
  ORDER BY norm_name, sort_ts DESC
)
INSERT INTO "brands" ("id", "name", "normalized_name", "logo_url", "is_active", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  rb.display_name,
  rb.norm_name,
  bl.logo_url,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM ranked_brands rb
LEFT JOIN brand_logos bl ON bl.norm_name = rb.norm_name
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "campaigns" c
SET "brand_id" = b."id"
FROM "brands" b
WHERE c."brand_id" IS NULL
  AND btrim(regexp_replace(COALESCE(c."brand_name", ''), '\s+', ' ', 'g')) <> ''
  AND b."normalized_name" = lower(btrim(regexp_replace(c."brand_name", '\s+', ' ', 'g')));

UPDATE "briefs" br
SET "brand_id" = b."id"
FROM "brands" b
WHERE br."brand_id" IS NULL
  AND btrim(regexp_replace(COALESCE(br."brandName", ''), '\s+', ' ', 'g')) <> ''
  AND b."normalized_name" = lower(btrim(regexp_replace(br."brandName", '\s+', ' ', 'g')));

UPDATE "contribution_plans" cp
SET "brand_id" = b."id"
FROM "brands" b
WHERE cp."brand_id" IS NULL
  AND btrim(regexp_replace(COALESCE(cp."brand_name", ''), '\s+', ' ', 'g')) <> ''
  AND b."normalized_name" = lower(btrim(regexp_replace(cp."brand_name", '\s+', ' ', 'g')));

-- 3. Backfill brand_contacts dari briefs."brandContact"
WITH raw_contacts AS (
  SELECT
    br."brand_id",
    btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g'))) AS norm_name,
    MIN(br."createdAt") AS first_seen
  FROM "briefs" br
  WHERE br."brand_id" IS NOT NULL
    AND btrim(regexp_replace(COALESCE(br."brandContact", ''), '\s+', ' ', 'g')) <> ''
  GROUP BY br."brand_id",
    btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g')),
    lower(btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g')))
),
dedup_contacts AS (
  SELECT DISTINCT ON ("brand_id", norm_name)
    "brand_id",
    display_name,
    norm_name,
    first_seen
  FROM raw_contacts
  ORDER BY "brand_id", norm_name, first_seen ASC
),
ranked_contacts AS (
  SELECT
    "brand_id",
    display_name,
    norm_name,
    (ROW_NUMBER() OVER (PARTITION BY "brand_id" ORDER BY first_seen ASC, norm_name ASC) = 1) AS is_primary
  FROM dedup_contacts
)
INSERT INTO "brand_contacts" (
  "id",
  "brand_id",
  "name",
  "normalized_name",
  "email",
  "is_primary",
  "is_active",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  rc."brand_id",
  rc.display_name,
  rc.norm_name,
  CASE
    WHEN rc.display_name ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN rc.display_name
    ELSE NULL
  END,
  rc.is_primary,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM ranked_contacts rc
ON CONFLICT ("brand_id", "normalized_name") DO NOTHING;

UPDATE "briefs" br
SET "brand_contact_id" = bc."id"
FROM "brand_contacts" bc
WHERE br."brand_contact_id" IS NULL
  AND br."brand_id" IS NOT NULL
  AND btrim(regexp_replace(COALESCE(br."brandContact", ''), '\s+', ' ', 'g')) <> ''
  AND bc."brand_id" = br."brand_id"
  AND bc."normalized_name" = lower(btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g')));

-- 4. Backfill packages dari briefs."packageType" & campaigns.package_type
WITH all_packages AS (
  SELECT
    btrim(regexp_replace("packageType", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("packageType", '\s+', ' ', 'g'))) AS norm_name
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("packageType", ''), '\s+', ' ', 'g')) <> ''

  UNION ALL

  SELECT
    btrim(regexp_replace("package_type", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("package_type", '\s+', ' ', 'g'))) AS norm_name
  FROM "campaigns"
  WHERE btrim(regexp_replace(COALESCE("package_type", ''), '\s+', ' ', 'g')) <> ''
),
distinct_packages AS (
  SELECT DISTINCT ON (norm_name) norm_name, display_name
  FROM all_packages
  ORDER BY norm_name, display_name ASC
)
INSERT INTO "packages" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), display_name, norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM distinct_packages
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "briefs" br
SET "package_id" = p."id"
FROM "packages" p
WHERE br."package_id" IS NULL
  AND btrim(regexp_replace(COALESCE(br."packageType", ''), '\s+', ' ', 'g')) <> ''
  AND p."normalized_name" = lower(btrim(regexp_replace(br."packageType", '\s+', ' ', 'g')));

UPDATE "campaigns" c
SET "package_id" = p."id"
FROM "packages" p
WHERE c."package_id" IS NULL
  AND btrim(regexp_replace(COALESCE(c."package_type", ''), '\s+', ' ', 'g')) <> ''
  AND p."normalized_name" = lower(btrim(regexp_replace(c."package_type", '\s+', ' ', 'g')));

-- 5. Backfill lead_sources dari briefs."source"
WITH distinct_sources AS (
  SELECT DISTINCT ON (lower(btrim(regexp_replace("source", '\s+', ' ', 'g'))))
    btrim(regexp_replace("source", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("source", '\s+', ' ', 'g'))) AS norm_name
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("source", ''), '\s+', ' ', 'g')) <> ''
  ORDER BY lower(btrim(regexp_replace("source", '\s+', ' ', 'g'))), "createdAt" ASC
)
INSERT INTO "lead_sources" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), display_name, norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM distinct_sources
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "briefs" br
SET "lead_source_id" = ls."id"
FROM "lead_sources" ls
WHERE br."lead_source_id" IS NULL
  AND btrim(regexp_replace(COALESCE(br."source", ''), '\s+', ' ', 'g')) <> ''
  AND ls."normalized_name" = lower(btrim(regexp_replace(br."source", '\s+', ' ', 'g')));

-- 6. Backfill team_roles dari contribution_plan_members.role (kecualikan role AUTH: ADMIN/EDITOR/VIEWER)
WITH distinct_work_roles AS (
  SELECT DISTINCT ON (lower(btrim(regexp_replace("role", '\s+', ' ', 'g'))))
    btrim(regexp_replace("role", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("role", '\s+', ' ', 'g'))) AS norm_name
  FROM "contribution_plan_members"
  WHERE btrim(regexp_replace(COALESCE("role", ''), '\s+', ' ', 'g')) <> ''
    AND btrim(regexp_replace("role", '\s+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
  ORDER BY lower(btrim(regexp_replace("role", '\s+', ' ', 'g'))), "role" ASC
)
INSERT INTO "team_roles" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), display_name, norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM distinct_work_roles
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "contribution_plan_members" m
SET "team_role_id" = tr."id"
FROM "team_roles" tr
WHERE m."team_role_id" IS NULL
  AND btrim(regexp_replace(COALESCE(m."role", ''), '\s+', ' ', 'g')) <> ''
  AND btrim(regexp_replace(m."role", '\s+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
  AND tr."normalized_name" = lower(btrim(regexp_replace(m."role", '\s+', ' ', 'g')));

-- 7. Backfill staff:
--    (a) 1:1 untuk setiap User yang ada (INTERNAL, user_id unik)
WITH ranked_users AS (
  SELECT
    u."id",
    btrim(regexp_replace(u."name", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace(u."name", '\s+', ' ', 'g'))) AS base_norm,
    u."email",
    ROW_NUMBER() OVER (
      PARTITION BY lower(btrim(regexp_replace(u."name", '\s+', ' ', 'g')))
      ORDER BY u."created_at" ASC, u."id" ASC
    ) AS rn
  FROM "users" u
)
INSERT INTO "staff" (
  "id",
  "name",
  "normalized_name",
  "email",
  "type",
  "is_active",
  "user_id",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  ru.display_name,
  CASE
    WHEN ru.rn = 1 THEN ru.base_norm
    ELSE ru.base_norm || ' (' || lower(btrim(ru."email")) || ')'
  END,
  ru."email",
  'INTERNAL'::"StaffType",
  true,
  ru."id",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM ranked_users ru
ON CONFLICT ("user_id") DO NOTHING;

--    (b) Staf tambahan (EXTERNAL) dari contribution_plan_members.name & briefs."assignedTo" (split koma)
WITH external_staff_candidates AS (
  SELECT
    btrim(regexp_replace(m."name", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace(m."name", '\s+', ' ', 'g'))) AS norm_name
  FROM "contribution_plan_members" m
  WHERE m."user_id" IS NULL
    AND btrim(regexp_replace(COALESCE(m."name", ''), '\s+', ' ', 'g')) <> ''

  UNION ALL

  SELECT
    btrim(regexp_replace(raw_pic, '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace(raw_pic, '\s+', ' ', 'g'))) AS norm_name
  FROM "briefs" br,
  LATERAL unnest(string_to_array(br."assignedTo", ',')) AS raw_pic
  WHERE btrim(regexp_replace(COALESCE(raw_pic, ''), '\s+', ' ', 'g')) <> ''
),
distinct_external_staff AS (
  SELECT DISTINCT ON (norm_name) norm_name, display_name
  FROM external_staff_candidates
  ORDER BY norm_name, display_name ASC
)
INSERT INTO "staff" (
  "id",
  "name",
  "normalized_name",
  "type",
  "is_active",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  display_name,
  norm_name,
  'EXTERNAL'::"StaffType",
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM distinct_external_staff
ON CONFLICT ("normalized_name") DO NOTHING;

--    (c) Isi contribution_plan_members.staff_id (prioritas via user_id, lalu via nama ternormalisasi)
UPDATE "contribution_plan_members" m
SET "staff_id" = s."id"
FROM "staff" s
WHERE m."staff_id" IS NULL
  AND m."user_id" IS NOT NULL
  AND s."user_id" = m."user_id";

UPDATE "contribution_plan_members" m
SET "staff_id" = s."id"
FROM "staff" s
WHERE m."staff_id" IS NULL
  AND btrim(regexp_replace(COALESCE(m."name", ''), '\s+', ' ', 'g')) <> ''
  AND s."normalized_name" = lower(btrim(regexp_replace(m."name", '\s+', ' ', 'g')));

--    (d) Isi brief_assignees dari briefs."assignedTo" (split koma)
INSERT INTO "brief_assignees" ("brief_id", "staff_id", "created_at")
SELECT DISTINCT
  br."id",
  s."id",
  CURRENT_TIMESTAMP
FROM "briefs" br
CROSS JOIN LATERAL unnest(string_to_array(br."assignedTo", ',')) AS raw_pic
JOIN "staff" s
  ON s."normalized_name" = lower(btrim(regexp_replace(raw_pic, '\s+', ' ', 'g')))
WHERE btrim(regexp_replace(COALESCE(raw_pic, ''), '\s+', ' ', 'g')) <> ''
ON CONFLICT ("brief_id", "staff_id") DO NOTHING;

-- 8. Backfill contribution_task_assignees dari contribution_tasks.assignees
--    Deduplikasi member per (plan_id, norm_name) agar selaras dengan memberMap di calculateContribution
WITH canonical_plan_members AS (
  SELECT DISTINCT ON ("plan_id", lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))))
    "id",
    "plan_id",
    lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS norm_name
  FROM "contribution_plan_members"
  WHERE btrim(regexp_replace(COALESCE("name", ''), '\s+', ' ', 'g')) <> ''
  ORDER BY "plan_id", lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))), "id" DESC
)
INSERT INTO "contribution_task_assignees" ("task_id", "member_id", "created_at")
SELECT DISTINCT
  t."id",
  m."id",
  CURRENT_TIMESTAMP
FROM "contribution_tasks" t
CROSS JOIN LATERAL unnest(t."assignees") AS raw_assignee
JOIN canonical_plan_members m
  ON m."plan_id" = t."plan_id"
  AND m.norm_name = lower(btrim(regexp_replace(raw_assignee, '\s+', ' ', 'g')))
WHERE btrim(regexp_replace(COALESCE(raw_assignee, ''), '\s+', ' ', 'g')) <> ''
ON CONFLICT ("task_id", "member_id") DO NOTHING;

-- 9. Backfill contribution_production_cost_splits dari JSONB contribution_production_costs.splits
--    Deduplikasi member per (plan_id, norm_name) agar split tidak pernah tergandakan
WITH canonical_plan_members AS (
  SELECT DISTINCT ON ("plan_id", lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))))
    "id",
    "plan_id",
    lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS norm_name
  FROM "contribution_plan_members"
  WHERE btrim(regexp_replace(COALESCE("name", ''), '\s+', ' ', 'g')) <> ''
  ORDER BY "plan_id", lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))), "id" DESC
)
INSERT INTO "contribution_production_cost_splits" (
  "id",
  "cost_id",
  "member_id",
  "amount",
  "notes",
  "created_at"
)
SELECT
  gen_random_uuid(),
  c."id",
  m."id",
  CASE
    WHEN btrim(COALESCE(s.elem->>'amount', '')) ~ '^-?[0-9]+(\.[0-9]+)?$'
      THEN GREATEST(0, ROUND(btrim(s.elem->>'amount')::numeric))::bigint
    ELSE 0
  END,
  NULLIF(s.elem->>'notes', ''),
  CURRENT_TIMESTAMP
FROM "contribution_production_costs" c
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(c."splits") = 'array' THEN c."splits" ELSE '[]'::jsonb END
) AS s(elem)
JOIN canonical_plan_members m
  ON m."plan_id" = c."plan_id"
  AND m.norm_name = lower(btrim(regexp_replace(COALESCE(s.elem->>'memberName', ''), '\s+', ' ', 'g')))
WHERE btrim(regexp_replace(COALESCE(s.elem->>'memberName', ''), '\s+', ' ', 'g')) <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM "contribution_production_cost_splits" existing
    WHERE existing."cost_id" = c."id"
  );

