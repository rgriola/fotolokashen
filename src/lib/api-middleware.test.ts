import { beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { POST as acceptTerms } from "@/app/api/onboarding/accept-terms/route";
import {
  USER_PUBLIC_SELECT,
  authErrorResponse,
  requireAuth,
  withAuth,
  withAdmin,
  withOptionalAuth,
} from "./api-middleware";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  user: vi.fn(),
  verifyToken: vi.fn(),
  update: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    session: { findFirst: mocks.session },
    user: { findUnique: mocks.user, update: mocks.update },
    securityLog: { create: mocks.audit },
  },
}));
vi.mock("@/lib/auth", () => ({ verifyToken: mocks.verifyToken }));

const legalState = {
  termsAcceptedAt: new Date("2026-12-12T15:00:00Z"),
  privacyAcceptedAt: new Date("2026-12-12T15:00:00Z"),
  termsVersion: "1.0",
  privacyVersion: "1.0",
};
const user = {
  ...Object.fromEntries(Object.keys(USER_PUBLIC_SELECT).map((key) => [key, null])),
  ...legalState,
  id: 42,
  email: "member@example.com",
  username: "member",
  createdAt: new Date("2026-12-12T15:00:00Z"),
  deletedAt: null,
  isActive: true,
};

function request(path: string, method = "GET") {
  return new NextRequest(`https://example.com${path}`, {
    method,
    headers: { authorization: "Bearer test-token" },
  });
}

describe("API legal acceptance enforcement", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verifyToken.mockReturnValue({ userId: 42 });
    mocks.session.mockResolvedValue({
      userId: 42,
      isActive: true,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mocks.user.mockResolvedValue(user);
  });

  it.each([
    { termsAcceptedAt: null },
    { privacyAcceptedAt: null },
    { termsVersion: "0.9" },
    { privacyVersion: "0.9" },
  ])("blocks missing or stale acceptance: %j", async (change) => {
    mocks.user.mockResolvedValue({ ...user, ...change });
    const result = await requireAuth(request("/api/locations"));
    const response = authErrorResponse(result);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "TERMS_ACCEPTANCE_REQUIRED",
    });
    expect(result.user).toBeUndefined();
  });

  it.each([
    ["/api/auth/me", "GET"],
    ["/api/v1/users/me", "GET"],
    ["/api/onboarding/accept-terms", "POST"],
    ["/api/auth/delete-account", "DELETE"],
    ["/api/auth/oauth/authorize", "POST"],
  ])("keeps %s %s available before acceptance", async (path, method) => {
    mocks.user.mockResolvedValue({ ...user, termsAcceptedAt: null });
    expect((await requireAuth(request(path, method))).authorized).toBe(true);
  });

  it.each([
    ["/api/v1/users/me", "PATCH"],
    ["/api/auth/profile", "PATCH"],
    ["/api/photos/upload", "POST"],
    ["/api/auth/me/feature", "GET"],
    ["/api/onboarding/complete", "POST"],
  ])("does not exempt feature mutation or similar paths: %s %s", async (path, method) => {
    mocks.user.mockResolvedValue({ ...user, termsAcceptedAt: null });
    expect((await requireAuth(request(path, method))).code).toBe("TERMS_ACCEPTANCE_REQUIRED");
  });

  it("allows accepted users and serializes their legal state", async () => {
    const result = await requireAuth(request("/api/locations"));
    expect(result.authorized).toBe(true);
    expect(result.user).toMatchObject({
      termsAcceptedAt: legalState.termsAcceptedAt.toISOString(),
      privacyAcceptedAt: legalState.privacyAcceptedAt.toISOString(),
      termsVersion: "1.0",
      privacyVersion: "1.0",
    });
  });

  it("rechecks acceptance against the database on the next request", async () => {
    mocks.user.mockResolvedValueOnce({ ...user, termsAcceptedAt: null });
    expect((await requireAuth(request("/api/locations"))).status).toBe(403);
    expect((await requireAuth(request("/api/locations"))).authorized).toBe(true);
  });

  it("lets a pending account record current consent and an audit event", async () => {
    mocks.user.mockResolvedValue({ ...user, termsAcceptedAt: null });
    mocks.update.mockResolvedValue(user);
    const response = await acceptTerms(request("/api/onboarding/accept-terms", "POST"), {
      params: Promise.resolve({}),
    });
    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 42 },
      data: {
        termsAcceptedAt: expect.any(Date),
        privacyAcceptedAt: expect.any(Date),
        termsVersion: "1.0",
        privacyVersion: "1.0",
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 42,
        eventType: "TERMS_ACCEPTED",
        metadata: { version: "1.0", privacyVersion: "1.0" },
      }),
    });
    expect(await response.json()).toMatchObject({ success: true });
  });

  it("does not invoke feature or admin handlers before acceptance", async () => {
    mocks.user.mockResolvedValue({ ...user, isAdmin: true, termsAcceptedAt: null });
    const handler = vi.fn(async () => NextResponse.json({ success: true }));
    for (const wrap of [withAuth, withAdmin]) {
      const response = await wrap(handler)(request("/api/locations"), {
        params: Promise.resolve({}),
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "TERMS_ACCEPTANCE_REQUIRED" });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("preserves unauthorized and unavailable session outcomes", async () => {
    mocks.verifyToken.mockReturnValueOnce(null);
    expect(authErrorResponse(await requireAuth(request("/api/locations"))).status).toBe(401);
    mocks.session.mockRejectedValueOnce(new Error("database unavailable"));
    const response = authErrorResponse(await requireAuth(request("/api/locations")));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("preserves a normal admin forbidden response separately from legal consent", async () => {
    const handler = vi.fn(async () => NextResponse.json({ success: true }));
    const response = await withAdmin(handler)(request("/api/admin/users"));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("API wrapper error logging", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verifyToken.mockReturnValue({ userId: 42 });
    mocks.session.mockResolvedValue({
      userId: 42,
      isActive: true,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mocks.user.mockResolvedValue({ ...user, isAdmin: true });
  });

  it.each([
    ["withAuth", withAuth],
    ["withOptionalAuth", withOptionalAuth],
    ["withAdmin", withAdmin],
  ])("%s logs request paths as data and retains the error", async (_name, wrap) => {
    const error = new Error("handler failed");
    const handler = vi.fn(async () => {
      throw error;
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await wrap(handler)(request("/api/%s/%d"), {
        params: Promise.resolve({}),
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({
        error: "Internal server error",
        code: "ERROR_500",
      });
      expect(log).toHaveBeenCalledOnce();
      const rendered = format(...log.mock.calls[0]);
      expect(rendered).toContain("GET /api/%s/%d:");
      expect(rendered).toContain("handler failed");
    } finally {
      log.mockRestore();
    }
  });
});
