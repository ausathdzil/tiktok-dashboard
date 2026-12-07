export const BRIEF_STATUSES = [
  "INQUIRY",
  "NEGOTIATING",
  "CONFIRMED",
  "ACTIVE",
  "DONE",
  "ARCHIVED",
] as const;

export type BriefStatusValue = (typeof BRIEF_STATUSES)[number];

/**
 * Peta transisi status Brief yang diizinkan.
 * `ARCHIVED` bersifat terminal (tidak dapat diubah kembali ke status lain).
 */
export const BRIEF_STATUS_TRANSITIONS: Record<
  BriefStatusValue,
  readonly BriefStatusValue[]
> = {
  INQUIRY: ["NEGOTIATING", "ARCHIVED"],
  NEGOTIATING: ["INQUIRY", "CONFIRMED", "ARCHIVED"],
  CONFIRMED: ["NEGOTIATING", "ACTIVE", "ARCHIVED"],
  ACTIVE: ["DONE", "ARCHIVED"],
  DONE: ["ARCHIVED"],
  ARCHIVED: [],
};

/**
 * Memeriksa apakah transisi status dari `from` ke `to` diizinkan.
 * Pembaruan no-op (`from === to`) tetap diizinkan agar PATCH parsial tidak gagal.
 */
export function isValidBriefStatusTransition(
  from: BriefStatusValue,
  to: BriefStatusValue
): boolean {
  if (from === to) return true;
  return BRIEF_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Menghasilkan pesan error berbahasa Indonesia yang jelas saat transisi status ditolak.
 */
export function getBriefStatusTransitionError(
  from: BriefStatusValue,
  to: BriefStatusValue
): string {
  const allowed = BRIEF_STATUS_TRANSITIONS[from];
  if (allowed.length === 0) {
    return `Status ${from} bersifat final dan tidak dapat diubah ke ${to}`;
  }
  return `Transisi status dari ${from} ke ${to} tidak diizinkan (tujuan yang diizinkan: ${allowed.join(", ")})`;
}

/**
 * Memvalidasi rentang tanggal: `endDate` tidak boleh lebih awal dari `startDate`.
 * Jika salah satu atau keduanya kosong (`null`/`undefined`), dianggap valid.
 */
export function isValidDateRange(
  startDate: Date | null | undefined,
  endDate: Date | null | undefined
): boolean {
  if (!startDate || !endDate) return true;
  return endDate.getTime() >= startDate.getTime();
}
