# Prosedur Migrasi Database Produksi (Supabase + Prisma)

Dokumen ini merupakan prosedur standar operasional untuk menjalankan migrasi skema Prisma pada database produksi **Supabase** secara terkendali, termasuk **Migration A (Expand + Backfill, #5)** dan **Migration B (Contract / Drop Kolom Legacy, #9)** pada Epic Master Data (#4).

> **Peringatan Keras:**
> - **JANGAN PERNAH** menjalankan `pnpm prisma migrate reset`, `pnpm db:reset`, atau `prisma migrate deploy` langsung ke database produksi dari mesin lokal tanpa backup terverifikasi dan jendela maintenance.
> - Migration B (`20261207180000_contract_drop_legacy_master_columns`) bersifat **destruktif** (`DROP COLUMN` 12 kolom lama + `SET NOT NULL` FK wajib) dan **tidak dapat di-rollback tanpa restore dari backup**.

---

## 1. Prasyarat & Konfigurasi Secret

Konfigurasikan GitHub Environment `production` (dengan *Required Reviewers* bila tersedia pada paket GitHub) dan simpan secret terenkripsi berikut:

- `DATABASE_URL`: koneksi PostgreSQL produksi (session pooler Singapore `aws-*-ap-southeast-1.pooler.supabase.com:5432` atau direct host `db.<prod_ref>.supabase.co:5432`), database `postgres`, wajib `sslmode=require` (atau lebih kuat).
- `DIRECT_URL`: koneksi **direct** PostgreSQL produksi pada port **5432** (`sslmode=require`).

Aturan keamanan koneksi (divalidasi otomatis oleh `scripts/production-migration-preflight.mjs`):
- Port **6543** (transaction pooler) dan parameter `pgbouncer=true` **ditolak**.
- Database Preview (`vacjzdfggjsssxerklbg`) **ditolak keras**.
- Bypass advisory lock (`PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK`) **ditolak keras**.
- Kredensial hanya diteruskan lewat environment step yang membutuhkan akses DB; output mentah Prisma yang berpotensi memuat kredensial/SQL disaring.

---

## 2. Gerbang Wajib Sebelum Migration B (Contract, #9)

Sebelum menjalankan Migration B di produksi, seluruh gerbang berikut **wajib lulus**:

1. **Verifikasi kode bebas kolom lama:**
   - `pnpm typecheck`, `pnpm lint`, `pnpm test`, dan `pnpm build` hijau pada `main`.
   - Tidak ada lagi baca/tulis kolom lama (`briefs."brandName"`, `briefs."brandContact"`, `briefs."source"`, `briefs."packageType"`, `briefs."assignedTo"`, `campaigns.brand_name`, `campaigns.package_type`, `contribution_plans.brand_name`, `contribution_plan_members.name`/`.role`, `contribution_tasks.assignees`, `contribution_production_costs.splits`) di kode aplikasi.
2. **Pengujian pada salinan / staging dengan data nyata:**
   - Restore salinan backup produksi ke database staging/salinan lokal.
   - Jalankan audit sebelum Migration A (jika belum): `pnpm tsx scripts/audit-master-data.ts`.
   - Terapkan migrasi pending lewat `DIRECT_URL`: `pnpm prisma migrate deploy`.
   - Jalankan verifikasi read-only: `pnpm tsx scripts/verify-master-data.ts` — wajib `PASS` (0 gap FK, 1:1 `User <-> Staff`, hasil `calculateContribution` stabil terhadap rename `Staff`).
   - Lakukan smoke test UI/API pada salinan staging: daftar & detail Brief, Proposal PDF, Campaign & Report PDF, Contribution Plan editor & PDF, serta Master Data CRUD.

---

## 3. Backup Terverifikasi (Wajib Sebelum Eksekusi Produksi)

Buat **minimal dua lapis pemulihan independen** sebelum menjalankan workflow migrasi:

1. **Snapshot / Backup Dashboard Supabase:**
   - Buka **Supabase Dashboard → Project Produksi → Database → Backups**.
   - Pastikan backup otomatis harian terbaru tersedia (atau aktifkan/catat timestamp PITR jika paket mendukung).
2. **Logical Backup (`pg_dump`) via `DIRECT_URL`:**
   ```bash
   export DIRECT_URL="postgresql://postgres:<PASSWORD>@db.<PROD_REF>.supabase.co:5432/postgres?sslmode=require"
   STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
   BACKUP_FILE="backup_tiktok_prod_${STAMP}.dump"

   pg_dump "$DIRECT_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --schema=public \
     --file="$BACKUP_FILE"

   # Verifikasi integritas arsip & simpan checksum SHA-256
   pg_restore --list "$BACKUP_FILE" | head -n 40
   sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"
   ```
   - **Verifikasi restore test (disarankan):** uji `pg_restore` ke database kosong sementara untuk memastikan arsip tidak korup sebelum menyentuh produksi.
   - Simpan file `.dump` dan `.sha256` di lokasi aman di luar repo Git (**jangan pernah** commit file backup ke Git).

---

## 4. Eksekusi Terkontrol via GitHub Actions

Workflow `.github/workflows/production-db-migration.yml` bersifat **terparameter** (tidak lagi hardcoded untuk satu migrasi) dan hanya dapat dipicu manual (`workflow_dispatch`) dari branch `main`.

### Langkah 4A — Preflight Dry-Run (Read-Only, Aman Dijalankan Berulang)

1. Buka **GitHub → Actions → Guarded Production database migration → Run workflow** pada branch `main`.
2. Isi input:
   - `expected_migrations`: nama folder migrasi pending persis (dipisah koma jika lebih dari satu), contoh:
     - Expand + hardening: `20261206125523_add_master_data_expand_backfill,20261207120000_add_user_must_change_password`
     - Contract Master Data: `20261207180000_contract_drop_legacy_master_columns`
   - `confirmation`: `MIGRATE-PRODUCTION`
   - `recovery_verified`: `true` (hanya setelah backup pada Bagian 3 terverifikasi)
   - `dry_run`: **`true`**
   - `run_master_data_verify`: `true`
3. Tinjau log dan Step Summary:
   - `PRODUCTION DB IDENTITY: PASS`
   - `PRISMA STATUS (before): PASS` dengan daftar pending **sama persis** dengan `expected_migrations`
   - `LEDGER & ROW COUNTS (before): PASS`
   - `verify-master-data.ts`: seluruh pemeriksaan `PASS` (0 gap FK, 1:1 User↔Staff).

### Langkah 4B — Eksekusi Migrasi (`dry_run: false`)

1. Koordinasikan **quiet window** singkat (hindari penulisan besar atau deploy aplikasi bersamaan).
2. Untuk Migration B (destruktif): pastikan aplikasi yang sudah menggunakan kode baru (tanpa kolom lama) siap di-deploy segera setelah migrasi (atau aktifkan maintenance window singkat selama transisi).
3. Jalankan ulang workflow dengan input yang sama, ubah `dry_run` menjadi **`false`**.
4. Workflow akan otomatis menjalankan urutan gate berikut secara atomik:
   1. Validasi konfirmasi manual, repository, branch `main`, dan atestasi backup.
   2. Install toolchain frozen (`pnpm install --frozen-lockfile`) tanpa secret DB.
   3. Preflight read-only (`identity` + `prisma validate/generate` + `before` ledger & row count snapshot).
   4. Verifikasi Master Data pra-migrasi (`scripts/verify-master-data.ts`).
   5. Eksekusi tunggal `pnpm exec prisma migrate deploy` (dengan timeout, tanpa auto-retry) dan validasi output `verifyDeployOutput` bahwa hanya migrasi dalam allowlist yang diterapkan.
   6. Verifikasi pasca-migrasi (`final`): status `Database schema is up to date`, seluruh checksum `_prisma_migrations` valid, dan tidak ada tabel eksisting yang kehilangan baris (`verifyCountRetention`).
   7. Verifikasi Master Data pasca-migrasi (`scripts/verify-master-data.ts` mode `post-contract`: 0 kolom legacy tersisa, FK wajib `NOT NULL`, 1:1 User↔Staff, `calculateContribution` rename-invariant).

---

## 5. Verifikasi Pasca-Migrasi (Smoke Test Aplikasi)

Setelah workflow selesai `PASS` dan rilis aplikasi terbaru aktif di produksi, verifikasi checklist berikut:

- [ ] Login sebagai `ADMIN`, `EDITOR`, dan `VIEWER` berjalan normal.
- [ ] Halaman **Master Data** (`/dashboard/master`) menampilkan semua tab (`Brand`, `Staff`, `Package`, `Lead Source`, `Team Role`).
- [ ] Daftar & detail **Brief** (`/dashboard/briefs`) menampilkan nama Brand, Kontak, Sumber Lead, Paket, dan PIC dari relasi Master Data; export **Proposal PDF** sukses.
- [ ] Daftar & detail **Campaign** (`/dashboard/campaigns`) menampilkan Brand & Paket dari Master Data; export **Campaign Report PDF** sukses.
- [ ] Daftar & editor **Contribution Plan** (`/dashboard/inhouse/contributions`) memuat anggota berbasis `Staff` & `TeamRole`, perhitungan persentase & split biaya produksi akurat, dan export **Contribution PDF** sukses.
- [ ] Uji rename 1 entitas uji di Master Data → nama langsung ter-refleksi di list, detail, dan PDF tanpa mengubah angka kalkulasi kontribusi.

---

## 6. Penanganan Kegagalan & Rencana Pemulihan (Recovery)

- **Jika preflight gagal (`before`):** tidak ada DDL yang dieksekusi. Perbaiki ketidaksesuaian `expected_migrations` atau data gap lalu ulangi `dry_run: true`.
- **Jika blok gate `DO $$` di Migration B gagal:** PostgreSQL otomatis me-rollback transaksi Migration B sehingga tidak ada kolom yang terhapus. Periksa pesan error (baris dengan FK `NULL`), selesaikan backfill, lalu uji ulang di staging.
- **Jika eksekusi gagal sebagian atau perlu pemulihan pasca-Migration B:**
  1. **Jangan** menjalankan ulang workflow secara membabi buta.
  2. Hentikan/pause trafik tulis aplikasi (atau rollback deploy Vercel ke rilis sebelumnya yang sesuai dengan versi skema target).
  3. Pulihkan database dari backup terverifikasi:
     - **Opsi A (Supabase PITR / Backup Restore — disarankan):** lakukan *Point-in-Time Recovery* atau *Restore Backup* dari Dashboard Supabase ke titik sebelum migrasi.
     - **Opsi B (Restore dari `pg_dump` custom format):**
       ```bash
       sha256sum -c "${BACKUP_FILE}.sha256"
       pg_restore \
         --dbname="$DIRECT_URL" \
         --clean \
         --if-exists \
         --no-owner \
         --no-privileges \
         --single-transaction \
         "$BACKUP_FILE"
       ```
  4. Verifikasi kembali status ledger dengan `pnpm exec prisma migrate status` dan jumlah baris tabel utama sebelum membuka kembali trafik aplikasi.

---

Referensi:
- [GitHub manual workflow dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [Supabase Prisma connections](https://supabase.com/docs/guides/database/prisma)
- [Master Data Expand Migration (#5)](./master-data-expand-migration.md)
