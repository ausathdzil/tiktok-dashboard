import type { NextAuthConfig, Session } from "next-auth";
import type { Role } from "@prisma/client";

// Prefix-prefix yang khusus boleh diakses ADMIN saja.
const ADMIN_ONLY_PREFIXES = ["/dashboard/channel", "/dashboard/import"];

// File ini Edge-safe: TIDAK boleh import Prisma, bcrypt, atau apapun yang
// pakai Node API. Provider Credentials di-wire di src/auth.ts (Node runtime).
export default {
  pages: {
    signIn: "/login",
  },
  providers: [],
  trustHost: true,
  callbacks: {
    // jwt & session ada di sini (bukan di auth.ts) supaya middleware Edge —
    // yang hanya memuat authConfig — ikut punya id/role di session.
    // Hanya manipulasi token; tanpa Prisma / logger / Node API.
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      // Defense terhadap token stale: kalau JWT lama (sebelum migration role)
      // dipakai, token.id / token.role bisa undefined. Return session tanpa
      // user supaya `auth()` & middleware (cek `!!auth?.user`) treat sebagai
      // unauthenticated → redirect ke /login → user re-issue token segar.
      if (typeof token.id !== "string" || !token.role) {
        return { expires: session.expires } as unknown as Session;
      }
      session.user.id = token.id;
      session.user.role = token.role as Role;
      return session;
    },
    authorized({ auth, request: { nextUrl } }) {
      const isAuth = !!auth?.user;
      const path = nextUrl.pathname;
      const isOnDashboard = path.startsWith("/dashboard");

      if (!isOnDashboard) return true;
      if (!isAuth) return false; // → redirect ke pages.signIn

      const role = auth.user.role;
      const isAdminOnly = ADMIN_ONLY_PREFIXES.some((p) => path.startsWith(p));
      if (isAdminOnly && role !== "ADMIN") {
        return Response.redirect(new URL("/dashboard/campaigns", nextUrl));
      }
      return true;
    },
  },
} satisfies NextAuthConfig;
