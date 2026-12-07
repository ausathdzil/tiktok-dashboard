export const DEFAULT_LOGIN_REDIRECT = "/dashboard/campaigns";

// Karakter kontrol ASCII (0x00-0x1F, 0x7F) ditolak untuk mencegah header/URL injection.
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const DUMMY_ORIGIN = "https://app.local";

/**
 * Validasi dan sanitasi callbackUrl agar hanya mengizinkan path internal
 * dengan satu leading slash (menolak //, /\, origin eksternal, protokol,
 * karakter kontrol, dan /login).
 */
export function sanitizeCallbackUrl(
  raw: string | string[] | null | undefined,
  fallback: string = DEFAULT_LOGIN_REDIRECT
): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== "string") return fallback;
  if (CONTROL_CHAR_REGEX.test(candidate)) return fallback;

  const trimmed = candidate.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (trimmed.includes("\\")) return fallback;

  try {
    const parsed = new URL(trimmed, DUMMY_ORIGIN);
    if (parsed.origin !== DUMMY_ORIGIN) return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return fallback;
    }
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
