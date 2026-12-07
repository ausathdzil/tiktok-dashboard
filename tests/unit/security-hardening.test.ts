import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  isPasswordLengthValid,
  MIN_PASSWORD_LENGTH,
  newPasswordSchema,
} from "@/lib/password-policy";
import {
  DEFAULT_LOGIN_REDIRECT,
  sanitizeCallbackUrl,
} from "@/lib/safe-callback-url";
import {
  checkLoginRateLimit,
  clearAllLoginRateLimits,
  EMAIL_MAX_ATTEMPTS,
  extractClientIp,
  IP_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_WINDOW_MS,
  recordLoginFailure,
  resetLoginRateLimit,
} from "@/lib/login-rate-limit";

const mockAuthHandlers = vi.hoisted(() => ({
  GET: vi.fn(async () => new Response("ok", { status: 200 })),
  POST: vi.fn(async () => new Response("ok", { status: 200 })),
}));

vi.mock("next-auth", () => ({
  default: vi.fn(() => ({
    auth: vi.fn(),
    handlers: mockAuthHandlers,
  })),
}));

vi.mock("@/auth", () => ({
  handlers: mockAuthHandlers,
}));

describe("password policy", () => {
  it("enforces MIN_PASSWORD_LENGTH = 8", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(isPasswordLengthValid("1234567")).toBe(false);
    expect(isPasswordLengthValid("12345678")).toBe(true);
    expect(newPasswordSchema.safeParse("short").success).toBe(false);
    expect(newPasswordSchema.safeParse("validpass").success).toBe(true);
  });
});

describe("sanitizeCallbackUrl", () => {
  it("allows internal single-slash paths with query strings and hashes", () => {
    expect(sanitizeCallbackUrl("/dashboard/briefs?status=ACTIVE#top")).toBe(
      "/dashboard/briefs?status=ACTIVE#top"
    );
    expect(sanitizeCallbackUrl("/dashboard")).toBe("/dashboard");
  });

  it("falls back to /dashboard/campaigns for unsafe or invalid values", () => {
    expect(DEFAULT_LOGIN_REDIRECT).toBe("/dashboard/campaigns");
    expect(sanitizeCallbackUrl("https://evil.com/phish")).toBe(
      DEFAULT_LOGIN_REDIRECT
    );
    expect(sanitizeCallbackUrl("//evil.com")).toBe(DEFAULT_LOGIN_REDIRECT);
    expect(sanitizeCallbackUrl("/\\evil.com")).toBe(DEFAULT_LOGIN_REDIRECT);
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBe(
      DEFAULT_LOGIN_REDIRECT
    );
    expect(sanitizeCallbackUrl("/login")).toBe(DEFAULT_LOGIN_REDIRECT);
    expect(sanitizeCallbackUrl("/login?next=/dashboard")).toBe(
      DEFAULT_LOGIN_REDIRECT
    );
    expect(sanitizeCallbackUrl("/dashboard\r\nSet-Cookie: x=1")).toBe(
      DEFAULT_LOGIN_REDIRECT
    );
    expect(sanitizeCallbackUrl(null)).toBe(DEFAULT_LOGIN_REDIRECT);
    expect(sanitizeCallbackUrl("")).toBe(DEFAULT_LOGIN_REDIRECT);
    expect(sanitizeCallbackUrl(undefined)).toBe(DEFAULT_LOGIN_REDIRECT);
  });
});

