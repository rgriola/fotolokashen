import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import prisma from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";

vi.mock("@/lib/prisma", () => ({
  default: { user: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/lib/auth", () => ({
  generateVerificationToken: vi.fn(() => "verification-token"),
  hashToken: vi.fn(() => "hash"),
}));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));
vi.mock("@/lib/api-middleware", () => ({
  apiResponse: (data: unknown) => Response.json(data),
  apiError: (error: string, status: number, code: string) =>
    Response.json({ error, code }, { status }),
}));

describe("resend verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 1,
      email: "example@example.com",
      username: "example",
      emailVerified: false,
    } as Awaited<ReturnType<typeof prisma.user.findUnique>>);
    vi.mocked(sendVerificationEmail).mockResolvedValue(true);
  });

  it.each([
    ["ios", "ios"],
    ["other", undefined],
  ])("passes only the supported platform %s", async (platform, expected) => {
    const request = new NextRequest(
      "https://example.com/api/auth/resend-verification",
      {
        method: "POST",
        body: JSON.stringify({ email: "example@example.com", platform }),
      },
    );
    expect((await POST(request)).status).toBe(200);
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "example@example.com",
      "verification-token",
      "example",
      expected,
    );
  });
});
