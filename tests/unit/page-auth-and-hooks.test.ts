import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";
import type { Session } from "next-auth";

class RedirectError extends Error {
  constructor(public readonly destination: string) {
    super(`NEXT_REDIRECT:${destination}`);
  }
}

const { mockAuth, mockRedirect, mockUseSession } = vi.hoisted(() => ({
  mockAuth: vi.fn<() => Promise<Session | null>>(),
  mockRedirect: vi.fn((url: string): never => {
    throw new RedirectError(url);
  }),
  mockUseSession: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mockAuth,
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("next-auth/react", () => ({
  useSession: mockUseSession,
}));

import { requirePagePermission } from "@/lib/page-auth";
import { usePermission } from "@/hooks/use-permission";
import { ROLE_BADGE_VARIANT } from "@/lib/permissions";
import ChannelLayout from "@/app/dashboard/channel/layout";
import ImportLayout from "@/app/dashboard/import/layout";
import NewBriefLayout from "@/app/dashboard/briefs/new/layout";
import NewCampaignLayout from "@/app/dashboard/campaigns/new/layout";

function makeSession(role?: Role): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      id: "user-1",
      name: "Test User",
      email: "test@example.com",
      role: role as Role,
    },
  };
}

describe("requirePagePermission()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated user to /login", async () => {
    mockAuth.mockResolvedValue(null);
    await expect(requirePagePermission("brief:read")).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });

  it("redirects unauthorized role to custom redirectTo", async () => {
    mockAuth.mockResolvedValue(makeSession("VIEWER"));
    await expect(
      requirePagePermission("brief:write", "/dashboard/briefs")
    ).rejects.toThrow("NEXT_REDIRECT:/dashboard/briefs");
    expect(mockRedirect).toHaveBeenCalledWith("/dashboard/briefs");
  });

  it("returns session when role has permission", async () => {
    const session = makeSession("EDITOR");
    mockAuth.mockResolvedValue(session);
    const result = await requirePagePermission("brief:write", "/dashboard/briefs");
    expect(result).toBe(session);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("Server layout guards (channel, import, briefs/new, campaigns/new)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const guardCases = [
    {
      name: "ChannelLayout",
      Layout: ChannelLayout,
      fallback: "/dashboard/campaigns",
      allowed: { ADMIN: true, EDITOR: false, VIEWER: false },
    },
    {
      name: "ImportLayout",
      Layout: ImportLayout,
      fallback: "/dashboard/campaigns",
      allowed: { ADMIN: true, EDITOR: false, VIEWER: false },
    },
    {
      name: "NewBriefLayout",
      Layout: NewBriefLayout,
      fallback: "/dashboard/briefs",
      allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
    },
    {
      name: "NewCampaignLayout",
      Layout: NewCampaignLayout,
      fallback: "/dashboard/campaigns",
      allowed: { ADMIN: true, EDITOR: true, VIEWER: false },
    },
  ];

  for (const tc of guardCases) {
    it(`${tc.name} redirects unauthenticated users to /login`, async () => {
      mockAuth.mockResolvedValue(null);
      await expect(tc.Layout({ children: "child" })).rejects.toThrow("NEXT_REDIRECT:/login");
    });

    for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) {
      it(`${tc.name} ${tc.allowed[role] ? "renders" : "redirects"} for ${role}`, async () => {
        mockAuth.mockResolvedValue(makeSession(role));
        if (tc.allowed[role]) {
          const out = await tc.Layout({ children: "child" });
          expect(out).toBeTruthy();
          expect(mockRedirect).not.toHaveBeenCalled();
        } else {
          await expect(tc.Layout({ children: "child" })).rejects.toThrow(
            `NEXT_REDIRECT:${tc.fallback}`
          );
        }
      });
    }
  }
});

describe("usePermission() allow-list behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("always returns false while session is loading", () => {
    mockUseSession.mockReturnValue({ data: null, status: "loading" });
    expect(usePermission("brief:read")).toBe(false);
    expect(usePermission("brief:write")).toBe(false);
    expect(usePermission("channel:manage")).toBe(false);
  });

  it("always returns false when unauthenticated or role is missing/unknown", () => {
    mockUseSession.mockReturnValue({ data: null, status: "unauthenticated" });
    expect(usePermission("brief:read")).toBe(false);

    mockUseSession.mockReturnValue({ data: makeSession(undefined), status: "authenticated" });
    expect(usePermission("brief:read")).toBe(false);
    expect(usePermission("brief:write")).toBe(false);

    mockUseSession.mockReturnValue({
      data: makeSession("UNKNOWN" as unknown as Role),
      status: "authenticated",
    });
    expect(usePermission("brief:read")).toBe(false);
    expect(usePermission("brief:write")).toBe(false);
  });

  it("evaluates allow-list accurately when authenticated", () => {
    mockUseSession.mockReturnValue({ data: makeSession("VIEWER"), status: "authenticated" });
    expect(usePermission("brief:read")).toBe(true);
    expect(usePermission("brief:write")).toBe(false);
    expect(usePermission("inhouse:write")).toBe(false);
    expect(usePermission("contribution:write")).toBe(false);
    expect(usePermission("channel:manage")).toBe(false);

    mockUseSession.mockReturnValue({ data: makeSession("EDITOR"), status: "authenticated" });
    expect(usePermission("brief:write")).toBe(true);
    expect(usePermission("inhouse:write")).toBe(true);
    expect(usePermission("contribution:write")).toBe(true);
    expect(usePermission("channel:manage")).toBe(false);

    mockUseSession.mockReturnValue({ data: makeSession("ADMIN"), status: "authenticated" });
    expect(usePermission("channel:manage")).toBe(true);
    expect(usePermission("import:execute")).toBe(true);
    expect(usePermission("master:delete")).toBe(true);
  });

  it("defines ROLE_BADGE_VARIANT for all roles", () => {
    expect(ROLE_BADGE_VARIANT.ADMIN).toBe("default");
    expect(ROLE_BADGE_VARIANT.EDITOR).toBe("secondary");
    expect(ROLE_BADGE_VARIANT.VIEWER).toBe("outline");
  });
});
