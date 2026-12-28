import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: { user: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  authErrorResponse: vi.fn(),
  apiError: (error: string, status: number, code: string) =>
    Response.json({ error, code }, { status }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { LENIENT: {} },
}));
vi.mock("@/lib/sanitize", () => ({ sanitizeUserInput: (value: string) => value }));

import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { GET, PATCH } from "./route";

describe("current user admin status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true, user: { id: 1 },
    } as never);
  });

  it("includes the current administrator status on profile reads", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 1, isAdmin: true, role: "super_admin",
    } as never);
    const response = await GET(new NextRequest("https://example.test/api/v1/users/me"));
    expect(await response.json()).toMatchObject({ user: { isAdmin: true, role: "super_admin" } });
    expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ isAdmin: true, role: true }),
    }));
  });

  it("returns admin status after profile edits but never accepts privilege updates", async () => {
    vi.mocked(prisma.user.update).mockResolvedValue({
      id: 1, isAdmin: false, role: "user", firstName: "Scout",
    } as never);
    const response = await PATCH(new NextRequest("https://example.test/api/v1/users/me", {
      method: "PATCH",
      body: JSON.stringify({ firstName: "Scout", isAdmin: true, role: "super_admin" }),
    }));
    expect(await response.json()).toMatchObject({ user: { isAdmin: false, role: "user" } });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { firstName: "Scout" },
      select: expect.objectContaining({ isAdmin: true, role: true }),
    }));
  });
});
