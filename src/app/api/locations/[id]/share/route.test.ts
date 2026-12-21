import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  findSave: vi.fn(),
  findCurrentSave: vi.fn(),
  findCreatorSave: vi.fn(),
  findCreator: vi.fn(),
  findActiveShare: vi.fn(),
  findShares: vi.fn(),
  createShare: vi.fn(),
  lock: vi.fn(),
  readAccess: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const tx = {
    $queryRaw: mocks.lock,
    userSave: { findFirst: mocks.findCurrentSave, findUnique: mocks.findCreatorSave },
    user: { findUnique: mocks.findCreator },
    shareLink: { findFirst: mocks.findActiveShare, create: mocks.createShare },
  };
  return {
    default: {
      userSave: { findFirst: mocks.findSave, findUnique: mocks.findCreatorSave },
      shareLink: { findMany: mocks.findShares },
      $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
    },
  };
});
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: mocks.requireAuth,
  authErrorResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  apiError: (error: string, status = 500, code?: string) =>
    Response.json({ error, code }, { status }),
  apiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { SHARE_MANAGEMENT: {}, PUBLIC_READ: {} },
}));
vi.mock("@/lib/location-read-access", () => ({
  locationReadAccess: mocks.readAccess,
}));
vi.mock("@vercel/functions", () => ({ metric: vi.fn() }));

import { GET, POST } from "./route";

const request = new NextRequest("https://example.test/api/locations/10/share", {
  method: "POST",
});
const context = { params: Promise.resolve({ id: "10" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
  vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
  mocks.requireAuth.mockResolvedValue({ authorized: true, user: { id: 1 } });
  mocks.findSave.mockResolvedValue({
    id: 20,
    visibility: "public",
    user: { profileVisibility: "public" },
    location: {
      id: 10,
      createdBy: 1,
      creator: { profileVisibility: "public" },
    },
  });
  mocks.findCurrentSave.mockResolvedValue({
    visibility: "public",
    user: { profileVisibility: "public" },
  });
  mocks.findCreatorSave.mockResolvedValue({ visibility: "public" });
  mocks.findCreator.mockResolvedValue({ profileVisibility: "public" });
  mocks.findActiveShare.mockResolvedValue(null);
  mocks.findShares.mockResolvedValue([]);
  mocks.readAccess.mockResolvedValue({ assessmentIds: new Set([10]) });
  mocks.createShare.mockResolvedValue({ id: 30, expiresAt: new Date("2027-01-01") });
});
afterEach(() => vi.unstubAllEnvs());

describe("GET location share links", () => {
  const getRequest = new NextRequest("https://example.test/api/locations/10/share");

  it("reports a private location as the blocker", async () => {
    mocks.findSave.mockResolvedValue({
      id: 20,
      visibility: "private",
      user: { profileVisibility: "public" },
      location: { createdBy: 1, creator: { profileVisibility: "public" } },
    });
    const response = await GET(getRequest, context);
    expect(await response.json()).toMatchObject({
      canCreateShare: false,
      shareBlockReason: "private_location",
    });
  });

  it.each(["true", "false"])("blocks private accounts when privacy ceilings are %s", async (flag) => {
    vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", flag);
    mocks.findSave.mockResolvedValue({
      id: 20,
      visibility: "public",
      user: { profileVisibility: "private" },
      location: { createdBy: 1, creator: { profileVisibility: "private" } },
    });
    const response = await GET(getRequest, context);
    expect(await response.json()).toMatchObject({
      canCreateShare: false,
      shareBlockReason: "private_account",
    });
  });

  it("reports when a saved location belongs to another creator", async () => {
    mocks.findSave.mockResolvedValue({
      id: 20,
      visibility: "public",
      user: { profileVisibility: "public" },
      location: { createdBy: 9, creator: { profileVisibility: "public" } },
    });
    const response = await GET(getRequest, context);
    expect(await response.json()).toMatchObject({
      canCreateShare: false,
      shareBlockReason: "not_creator",
    });
  });

  it("does not mistake an unknown visibility for a private location", async () => {
    mocks.findSave.mockResolvedValue({
      id: 20,
      visibility: "unexpected",
      user: { profileVisibility: "public" },
      location: { createdBy: 1, creator: { profileVisibility: "public" } },
    });
    const response = await GET(getRequest, context);
    expect(await response.json()).toMatchObject({
      canCreateShare: false,
      shareBlockReason: "unavailable",
    });
  });
});

describe("POST location share links", () => {
  it("locks the creator before checking for an active link and creating one", async () => {
    const response = await POST(request, context);
    expect(response.status).toBe(201);
    expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.findActiveShare.mock.invocationCallOrder[0],
    );
    expect(mocks.findActiveShare).toHaveBeenCalledWith({
      where: {
        userSave: { locationId: 10 },
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
    expect(mocks.createShare).toHaveBeenCalledOnce();
  });

  it("rejects a second active link without creating another", async () => {
    mocks.findActiveShare.mockResolvedValue({ id: 31 });
    const response = await POST(request, context);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ACTIVE_SHARE_LINK_EXISTS" });
    expect(mocks.createShare).not.toHaveBeenCalled();
  });

  it("rejects private locations even when privacy ceilings are disabled", async () => {
    mocks.findCurrentSave.mockResolvedValue({
      visibility: "private",
      user: { profileVisibility: "public" },
    });
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "PRIVATE_LOCATION" });
    expect(mocks.createShare).not.toHaveBeenCalled();
  });

  it.each(["true", "false"])("rejects private accounts when privacy ceilings are %s", async (flag) => {
    vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", flag);
    mocks.findCurrentSave.mockResolvedValue({
      visibility: "public",
      user: { profileVisibility: "private" },
    });
    mocks.findCreator.mockResolvedValue({ profileVisibility: "private" });
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "PRIVATE_ACCOUNT" });
    expect(mocks.createShare).not.toHaveBeenCalled();
  });

  it("reports unavailable when saved visibility cannot be confirmed", async () => {
    mocks.findCurrentSave.mockResolvedValue(null);
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "SHARING_UNAVAILABLE" });
    expect(mocks.createShare).not.toHaveBeenCalled();
  });

  it("rejects links created by someone other than the location owner", async () => {
    mocks.findSave.mockResolvedValue({ id: 20, location: { id: 10, createdBy: 9 } });
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "NOT_LOCATION_CREATOR" });
    expect(mocks.createShare).not.toHaveBeenCalled();
  });
});
