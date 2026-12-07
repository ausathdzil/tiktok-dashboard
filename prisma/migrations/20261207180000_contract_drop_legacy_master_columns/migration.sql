-- ============================================================================
-- Master Data — Migration B (Contract Phase, #9)
-- ============================================================================
-- PERINGATAN: Migrasi ini DESTRUKTIF (DROP COLUMN 12 kolom string/JSON lama
-- dan SET NOT NULL pada FK wajib). Wajib dijalankan HANYA setelah:
--   1. Backup/snapshot Supabase terverifikasi tersedia.
--   2. Migration A (20261206125523_add_master_data_expand_backfill) sudah
--      diterapkan dan lolos `pnpm tsx scripts/verify-master-data.ts`.
--   3. Pengujian pada salinan/staging dengan data nyata lolos 100%.
--
-- Seluruh DDL dijalankan atomik dalam satu transaksi PostgreSQL; jika gate
-- verifikasi pre-contract (blok DO $$) gagal, seluruh migrasi otomatis
-- di-rollback tanpa ada satu pun kolom yang terhapus.
-- ============================================================================

-- 1. Izinkan member_id NULL pada contribution_production_cost_splits agar
--    split biaya produksi untuk Vendor Eksternal / Kas Umum tetap tersimpan
--    secara relasional tanpa bergantung pada kolom JSON lama.
ALTER TABLE "contribution_production_cost_splits"
  ALTER COLUMN "member_id" DROP NOT NULL;

-- 2. Final idempotent catch-up backfill (mengamankan baris yang mungkin
--    ditulis selama jeda antara Migration A dan Migration B)

-- 2a. Brands catch-up
INSERT INTO "brands" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  src.display_name,
  src.norm_name,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (norm_name)
    norm_name,
    display_name
  FROM (
    SELECT
      btrim(regexp_replace("brand_name", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("brand_name", '\s+', ' ', 'g'))) AS norm_name
    FROM "campaigns"
    WHERE "brand_id" IS NULL
      AND btrim(regexp_replace(COALESCE("brand_name", ''), '\s+', ' ', 'g')) <> ''
    UNION ALL
    SELECT
      btrim(regexp_replace("brandName", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("brandName", '\s+', ' ', 'g'))) AS norm_name
    FROM "briefs"
    WHERE "brand_id" IS NULL
      AND btrim(regexp_replace(COALESCE("brandName", ''), '\s+', ' ', 'g')) <> ''
    UNION ALL
    SELECT
      btrim(regexp_replace("brand_name", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("brand_name", '\s+', ' ', 'g'))) AS norm_name
    FROM "contribution_plans"
    WHERE "brand_id" IS NULL
      AND btrim(regexp_replace(COALESCE("brand_name", ''), '\s+', ' ', 'g')) <> ''
  ) u
  ORDER BY norm_name, display_name
) src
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

-- 2b. BrandContacts catch-up
INSERT INTO "brand_contacts" ("id", "brand_id", "name", "normalized_name", "is_primary", "is_active", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  src.brand_id,
  src.display_name,
  src.norm_name,
  false,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON ("brand_id", lower(btrim(regexp_replace("brandContact", '\s+', ' ', 'g'))))
    "brand_id",
    btrim(regexp_replace("brandContact", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("brandContact", '\s+', ' ', 'g'))) AS norm_name
  FROM "briefs"
  WHERE "brand_id" IS NOT NULL
    AND "brand_contact_id" IS NULL
    AND btrim(regexp_replace(COALESCE("brandContact", ''), '\s+', ' ', 'g')) <> ''
  ORDER BY "brand_id", lower(btrim(regexp_replace("brandContact", '\s+', ' ', 'g'))), "updatedAt" DESC
) src
ON CONFLICT ("brand_id", "normalized_name") DO NOTHING;

