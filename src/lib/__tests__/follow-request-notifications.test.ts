import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  target: vi.fn(),
  existing: vi.fn(),
  pending: vi.fn(),
  create: vi.fn(),
  find: vi.fn(),
  list: vi.fn(),
  count: vi.fn(),
  remove: vi.fn(),
  upsert: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: mocks.auth,
  authErrorResponse: () =>
    Response.json({ error: "Unauthorized" }, { status: 401 }),
  apiError: (error: string, status = 500) =>
    Response.json({ error }, { status }),
  apiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: async () => null,
  RateLimitPresets: { SOCIAL: {} },
}));
vi.mock("@/lib/follow-requests", () => ({
  followApprovalEnabled: () => true,
  lockFollowPair: async () => {},
  measureFollowRequest: async (_: string, run: () => Promise<Response>) =>
    run(),
}));
vi.mock("@/lib/follow-request-email", () => ({
  notifyFollowEvent: mocks.notify,
}));
vi.mock("@/lib/prisma", () => {
  const tx = {
    user: { findFirst: mocks.target },
    userFollow: { findUnique: mocks.existing, upsert: mocks.upsert },
    followRequest: {
      findUnique: mocks.pending,
      create: mocks.create,
      findFirst: mocks.find,
      findMany: mocks.list,
      count: mocks.count,
      deleteMany: mocks.remove,
    },
  };
  return {
    default: {
      ...tx,
      $transaction: async (run: (client: typeof tx) => Promise<unknown>) =>
        run(tx),
    },
  };
});

import { POST } from "@/app/api/v1/users/[username]/follow/route";
import { GET } from "@/app/api/v1/users/me/follow-requests/route";
import { PATCH } from "@/app/api/v1/users/me/follow-requests/[id]/route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({
    authorized: true,
    user: { id: 1, username: "requester" },
  });
  mocks.target.mockResolvedValue({
    id: 2,
    username: "recipient",
    allowFollowRequests: true,
  });
  mocks.pending.mockResolvedValue(null);
  mocks.existing.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: 10 });
  mocks.find.mockResolvedValue({ requesterId: 2 });
  mocks.remove.mockResolvedValue({ count: 1 });
  mocks.list.mockResolvedValue([{ id: 90 }]);
  mocks.count.mockResolvedValue(120);
});

const follow = () =>
  POST(
    new NextRequest("https://example.test/follow", {
      method: "POST",
      headers: { "X-Follow-Approval": "pending-v1" },
    }),
    { params: Promise.resolve({ username: "recipient" }) },
  );
const resolve = (action: string) =>
  PATCH(
    new NextRequest("https://example.test/requests/10", {
      method: "PATCH",
      body: JSON.stringify({ action }),
    }),
    { params: Promise.resolve({ id: "10" }) },
  );

describe("follow notification triggers and badge count", () => {
  it("emails only newly created requests, not repeated submissions", async () => {
    expect((await follow()).status).toBe(201);
    expect(mocks.notify).toHaveBeenCalledWith("request", 10, 1, 2);
    mocks.pending.mockResolvedValue({ id: 10 });
    expect((await follow()).status).toBe(200);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  it("does not email an existing follow or a failed request creation", async () => {
    mocks.existing.mockResolvedValue({ id: 20 });
    expect((await follow()).status).toBe(400);
    mocks.existing.mockResolvedValue(null);
    mocks.create.mockRejectedValue(new Error("database unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await follow()).status).toBe(500);
    expect(mocks.notify).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("emails an approval once and not a missing repeated decision", async () => {
    expect((await resolve("approve")).status).toBe(200);
    expect(mocks.notify).toHaveBeenCalledWith("approved", 10, 2, 1);
    mocks.remove.mockResolvedValue({ count: 0 });
    expect((await resolve("approve")).status).toBe(404);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  it("does not email rejections or invalid decisions", async () => {
    expect((await resolve("reject")).status).toBe(200);
    expect((await resolve("invalid")).status).toBe(400);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("returns the total independent of cursor or page size, scoped to the recipient", async () => {
    const response = await GET(
      new NextRequest("https://example.test/requests?cursor=100"),
    );
    expect(await response.json()).toEqual({
      requests: [{ id: 90 }],
      totalCount: 120,
      nextCursor: null,
    });
    expect(mocks.count).toHaveBeenCalledWith({ where: { recipientId: 1 } });
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ where: { recipientId: 1, id: { lt: 100 } } }),
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not expose a count without authentication or on invalid cursors", async () => {
    expect(
      (
        await GET(
          new NextRequest("https://example.test/requests?cursor=invalid"),
        )
      ).status,
    ).toBe(400);
    mocks.auth.mockResolvedValue({ authorized: false });
    expect(
      (await GET(new NextRequest("https://example.test/requests"))).status,
    ).toBe(401);
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it("keeps 50-item pagination while returning the full badge count", async () => {
    mocks.list.mockResolvedValue(
      Array.from({ length: 51 }, (_, index) => ({ id: 200 - index })),
    );
    const response = await GET(
      new NextRequest("https://example.test/requests"),
    );
    const body = await response.json();
    expect(body.requests).toHaveLength(50);
    expect(body.nextCursor).toBe(151);
    expect(body.totalCount).toBe(120);
  });
});
