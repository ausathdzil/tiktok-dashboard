# Brief Status State Machine & Transitions

Status `Brief` mengikuti state machine terarah yang didefinisikan di [`src/lib/brief-status.ts`](../src/lib/brief-status.ts) dan ditegakkan oleh `PATCH /api/briefs/[id]`.

## Daftar Status

`INQUIRY` → `NEGOTIATING` → `CONFIRMED` → `ACTIVE` → `DONE` → `ARCHIVED`

## Tabel Transisi yang Diizinkan

Pembaruan no-op (mengirim `status` yang sama dengan status saat ini) selalu diizinkan untuk mendukung payload `PATCH` parsial.

| Status Saat Ini | Tujuan yang Diizinkan | Keterangan |
| --- | --- | --- |
| `INQUIRY` | `NEGOTIATING`, `ARCHIVED` | Awal masuknya inquiry brand |
| `NEGOTIATING` | `INQUIRY`, `CONFIRMED`, `ARCHIVED` | Dapat kembali ke `INQUIRY` jika negosiasi diulang |
| `CONFIRMED` | `NEGOTIATING`, `ACTIVE`, `ARCHIVED` | Siap dikonversi menjadi campaign aktif |
| `ACTIVE` | `DONE`, `ARCHIVED` | Campaign sedang berjalan |
| `DONE` | `ARCHIVED` | Campaign selesai; hanya bisa diarsipkan |
| `ARCHIVED` | *(tidak ada)* | **Terminal** — tidak dapat diubah kembali (mis. `ARCHIVED` → `INQUIRY` ditolak dengan HTTP `400`) |

## Aturan Khusus

1. **Terminal `ARCHIVED`**: Setelah `Brief` berstatus `ARCHIVED`, seluruh percobaan transisi ke status lain via `PATCH /api/briefs/[id]` ditolak dengan HTTP `400`.
2. **Konversi Otomatis (`convert-to-campaign`)**: Endpoint `POST /api/briefs/[id]/convert-to-campaign` membuat `Campaign` baru dari `Brief` (wajib memiliki `campaignName`, `startDate`, dan `endDate`) dan otomatis memindahkan status `Brief` menjadi `ACTIVE` (alur standar `CONFIRMED` → `ACTIVE`) di dalam satu transaksi database.