UPDATE "briefs" br
SET "brand_contact_id" = bc."id"
FROM "brand_contacts" bc
WHERE br."brand_contact_id" IS NULL
  AND br."brand_id" IS NOT NULL
  AND bc."brand_id" = br."brand_id"
  AND btrim(regexp_replace(COALESCE(br."brandContact", ''), '\s+', ' ', 'g')) <> ''
  AND bc."normalized_name" = lower(btrim(regexp_replace(br."brandContact", '\s+', ' ', 'g')));

-- 2c. Packages & LeadSources catch-up
INSERT INTO "packages" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), src.display_name, src.norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (norm_name) norm_name, display_name
  FROM (
    SELECT
      btrim(regexp_replace("package_type", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("package_type", '\s+', ' ', 'g'))) AS norm_name
    FROM "campaigns"
    WHERE "package_id" IS NULL
      AND btrim(regexp_replace(COALESCE("package_type", ''), '\s+', ' ', 'g')) <> ''
    UNION ALL
    SELECT
      btrim(regexp_replace("packageType", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("packageType", '\s+', ' ', 'g'))) AS norm_name
    FROM "briefs"
    WHERE "package_id" IS NULL
      AND btrim(regexp_replace(COALESCE("packageType", ''), '\s+', ' ', 'g')) <> ''
  ) u
  ORDER BY norm_name, display_name
) src
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "campaigns" c
SET "package_id" = p."id"
FROM "packages" p
WHERE c."package_id" IS NULL
  AND btrim(regexp_replace(COALESCE(c."package_type", ''), '\s+', ' ', 'g')) <> ''
  AND p."normalized_name" = lower(btrim(regexp_replace(c."package_type", '\s+', ' ', 'g')));

UPDATE "briefs" br
SET "package_id" = p."id"
FROM "packages" p
WHERE br."package_id" IS NULL
  AND btrim(regexp_replace(COALESCE(br."packageType", ''), '\s+', ' ', 'g')) <> ''
  AND p."normalized_name" = lower(btrim(regexp_replace(br."packageType", '\s+', ' ', 'g')));

INSERT INTO "lead_sources" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), src.display_name, src.norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (lower(btrim(regexp_replace("source", '\s+', ' ', 'g'))))
    btrim(regexp_replace("source", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("source", '\s+', ' ', 'g'))) AS norm_name
  FROM "briefs"
  WHERE "lead_source_id" IS NULL
    AND btrim(regexp_replace(COALESCE("source", ''), '\s+', ' ', 'g')) <> ''
) src
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "briefs" br
SET "lead_source_id" = ls."id"
FROM "lead_sources" ls
WHERE br."lead_source_id" IS NULL
  AND btrim(regexp_replace(COALESCE(br."source", ''), '\s+', ' ', 'g')) <> ''
  AND ls."normalized_name" = lower(btrim(regexp_replace(br."source", '\s+', ' ', 'g')));

