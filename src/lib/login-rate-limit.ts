// In-memory fixed-window rate limiter untuk percobaan login (single-instance).
// Catatan: gunakan Redis jika aplikasi di-scale ke multi-instance.

export const EMAIL_MAX_ATTEMPTS = 5;
export const IP_MAX_ATTEMPTS = 20;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitInput {
  email?: string | null;
  ip?: string | null;
  now?: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: "email" | "ip";
}

type RequestLike =
  | Request
  | Headers
  | { headers?: Headers | Record<string, string | string[] | undefined> }
  | null
  | undefined;

const emailBuckets = new Map<string, RateLimitBucket>();
const ipBuckets = new Map<string, RateLimitBucket>();

function normalizeEmail(email?: string | null): string | null {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

function normalizeIp(ip?: string | null): string | null {
  if (typeof ip !== "string") return null;
  const normalized = ip.trim();
  return normalized.length > 0 ? normalized : null;
}

function readHeader(request: RequestLike, name: string): string | null {
  if (!request) return null;

  if (request instanceof Headers) {
    return request.get(name);
  }

  const headers = "headers" in request ? request.headers : undefined;
  if (!headers) return null;

  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name);
  }

  const record = headers as Record<string, string | string[] | undefined>;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    }
  }
  return null;
}

/**
 * Ekstrak IP client dari header proxy standar (x-forwarded-for, x-real-ip, cf-connecting-ip).
 */
export function extractClientIp(request: RequestLike): string | null {
  const forwardedFor = readHeader(request, "x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = readHeader(request, "x-real-ip");
  if (realIp?.trim()) return realIp.trim();

  const cfIp = readHeader(request, "cf-connecting-ip");
  if (cfIp?.trim()) return cfIp.trim();

  return null;
}

function getActiveBucket(
  store: Map<string, RateLimitBucket>,
  key: string,
  now: number
): RateLimitBucket | null {
  const bucket = store.get(key);
  if (!bucket) return null;
  if (bucket.resetAt <= now) {
    store.delete(key);
    return null;
  }
  return bucket;
}

function incrementBucket(
  store: Map<string, RateLimitBucket>,
  key: string,
  now: number
): void {
  const existing = getActiveBucket(store, key, now);
  if (existing) {
    existing.count += 1;
    return;
  }
  store.set(key, {
    count: 1,
    resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS,
  });
}

/**
 * Cek apakah percobaan login untuk email/IP saat ini diperbolehkan.
 */
export function checkLoginRateLimit({
  email,
  ip,
  now = Date.now(),
}: RateLimitInput): RateLimitCheckResult {
  const normalizedEmail = normalizeEmail(email);
  const normalizedIp = normalizeIp(ip);

  let emailRetryAfter = 0;
  let ipRetryAfter = 0;

  if (normalizedEmail) {
    const bucket = getActiveBucket(emailBuckets, normalizedEmail, now);
    if (bucket && bucket.count >= EMAIL_MAX_ATTEMPTS) {
      emailRetryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    }
  }

  if (normalizedIp) {
    const bucket = getActiveBucket(ipBuckets, normalizedIp, now);
    if (bucket && bucket.count >= IP_MAX_ATTEMPTS) {
      ipRetryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    }
  }

  if (emailRetryAfter > 0 || ipRetryAfter > 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(emailRetryAfter, ipRetryAfter),
      reason: emailRetryAfter >= ipRetryAfter ? "email" : "ip",
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
  };
}

/**
 * Catat kegagalan login ke bucket email dan IP.
 */
export function recordLoginFailure({
  email,
  ip,
  now = Date.now(),
}: RateLimitInput): void {
  const normalizedEmail = normalizeEmail(email);
  const normalizedIp = normalizeIp(ip);

  if (normalizedEmail) {
    incrementBucket(emailBuckets, normalizedEmail, now);
  }
  if (normalizedIp) {
    incrementBucket(ipBuckets, normalizedIp, now);
  }
}

/**
 * Reset rate-limit bucket untuk email/IP tertentu (mis. setelah login berhasil).
 */
export function resetLoginRateLimit({
  email,
  ip,
}: Pick<RateLimitInput, "email" | "ip">): void {
  const normalizedEmail = normalizeEmail(email);
  const normalizedIp = normalizeIp(ip);

  if (normalizedEmail) {
    emailBuckets.delete(normalizedEmail);
  }
  if (normalizedIp) {
    ipBuckets.delete(normalizedIp);
  }
}

/**
 * Bersihkan semua bucket rate-limit (dipakai untuk unit test).
 */
export function clearAllLoginRateLimits(): void {
  emailBuckets.clear();
  ipBuckets.clear();
}
