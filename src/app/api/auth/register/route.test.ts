import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import prisma from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";
import { verifySignupChallenge } from "@/lib/turnstile";
import { isUsernameAvailable } from "@/lib/username-utils";

vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    session: { deleteMany: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/auth", () => ({
  hashPassword: vi.fn(async () => "password-hash"),
  generateToken: vi.fn(() => "token"),
  generateVerificationToken: vi.fn(() => "verification-token"),
  hashToken: vi.fn(() => "verification-hash"),
}));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: vi.fn() }));
vi.mock("@/lib/username-utils", () => ({
  validateUsername: vi.fn(() => ({ valid: true })),
  isUsernameAvailable: vi.fn(),
}));
vi.mock("@/lib/turnstile", () => ({ verifySignupChallenge: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
  RateLimitPresets: { SIGNUP: {} },
}));
vi.mock("@/lib/api-middleware", () => ({
  apiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
  apiError: (error: string, status: number, code: string) =>
    Response.json({ error, code }, { status }),
  setAuthCookie: vi.fn(),
}));

const payload = {
  email: "Example@Example.com",
  username: "example",
  password: "Password123",
  ageConfirmed: true,
  turnstileToken: "challenge-token",
};

function request(body: Record<string, unknown> = payload) {
  return new NextRequest("https://example.com/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(verifySignupChallenge).mockResolvedValue("valid");
    vi.mocked(isUsernameAvailable).mockResolvedValue(true);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(sendVerificationEmail).mockResolvedValue(true);
    vi.mocked(prisma.user.create).mockResolvedValue({
      id: 1,
      email: "example@example.com",
      username: "example",
      dateOfBirth: null,
      createdAt: new Date("2026-01-01"),
    } as Awaited<ReturnType<typeof prisma.user.create>>);
  });

  it.each([
    { ...payload, ageConfirmed: false },
    { ...payload, ageConfirmed: undefined },
    { ...payload, turnstileToken: "" },
    { ...payload, username: "a".repeat(31) },
  ])(
    "rejects invalid registration data before creating a user",
    async (body) => {
      expect((await POST(request(body))).status).toBe(400);
      expect(prisma.user.create).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["invalid", 400],
    ["unavailable", 503],
  ] as const)(
    "fails closed when the challenge is %s",
    async (result, status) => {
      vi.mocked(verifySignupChallenge).mockResolvedValue(result);
      expect((await POST(request())).status).toBe(status);
      expect(prisma.user.create).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "creates an account without a birthday and reports email acceptance: %s",
    async (emailSent) => {
      vi.mocked(sendVerificationEmail).mockResolvedValue(emailSent);
      const response = await POST(request());
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        verificationEmailSent: emailSent,
        requiresVerification: true,
      });
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: "example@example.com",
            username: "example",
          }),
        }),
      );
      const call = vi.mocked(prisma.user.create).mock.calls[0][0];
      expect(call.data).not.toHaveProperty("dateOfBirth");
    },
  );

  it("accepts a 30-character username and preserves the iOS email handoff", async () => {
    const body = { ...payload, username: "a".repeat(30) };
    const iosRequest = new NextRequest(
      "https://example.com/api/auth/register",
      {
        method: "POST",
        headers: { "user-agent": "iPhone" },
        body: JSON.stringify(body),
      },
    );
    expect((await POST(iosRequest)).status).toBe(201);
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "example@example.com",
      "verification-token",
      "a".repeat(30),
      "ios",
    );
  });

  it("keeps the account and reports failure if sending the email throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sendVerificationEmail).mockRejectedValue(new Error("offline"));
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      verificationEmailSent: false,
    });
    vi.restoreAllMocks();
  });
});
