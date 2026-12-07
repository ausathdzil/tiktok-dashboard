import { NextRequest, NextResponse } from "next/server";

import { handlers } from "@/auth";
import { checkLoginRateLimit, extractClientIp } from "@/lib/login-rate-limit";

export const { GET } = handlers;

const CREDENTIALS_CALLBACK_PATH = "/api/auth/callback/credentials";

async function extractEmailFromRequest(req: NextRequest): Promise<string | null> {
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.clone().formData();
      const email = formData.get("email");
      return typeof email === "string" ? email : null;
    }

    if (contentType.includes("application/json")) {
      const body = (await req.clone().json()) as { email?: unknown } | null;
      return typeof body?.email === "string" ? body.email : null;
    }

    const text = await req.clone().text();
    if (!text) return null;
    const params = new URLSearchParams(text);
    return params.get("email");
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const pathname = req.nextUrl?.pathname ?? new URL(req.url).pathname;

  if (pathname === CREDENTIALS_CALLBACK_PATH) {
    const ip = extractClientIp(req);
    const email = await extractEmailFromRequest(req);
    const rateLimit = checkLoginRateLimit({ email, ip });

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Terlalu banyak percobaan login. Coba lagi nanti." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }
  }

  return handlers.POST(req);
}