-- 2d. TeamRoles (non-auth), Users 1:1 Staff, BriefAssignees & Member Staff catch-up
INSERT INTO "team_roles" ("id", "name", "normalized_name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), src.display_name, src.norm_name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (lower(btrim(regexp_replace("role", '\s+', ' ', 'g'))))
    btrim(regexp_replace("role", '\s+', ' ', 'g')) AS display_name,
    lower(btrim(regexp_replace("role", '\s+', ' ', 'g'))) AS norm_name
  FROM "contribution_plan_members"
  WHERE "team_role_id" IS NULL
    AND btrim(regexp_replace(COALESCE("role", ''), '\s+', ' ', 'g')) <> ''
    AND btrim(regexp_replace("role", '\s+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
) src
ON CONFLICT ("normalized_name") DO NOTHING;

UPDATE "contribution_plan_members" m
SET "team_role_id" = tr."id"
FROM "team_roles" tr
WHERE m."team_role_id" IS NULL
  AND btrim(regexp_replace(COALESCE(m."role", ''), '\s+', ' ', 'g')) <> ''
  AND btrim(regexp_replace(m."role", '\s+', ' ', 'g')) NOT IN ('ADMIN', 'EDITOR', 'VIEWER')
  AND tr."normalized_name" = lower(btrim(regexp_replace(m."role", '\s+', ' ', 'g')));

-- Pastikan setiap User yang dibuat setelah Migration A juga memiliki Staff 1:1
INSERT INTO "staff" ("id", "name", "normalized_name", "email", "type", "is_active", "user_id", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  btrim(regexp_replace(u."name", '\s+', ' ', 'g')),
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "staff" s
      WHERE s."normalized_name" = lower(btrim(regexp_replace(u."name", '\s+', ' ', 'g')))
    )
      THEN lower(btrim(regexp_replace(u."name", '\s+', ' ', 'g'))) || ' (' || lower(u."email") || ')'
    ELSE lower(btrim(regexp_replace(u."name", '\s+', ' ', 'g')))
  END,
  u."email",
  'INTERNAL'::"StaffType",
  true,
  u."id",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "users" u
WHERE NOT EXISTS (
  SELECT 1 FROM "staff" s WHERE s."user_id" = u."id"
)
ON CONFLICT ("user_id") DO NOTHING;

-- Pastikan staf eksternal dari contribution_plan_members.name dan briefs."assignedTo" tersedia di tabel staff
INSERT INTO "staff" ("id", "name", "normalized_name", "type", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), src.display_name, src.norm_name, 'EXTERNAL'::"StaffType", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (norm_name) norm_name, display_name
  FROM (
    SELECT
      btrim(regexp_replace("name", '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS norm_name
    FROM "contribution_plan_members"
    WHERE "staff_id" IS NULL
      AND btrim(regexp_replace(COALESCE("name", ''), '\s+', ' ', 'g')) <> ''
    UNION ALL
    SELECT
      btrim(regexp_replace(raw_pic, '\s+', ' ', 'g')) AS display_name,
      lower(btrim(regexp_replace(raw_pic, '\s+', ' ', 'g'))) AS norm_name
    FROM "briefs" br
    CROSS JOIN LATERAL unnest(string_to_array(br."assignedTo", ',')) AS raw_pic
    WHERE btrim(regexp_replace(COALESCE(raw_pic, ''), '\s+', ' ', 'g')) <> ''
  ) u
  ORDER BY norm_name, display_name
) src
ON CONFLICT ("normalized_name") DO NOTHING;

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

-- Catch-up brief_assignees untuk brief yang ditulis dengan "assignedTo" sebelum switch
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
  AND NOT EXISTS (
    SELECT 1 FROM "brief_assignees" existing WHERE existing."brief_id" = br."id"
  )
ON CONFLICT ("brief_id", "staff_id") DO NOTHING;

-- 2e. ContributionTaskAssignees catch-up (untuk task non-all-team yang belum punya relasi)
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
WHERE t."is_all_team" = false
  AND btrim(regexp_replace(COALESCE(raw_assignee, ''), '\s+', ' ', 'g')) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "contribution_task_assignees" existing WHERE existing."task_id" = t."id"
  )
ON CONFLICT ("task_id", "member_id") DO NOTHING;

-- 2f. ContributionProductionCostSplits catch-up (termasuk split Vendor/Eksternal sebagai member_id NULL)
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
  CASE
    WHEN m."id" IS NULL THEN
      COALESCE(
        NULLIF(btrim(COALESCE(s.elem->>'notes', '')), ''),
        NULLIF(btrim(COALESCE(s.elem->>'memberName', '')), '')
      )
    ELSE NULLIF(s.elem->>'notes', '')
  END,
  CURRENT_TIMESTAMP
FROM "contribution_production_costs" c
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(c."splits") = 'array' THEN c."splits" ELSE '[]'::jsonb END
) AS s(elem)
LEFT JOIN canonical_plan_members m
  ON m."plan_id" = c."plan_id"
  AND m.norm_name = lower(btrim(regexp_replace(COALESCE(s.elem->>'memberName', ''), '\s+', ' ', 'g')))
WHERE btrim(regexp_replace(COALESCE(s.elem->>'memberName', ''), '\s+', ' ', 'g')) <> ''
  AND (
    -- Belum ada split sama sekali untuk cost ini, ATAU ini entri vendor/eksternal yang dilewati Migration A
    NOT EXISTS (
      SELECT 1 FROM "contribution_production_cost_splits" existing WHERE existing."cost_id" = c."id"
    )
    OR (
      m."id" IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM "contribution_production_cost_splits" existing
        WHERE existing."cost_id" = c."id"
          AND existing."member_id" IS NULL
      )
    )
  );

