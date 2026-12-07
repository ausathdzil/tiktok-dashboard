import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { z } from "zod";

import {
  AuthError,
  getSessionOrThrow,
  handleAuthError,
} from "@/lib/auth-helpers";
import { createLogger } from "@/lib/logger";
import { can, PERMISSIONS, type Permission } from "@/lib/permissions";

export { AuthError, can, getSessionOrThrow, handleAuthError, PERMISSIONS };
export type { Permission };

export const GENERIC_SERVER_ERROR = "Terjadi kesalahan pada server";

const defaultLog = createLogger({ module: "lib/authz" });

export interface AuthRouteContext<
  TParams extends Record<string, string> = Record<string, string>,
> {
  session: Session;
  params: Promise<TParams>;
}

export type AuthRouteHandler<
  TParams extends Record<string, string> = Record<string, string>,
> = (
  req: NextRequest,
  ctx: AuthRouteContext<TParams>
) => Promise<NextResponse> | NextResponse;

export interface WithAuthOptions {
  /** Logger per-route agar log error tetap memuat konteks modul. */
  log?: { error: (obj: Record<string, unknown>, msg: string) => void };
  /** Pesan log saat terjadi error tak tertangani (hanya ditulis ke log, bukan ke klien). */
  errorMessage?: string;
  /** Pesan 404 khusus saat Prisma melempar P2025. */
  notFoundMessage?: string;
  /** Jika true, gunakan pesan issue Zod pertama sebagai `error` di respons 400. */
  useFirstZodMessage?: boolean;
}

/**
 * Memastikan session aktif memiliki `permission` tertentu.
 * Melempar `AuthError` 403 jika tidak berhak.
 */
export function requirePermission(session: Session, permission: Permission): void {
  const role = session.user?.role;
  if (!can(role, permission)) {
    throw new AuthError(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
      `Forbidden (role=${role ?? "none"}, permission=${permission})`
    );
  }
}

/**
 * Wrapper terpusat untuk Next.js App Router API route handlers:
 * 1. Mengambil session aktif (`401` jika belum login)
 * 2. Memeriksa permission berbasis `PERMISSIONS` (`403` jika tidak berhak)
 * 3. Menangani error secara seragam:
 *    - `AuthError` -> respons auth (401/403)
 *    - `ZodError` -> 400 dengan detail field
 *    - `SyntaxError` (JSON malformed) -> 400
 *    - Prisma `P2025` -> 404
 *    - Lainnya -> 500 generik (detail error hanya dicatat di log)
 */
export function withAuth<
  TParams extends Record<string, string> = Record<string, string>,
>(
  permission: Permission,
  handler: AuthRouteHandler<TParams>,
  options?: WithAuthOptions
) {
  return async (
    req: NextRequest,
    context?: { params: Promise<TParams> }
  ): Promise<NextResponse> => {
    try {
      const session = await getSessionOrThrow();
      requirePermission(session, permission);

      const params = context?.params ?? Promise.resolve({} as TParams);
      return await handler(req, { session, params });
    } catch (err) {
      const authResp = handleAuthError(err);
      if (authResp) return authResp;

      if (err instanceof z.ZodError) {
        const message = options?.useFirstZodMessage
          ? (err.issues[0]?.message ?? "Validation failed")
          : "Validation failed";
        return NextResponse.json(
          { error: message, details: err.issues },
          { status: 400 }
        );
      }

      if (err instanceof SyntaxError) {
        return NextResponse.json(
          { error: "Format JSON tidak valid" },
          { status: 400 }
        );
      }

      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2025"
      ) {
        return NextResponse.json(
          { error: options?.notFoundMessage ?? "Data tidak ditemukan" },
          { status: 404 }
        );
      }

      const msg = err instanceof Error ? err.message : String(err);
      const logger = options?.log ?? defaultLog;
      logger.error(
        {
          error: msg,
          permission,
        },
        options?.errorMessage ?? "Unhandled API error"
      );

      return NextResponse.json(
        { error: GENERIC_SERVER_ERROR },
        { status: 500 }
      );
    }
  };
}

/**
 * Membandingkan header `Authorization: Bearer <token>` terhadap secret
 * secara constant-time menggunakan SHA-256 + `crypto.timingSafeEqual`
 * sehingga panjang buffer selalu seragam (32 byte) dan aman dari timing attack.
 */
export function verifyBearerToken(
  authHeader: string | null | undefined,
  expectedSecret: string
): boolean {
  if (!authHeader || !expectedSecret) return false;
  const expectedHeader = `Bearer ${expectedSecret}`;
  const providedDigest = createHash("sha256").update(authHeader, "utf8").digest();
  const expectedDigest = createHash("sha256").update(expectedHeader, "utf8").digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}
