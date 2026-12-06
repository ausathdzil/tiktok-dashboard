# Master Data — Migration A (Expand + Backfill) (#5)

Dokumen ini menjelaskan strategi **expand + backfill** pada Epic Master Data (#4, sub-issue #5).
Prosedur eksekusi produksi dan migrasi destruktif (**contract** / Migration B) dikelola terpisah di #9.

## 1. Prinsip Additive-Only

Migrasi `prisma/migrations/20261206125523_add_master_data_expand_backfill/migration.sql` bersifat **100% additive**:

- **Tidak ada** `DROP COLUMN`, `DROP TABLE`, atau perubahan `NOT NULL` pada kolom lama.
- Semua kolom string/JSON lama tetap utuh (`briefs."brandName"`, `briefs."brandContact"`, `briefs."source"`, `briefs."packageType"`, `briefs."assignedTo"`, `campaigns.brand_name`, `campaigns.package_type`, `contribution_plans.brand_name`, `contribution_plan_members.name`/`.role`, `contribution_tasks.assignees`, `contribution_production_costs.splits`) sehingga aplikasi tetap berjalan normal selama masa transisi hingga #7 dan #8 selesai.
- **Tabel master baru**:
  - `staff` (`StaffType`: `INTERNAL | EXTERNAL`, `normalized_name` unik, `user_id` 1:1 opsional unik ke `users`)
  - `brands` (`normalized_name` unik, `logo_url`, `industry`, `notes`)
  - `brand_contacts` (`(brand_id, normalized_name)` unik, `is_primary`)
  - `packages` (`normalized_name` unik, `base_price` BigInt, `default_deliverables`, `default_views_guarantee`)
  - `lead_sources` (`normalized_name` unik)
  - `team_roles` (`normalized_name` unik)
- **Tabel relasi baru**:
  - `brief_assignees` (`brief_id`, `staff_id`) — pengganti `briefs."assignedTo"` multi-nama dipisah koma
  - `contribution_task_assignees` (`task_id`, `member_id`) — pengganti `contribution_tasks.assignees`
  - `contribution_production_cost_splits` (`cost_id`, `member_id`, `amount`, `notes`) — pengganti JSONB `contribution_production_costs.splits`
- **Kolom FK nullable baru pada tabel eksisting**:
  - `campaigns`: `brand_id`, `package_id`
  - `briefs`: `brand_id`, `brand_contact_id`, `lead_source_id`, `package_id`
  - `contribution_plans`: `brand_id`
  - `contribution_plan_members`: `staff_id`, `team_role_id`
- **Proteksi referensi**: FK ke tabel master menggunakan `ON DELETE RESTRICT` sehingga data master yang direferensikan tidak dapat di-hard-delete (harus soft-delete via `is_active = false`, lihat #6).

## 2. Normalisasi & Kebijakan Alias

- Normalisasi nama yang dipakai seragam di SQL dan TypeScript (`src/lib/master-data-normalize.ts`):
  ```sql
  lower(btrim(regexp_replace(COALESCE(val, ''), '\s+', ' ', 'g')))
  ```
- Perbedaan huruf besar/kecil dan spasi berlebih (mis. `"Juan"` vs `" juan "`) dikonsolidasikan secara deterministik.
- **Alias lintas-kata (mis. typo `"Aqsa"` vs `"Aqza"` atau singkatan brand) TIDAK ditebak otomatis.** Tinjau output audit bersama tim sebelum mengeksekusi backfill pada database staging/salinan produksi.
- Nilai `contribution_plan_members.role` yang berupa role otorisasi (`'ADMIN'`, `'EDITOR'`, `'VIEWER'`) **tidak** dimasukkan ke `team_roles` (`team_role_id` dibiarkan `NULL` agar peran kerja diisi bersih pada #6/#8).

## 3. Alur Uji pada Database Salinan / Staging

> **Peringatan:** Jangan jalankan `db:reset` atau migrasi langsung ke database Supabase produksi dari mesin lokal. Selalu uji pada salinan/backup database terlebih dahulu.

1. **Jalankan audit read-only sebelum migrasi:**
   ```bash
   pnpm tsx scripts/audit-master-data.ts
   # Opsional ekspor JSON untuk ditinjau tim:
   pnpm tsx scripts/audit-master-data.ts --json /tmp/master-data-audit.json
   ```
   Tinjau daftar `SELECT DISTINCT`, konsolidasi ejaan, serta bagian anomali (`Unmatched Task Assignees` / `Unmatched Production Cost Splits`). Jika ada typo/alias di data nyata, sepakati perbaikannya dengan tim terlebih dahulu.

2. **Terapkan Migration A pada salinan/staging:**
   ```bash
   pnpm prisma migrate deploy
   pnpm prisma generate
   ```

3. **Jalankan skrip verifikasi pasca-backfill (read-only):**
   ```bash
   pnpm tsx scripts/verify-master-data.ts
   ```
   Pastikan seluruh pemeriksaan berstatus `PASS`:
   - 0 baris dengan kolom string lama terisi tetapi FK masih `NULL`
   - 100% `briefs."assignedTo"` cocok dengan jumlah baris `brief_assignees`
   - Setiap `User` memiliki tepat satu `Staff` (`user_id` unik)
   - `calculateContribution` memberi hasil **100% identik** sebelum (string/JSON lama) vs sesudah (relasi FK) untuk seluruh `ContributionPlan` yang ada.

## 4. Rencana Rollback

Karena Migration A bersifat **strictly additive**:

1. **Rollback aplikasi (zero downtime, zero data loss):**
   - Seluruh kolom string/JSON lama masih utuh dan tidak pernah diubah nilainya oleh Migration A.
   - Cukup **jangan switch kode aplikasi** ke kolom FK baru (atau revert deploy aplikasi ke commit sebelum switch #7/#8). Aplikasi tetap berjalan 100% menggunakan kolom lama tanpa perlu menyentuh database.
2. **Rollback skema pada database salinan/staging (opsional, hanya non-produksi):**
   - Jika pengujian pada salinan lokal/staging perlu diulang dari backup, restore langsung dari snapshot/backup sebelum Migration A.
   - Jangan menjalankan `DROP TABLE`/`DROP COLUMN` manual di produksi — ikuti prosedur pemulihan backup pada #9.