-- 3. Strict Pre-Contract Assertion Gate: batalkan transaksi jika masih ada FK wajib NULL atau gap
DO $$
DECLARE
  gap_count integer;
BEGIN
  SELECT COUNT(*) INTO gap_count
  FROM "users" u
  LEFT JOIN "staff" s ON s."user_id" = u."id"
  WHERE s."id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % user tidak memiliki relasi staff 1:1', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count FROM "briefs" WHERE "brand_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris briefs memiliki brand_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count FROM "campaigns" WHERE "brand_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris campaigns memiliki brand_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count FROM "contribution_plan_members" WHERE "staff_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris contribution_plan_members memiliki staff_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "briefs" br
  WHERE btrim(regexp_replace(COALESCE(br."assignedTo", ''), '\s+', ' ', 'g')) <> ''
    AND NOT EXISTS (
      SELECT 1 FROM "brief_assignees" ba WHERE ba."brief_id" = br."id"
    );
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris briefs punya assignedTo tetapi brief_assignees kosong', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("brandContact", ''), '\s+', ' ', 'g')) <> ''
    AND "brand_contact_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris briefs punya brandContact tetapi brand_contact_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("source", ''), '\s+', ' ', 'g')) <> ''
    AND "lead_source_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris briefs punya source tetapi lead_source_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "briefs"
  WHERE btrim(regexp_replace(COALESCE("packageType", ''), '\s+', ' ', 'g')) <> ''
    AND "package_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris briefs punya packageType tetapi package_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "campaigns"
  WHERE btrim(regexp_replace(COALESCE("package_type", ''), '\s+', ' ', 'g')) <> ''
    AND "package_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris campaigns punya package_type tetapi package_id NULL', gap_count;
  END IF;

  SELECT COUNT(*) INTO gap_count
  FROM "contribution_plans"
  WHERE btrim(regexp_replace(COALESCE("brand_name", ''), '\s+', ' ', 'g')) <> ''
    AND "brand_id" IS NULL;
  IF gap_count > 0 THEN
    RAISE EXCEPTION 'Pre-contract gate gagal: % baris contribution_plans punya brand_name tetapi brand_id NULL', gap_count;
  END IF;
END $$;

-- 4. Jadikan FK wajib menjadi NOT NULL
ALTER TABLE "briefs" ALTER COLUMN "brand_id" SET NOT NULL;
ALTER TABLE "campaigns" ALTER COLUMN "brand_id" SET NOT NULL;
ALTER TABLE "contribution_plan_members" ALTER COLUMN "staff_id" SET NOT NULL;

-- 5. Hapus 12 kolom string/JSON legacy (Contract Phase)
ALTER TABLE "briefs"
  DROP COLUMN "brandName",
  DROP COLUMN "brandContact",
  DROP COLUMN "source",
  DROP COLUMN "packageType",
  DROP COLUMN "assignedTo";

ALTER TABLE "campaigns"
  DROP COLUMN "brand_name",
  DROP COLUMN "package_type";

ALTER TABLE "contribution_plans"
  DROP COLUMN "brand_name";

ALTER TABLE "contribution_plan_members"
  DROP COLUMN "name",
  DROP COLUMN "role";

ALTER TABLE "contribution_tasks"
  DROP COLUMN "assignees";

ALTER TABLE "contribution_production_costs"
  DROP COLUMN "splits";
