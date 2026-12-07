import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { Prisma, type Role } from "@prisma/client";
import type { Session } from "next-auth";
import { z } from "zod";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
}));

vi.mock("@/auth", () => ({
  auth: mockAuth,
}));

import {
  AuthError,
  can,
  GENERIC_SERVER_ERROR,
  PERMISSIONS,
  requirePermission,
  verifyBearerToken,
  withAuth,
  type Permission,
} from "@/lib/authz";

function makeSession(role?: Role, id = "user-1"): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      id,
      name: "Test User",
      email: "test@example.com",
      role: role as Role,
    },
  };
}

const EXPECTED_MATRIX: Record<Permission, Record<Role, boolean>> = {
  "analytics:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "analytics:refresh": { ADMIN: true, EDITOR: true, VIEWER: false },
  "brief:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "brief:readSensitive": { ADMIN: true, EDITOR: true, VIEWER: false },
  "brief:write": { ADMIN: true, EDITOR: true, VIEWER: false },
  "brief:delete": { ADMIN: true, EDITOR: true, VIEWER: false },
  "campaign:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "campaign:write": { ADMIN: true, EDITOR: true, VIEWER: false },
  "campaign:delete": { ADMIN: true, EDITOR: true, VIEWER: false },
  "inhouse:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "inhouse:write": { ADMIN: true, EDITOR: true, VIEWER: false },
  "inhouse:delete": { ADMIN: true, EDITOR: true, VIEWER: false },
  "contribution:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "contribution:readSensitive": { ADMIN: true, EDITOR: true, VIEWER: false },
  "contribution:write": { ADMIN: true, EDITOR: true, VIEWER: false },
  "contribution:delete": { ADMIN: true, EDITOR: true, VIEWER: false },
  "master:read": { ADMIN: true, EDITOR: true, VIEWER: true },
  "master:write": { ADMIN: true, EDITOR: true, VIEWER: false },
  "master:delete": { ADMIN: true, EDITOR: false, VIEWER: false },
  "channel:manage": { ADMIN: true, EDITOR: false, VIEWER: false },
  "import:execute": { ADMIN: true, EDITOR: false, VIEWER: false },
  "user:list": { ADMIN: true, EDITOR: true, VIEWER: true },
  "user:manage": { ADMIN: true, EDITOR: false, VIEWER: false },
  "account:changePassword": { ADMIN: true, EDITOR: true, VIEWER: true },
};

describe("authz: PERMISSIONS & can()", () => {
  it("covers every permission key in EXPECTED_MATRIX", () => {
    const definedKeys = Object.keys(PERMISSIONS).sort();
    const expectedKeys = Object.keys(EXPECTED_MATRIX).sort();
    expect(definedKeys).toEqual(expectedKeys);
  });

  const roles: Role[] = ["ADMIN", "EDITOR", "VIEWER"];
  for (const permission of Object.keys(EXPECTED_MATRIX) as Permission[]) {
    for (const role of roles) {
      it(`can(${role}, "${permission}") === ${EXPECTED_MATRIX[permission][role]}`, () => {
        expect(can(role, permission)).toBe(EXPECTED_MATRIX[permission][role]);
      });
    }
  }

  it("returns false when role is null or undefined", () => {
    expect(can(null, "brief:read")).toBe(false);
    expect(can(undefined, "analytics:read")).toBe(false);
  });
});

describe("authz: requirePermission()", () => {
  it("does not throw when session role has permission", () => {
    expect(() => requirePermission(makeSession("ADMIN"), "channel:manage")).not.toThrow();
    expect(() => requirePermission(makeSession("EDITOR"), "brief:write")).not.toThrow();
    expect(() => requirePermission(makeSession("VIEWER"), "brief:read")).not.toThrow();
  });

  it("throws AuthError 403 when session role lacks permission", async () => {
    let caught: unknown;
    try {
      requirePermission(makeSession("VIEWER"), "brief:write");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AuthError);
    const authErr = caught as AuthError;
    expect(authErr.response.status).toBe(403);
    expect(await authErr.response.json()).toEqual({ error: "Forbidden" });
  });

  it("throws AuthError 403 when session role is missing", () => {
    expect(() => requirePermission(makeSession(undefined), "brief:read")).toThrow(AuthError);
  });
});

