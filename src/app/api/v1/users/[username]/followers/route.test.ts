import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  findTargetUser: vi.fn(),
  findFollowers: vi.fn(),
  countFollowers: vi.fn(),
  requireAuth: vi.fn(),
  getFollowStatuses: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findFirst: mocks.findTargetUser },
    userFollow: {
      findMany: mocks.findFollowers,
      count: mocks.countFollowers,
    },
  },
}));
vi.mock("@/lib/api-middleware", () => ({
  apiError: (message: string, status = 500, code?: string) =>
    Response.json({ error: message, code }, { status }),
  apiResponse: (data: unknown, status = 200) =>
    Response.json(data, { status }),
  authErrorResponse: (result: { status?: number; error?: string }) =>
    Response.json(
      { error: result.error },
      { status: result.status ?? 401 },
    ),
  requireAuth: mocks.requireAuth,
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { SEARCH: {} },
}));
vi.mock("@/lib/follow-status", () => ({
  getFollowStatuses: mocks.getFollowStatuses,
}));

import { GET } from "./route";

const follower = {
  follower: {
    id: 2,
    username: "follower",
    firstName: "Film",
    lastName: "Maker",
    avatar: null,
    bio: null,
  },
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

function request(username: string, authenticated = true) {
  return new NextRequest(
    `https://example.test/api/v1/users/${username}/followers`,
    authenticated ? { headers: { cookie: "auth_token=valid" } } : undefined,
  );
}

describe("GET /api/v1/users/[username]/followers follow status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findTargetUser.mockResolvedValue({ id: 1, username: "owner" });
    mocks.findFollowers.mockResolvedValue([follower]);
    mocks.countFollowers.mockResolvedValue(1);
    mocks.getFollowStatuses.mockResolvedValue(
      new Map([[2, { isFollowing: true, requestPending: false }]]),
    );
    mocks.requireAuth.mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    });
  });

  it("includes private follow status only for the authenticated profile owner", async () => {
    const response = await GET(request("owner"), {
      params: Promise.resolve({ username: "owner" }),
    });

    expect(await response.json()).toMatchObject({
      followers: [
        {
          id: 2,
          isFollowing: true,
          requestPending: false,
        },
      ],
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getFollowStatuses).toHaveBeenCalledWith(
      1,
      [2],
      "followers",
    );
  });

  it("does not expose personalized status to other viewers", async () => {
    mocks.requireAuth.mockResolvedValue({
      authorized: true,
      user: { id: 3 },
    });

    const response = await GET(request("owner"), {
      params: Promise.resolve({ username: "owner" }),
    });
    const data = await response.json();

    expect(data.followers[0]).not.toHaveProperty("isFollowing");
    expect(data.followers[0]).not.toHaveProperty("requestPending");
    expect(response.headers.get("cache-control")).toBeNull();
    expect(mocks.getFollowStatuses).not.toHaveBeenCalled();
  });
});
