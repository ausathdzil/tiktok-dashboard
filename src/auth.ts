import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";

import authConfig from "@/auth.config";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { createLogger } from "@/lib/logger";
import {
  checkLoginRateLimit,
  extractClientIp,
  recordLoginFailure,
  resetLoginRateLimit,
} from "@/lib/login-rate-limit";

const log = createLogger({ module: "auth" });

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  secret: env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 hari
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const ip = extractClientIp(request);
        const rawEmail =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : null;

        const rateLimit = checkLoginRateLimit({ email: rawEmail, ip });
        if (!rateLimit.allowed) {
          log.warn(
            { email: rawEmail, ip, reason: rateLimit.reason },
            "login: rate limited"
          );
          return null;
        }

        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) {
          recordLoginFailure({ email: rawEmail, ip });
          return null;
        }

        const { email, password } = parsed.data;
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
          log.warn({ email }, "login: user not found");
          recordLoginFailure({ email, ip });
          return null;
        }

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
          log.warn({ email }, "login: bad password");
          recordLoginFailure({ email, ip });
          return null;
        }

        resetLoginRateLimit({ email });
        log.info({ email, role: user.role }, "login: success");
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
        };
      },
    }),
  ],
  // jwt/session/authorized diwarisi dari authConfig (edge-safe, dipakai juga proxy).
  callbacks: authConfig.callbacks,
});
