import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { withAuth } from "@/lib/authz";
import { newPasswordSchema } from "@/lib/password-policy";

const log = createLogger({ module: "api/auth/change-password" });

const schema = z
  .object({
    currentPassword: z.string().min(1, "Password lama wajib diisi"),
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Konfirmasi password wajib diisi"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Password baru tidak cocok",
    path: ["confirmPassword"],
  });

export const POST = withAuth(
  "account:changePassword",
  async (req: NextRequest, { session }) => {
    // session.user.id berasal dari JWT yang kita populate sendiri — kalau
    // missing artinya token stale (session callback sebenarnya sudah handle,
    // tapi defensive di sini juga).
    if (!session.user.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const parsed = schema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, email: true, passwordHash: true },
    });

    if (!user) {
      // Session valid tapi user di-delete dari DB — anomali.
      log.warn({ userId: session.user.id }, "change-password: session user not in DB");
      return NextResponse.json({ error: "User tidak ditemukan" }, { status: 404 });
    }

    const ok = await bcrypt.compare(parsed.currentPassword, user.passwordHash);
    if (!ok) {
      log.warn({ email: user.email }, "change-password: wrong current password");
      return NextResponse.json(
        { error: "Password lama tidak benar" },
        { status: 400 }
      );
    }

    const newHash = await bcrypt.hash(parsed.newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash, mustChangePassword: false },
    });

    log.info({ email: user.email }, "change-password: success");
    return NextResponse.json({ message: "Password berhasil diubah" });
  },
  {
    log,
    errorMessage: "Failed to change password",
    useFirstZodMessage: true,
  }
);