describe("login rate limiter", () => {
  beforeEach(() => {
    clearAllLoginRateLimits();
    vi.clearAllMocks();
  });

  it("blocks email after 5 failed attempts and resets on success", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < EMAIL_MAX_ATTEMPTS; i++) {
      expect(
        checkLoginRateLimit({ email: "Salman@Cautools.com", now: t0 }).allowed
      ).toBe(true);
      recordLoginFailure({ email: "salman@cautools.com", now: t0 });
    }

    const blocked = checkLoginRateLimit({
      email: "  SALMAN@cautools.com ",
      now: t0 + 1000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("email");
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    resetLoginRateLimit({ email: "salman@cautools.com" });
    expect(
      checkLoginRateLimit({ email: "salman@cautools.com", now: t0 + 1000 })
        .allowed
    ).toBe(true);
  });

  it("blocks IP after 20 failed attempts across different emails", () => {
    const t0 = 2_000_000;
    for (let i = 0; i < IP_MAX_ATTEMPTS; i++) {
      recordLoginFailure({
        email: `user${i}@cautools.com`,
        ip: "203.0.113.10",
        now: t0,
      });
    }

    const blocked = checkLoginRateLimit({
      email: "fresh@cautools.com",
      ip: "203.0.113.10",
      now: t0 + 500,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("ip");
  });

  it("expires fixed window after 15 minutes", () => {
    const t0 = 3_000_000;
    for (let i = 0; i < EMAIL_MAX_ATTEMPTS; i++) {
      recordLoginFailure({ email: "juan@cautools.com", now: t0 });
    }
    expect(
      checkLoginRateLimit({ email: "juan@cautools.com", now: t0 + 1000 })
        .allowed
    ).toBe(false);

    expect(
      checkLoginRateLimit({
        email: "juan@cautools.com",
        now: t0 + LOGIN_RATE_LIMIT_WINDOW_MS + 1,
      }).allowed
    ).toBe(true);
  });

  it("extracts client IP from proxy headers", () => {
    const req = new Request("http://localhost/api/auth/callback/credentials", {
      headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.1" },
    });
    expect(extractClientIp(req)).toBe("198.51.100.7");
  });

  it("returns HTTP 429 from wrapped /api/auth/[...nextauth] POST when rate-limited", async () => {
    const { POST } = await import("@/app/api/auth/[...nextauth]/route");

    for (let i = 0; i < EMAIL_MAX_ATTEMPTS; i++) {
      recordLoginFailure({
        email: "blocked@cautools.com",
        ip: "198.51.100.42",
      });
    }

    const req = new NextRequest(
      "http://localhost:3000/api/auth/callback/credentials",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": "198.51.100.42",
        },
        body: "email=blocked%40cautools.com&password=wrongpassword",
      }
    );

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    await expect(res.json()).resolves.toEqual({
      error: "Terlalu banyak percobaan login. Coba lagi nanti.",
    });
    expect(mockAuthHandlers.POST).not.toHaveBeenCalled();
  });
});

describe("proxy.ts migration", () => {
  it("exports proxy handler and /dashboard/:path* matcher", async () => {
    const proxyModule = await import("../../proxy");
    expect(typeof proxyModule.proxy).toBe("function");
    expect(proxyModule.default).toBe(proxyModule.proxy);
    expect(proxyModule.config.matcher).toEqual(["/dashboard/:path*"]);
  });

  it("propagates and clears mustChangePassword in authConfig callbacks", async () => {
    const { default: authConfig } = await import("@/auth.config");
    const jwtCb = authConfig.callbacks.jwt;
    const sessionCb = authConfig.callbacks.session;

    const initialToken = await jwtCb({
      token: { sub: "u1" },
      user: {
        id: "u1",
        email: "a@cautools.com",
        name: "A",
        role: "ADMIN",
        mustChangePassword: true,
      },
      account: null,
    } as never);
    expect(initialToken?.mustChangePassword).toBe(true);

    const sessionBefore = await sessionCb({
      session: {
        user: { id: "", role: "ADMIN", name: "A", email: "a@cautools.com" },
        expires: "2099-01-01",
      },
      token: initialToken!,
      user: undefined as never,
      newSession: undefined,
      trigger: "getSession",
    } as never);
    expect(sessionBefore.user.mustChangePassword).toBe(true);

    const updatedToken = await jwtCb({
      token: initialToken!,
      trigger: "update",
      session: { mustChangePassword: false },
    } as never);
    expect(updatedToken?.mustChangePassword).toBe(false);
  });
});

describe("seed hardening", () => {
  it("has no hardcoded default password literal and enforces production guard", async () => {
    const seedPath = path.resolve(process.cwd(), "prisma/seed.ts");
    const seedSource = fs.readFileSync(seedPath, "utf8");

    expect(seedSource).not.toContain("gantibro123");
    expect(seedSource).toContain("mustChangePassword: true");

    const { assertSeedAllowed, resolveSeedPassword } = await import(
      "../../prisma/seed"
    );

    expect(() => assertSeedAllowed({ NODE_ENV: "production" })).toThrow();
    expect(() =>
      assertSeedAllowed({
        NODE_ENV: "production",
        ALLOW_PRODUCTION_SEED: "true",
      })
    ).not.toThrow();

    expect(() =>
      resolveSeedPassword({
        SEED_DEFAULT_PASSWORD: "short",
      })
    ).toThrow();
    expect(resolveSeedPassword({}).length).toBeGreaterThanOrEqual(
      MIN_PASSWORD_LENGTH
    );
  });
});

describe("env validation without REFRESH_SECRET", () => {
  it("parses cleanly without REFRESH_SECRET", async () => {
    const { env } = await import("@/lib/env");
    expect(env.CRON_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.NEXTAUTH_SECRET.length).toBeGreaterThanOrEqual(32);
    expect("REFRESH_SECRET" in env).toBe(false);
  });
});