describe("authz: withAuth()", () => {
  beforeEach(() => {
    mockAuth.mockReset();
  });

  it("returns 401 when unauthenticated and does not call handler", async () => {
    mockAuth.mockResolvedValue(null);
    const handler = vi.fn();
    const wrapped = withAuth("brief:read", handler);

    const res = await wrapped(new NextRequest("http://localhost/api/briefs"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns 403 when authenticated role is forbidden and does not call handler", async () => {
    mockAuth.mockResolvedValue(makeSession("EDITOR"));
    const handler = vi.fn();
    const wrapped = withAuth("channel:manage", handler);

    const res = await wrapped(new NextRequest("http://localhost/api/channel-config"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Forbidden" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes session and params to handler when authorized", async () => {
    const session = makeSession("ADMIN", "admin-42");
    mockAuth.mockResolvedValue(session);

    const wrapped = withAuth<{ id: string }>(
      "brief:read",
      async (_req, { session: s, params }) => {
        const { id } = await params;
        return NextResponse.json({ id, userId: s.user.id });
      }
    );

    const res = await wrapped(new NextRequest("http://localhost/api/briefs/abc"), {
      params: Promise.resolve({ id: "abc" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "abc", userId: "admin-42" });
  });

  it("maps ZodError to 400 with issue details", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const schema = z.object({ name: z.string().min(3, "Nama minimal 3 karakter") });

    const wrappedDefault = withAuth("brief:write", async () => {
      schema.parse({ name: "a" });
      return NextResponse.json({ ok: true });
    });

    const resDefault = await wrappedDefault(new NextRequest("http://localhost/api/briefs"));
    expect(resDefault.status).toBe(400);
    const bodyDefault = await resDefault.json();
    expect(bodyDefault.error).toBe("Validation failed");
    expect(Array.isArray(bodyDefault.details)).toBe(true);
    expect(bodyDefault.details).toHaveLength(1);

    const wrappedFirst = withAuth(
      "account:changePassword",
      async () => {
        schema.parse({ name: "a" });
        return NextResponse.json({ ok: true });
      },
      { useFirstZodMessage: true }
    );

    const resFirst = await wrappedFirst(new NextRequest("http://localhost/api/auth/change-password"));
    expect(resFirst.status).toBe(400);
    const bodyFirst = await resFirst.json();
    expect(bodyFirst.error).toBe("Nama minimal 3 karakter");
  });

  it("maps SyntaxError (invalid JSON) to 400", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const wrapped = withAuth("brief:write", async (req) => {
      await req.json();
      return NextResponse.json({ ok: true });
    });

    const req = new NextRequest("http://localhost/api/briefs", {
      method: "POST",
      body: "{invalid-json",
      headers: { "content-type": "application/json" },
    });
    const res = await wrapped(req);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Format JSON tidak valid" });
  });

  it("maps Prisma P2025 to 404 with custom or default message", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const p2025 = new Prisma.PrismaClientKnownRequestError("Record not found", {
      code: "P2025",
      clientVersion: "6.19.3",
    });

    const wrapped = withAuth(
      "brief:delete",
      async () => {
        throw p2025;
      },
      { notFoundMessage: "Brief not found" }
    );

    const res = await wrapped(new NextRequest("http://localhost/api/briefs/missing"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Brief not found" });
  });

  it("maps unexpected errors to 500 with generic message and logs real error", async () => {
    mockAuth.mockResolvedValue(makeSession("ADMIN"));
    const mockLogger = { error: vi.fn() };
    const secretDetail = "FATAL: password authentication failed for user postgres";

    const wrapped = withAuth(
      "brief:read",
      async () => {
        throw new Error(secretDetail);
      },
      { log: mockLogger, errorMessage: "DB failure" }
    );

    const res = await wrapped(new NextRequest("http://localhost/api/briefs"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ error: GENERIC_SERVER_ERROR });
    expect(JSON.stringify(body)).not.toContain(secretDetail);
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: secretDetail, permission: "brief:read" }),
      "DB failure"
    );
  });
});

describe("authz: verifyBearerToken()", () => {
  const secret = "super_secret_cron_token_1234567890";

  it("returns true for exact Bearer match", () => {
    expect(verifyBearerToken(`Bearer ${secret}`, secret)).toBe(true);
  });

  it("returns false for wrong token of same or different length", () => {
    expect(verifyBearerToken("Bearer super_secret_cron_token_1234567899", secret)).toBe(false);
    expect(verifyBearerToken("Bearer short", secret)).toBe(false);
    expect(verifyBearerToken(`Bearer ${secret}extra`, secret)).toBe(false);
  });

  it("returns false for missing header, wrong scheme, or empty secret", () => {
    expect(verifyBearerToken(null, secret)).toBe(false);
    expect(verifyBearerToken(undefined, secret)).toBe(false);
    expect(verifyBearerToken("", secret)).toBe(false);
    expect(verifyBearerToken(secret, secret)).toBe(false);
    expect(verifyBearerToken(`Basic ${secret}`, secret)).toBe(false);
    expect(verifyBearerToken(`Bearer ${secret}`, "")).toBe(false);
  });
});
