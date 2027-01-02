import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { PrismaClient, type User } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from "@/lib/legal";

const databaseUrl = process.env.FOLLOW_REQUEST_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("follow requests (isolated PostgreSQL)", () => {
  const secret = "isolated-follow-request-test-secret";
  const users: number[] = [];
  let db: PrismaClient;
  let requester: User;
  let recipient: User;
  let requesterToken: string;
  let recipientToken: string;
  let otherToken: string;
  let follow: typeof import("@/app/api/v1/users/[username]/follow/route").POST;
  let unfollow: typeof import("@/app/api/v1/users/[username]/unfollow/route").POST;
  let status: typeof import("@/app/api/v1/users/me/follow-status/[username]/route").GET;
  let list: typeof import("@/app/api/v1/users/me/follow-requests/route").GET;
  let resolve: typeof import("@/app/api/v1/users/me/follow-requests/[id]/route").PATCH;
  let removeFollower: typeof import("@/app/api/v1/users/me/followers/[username]/route").DELETE;

  const request = (
    path: string,
    token?: string,
    method = "GET",
    body?: unknown,
    headers?: Record<string, string>,
  ) =>
    new NextRequest(`http://localhost${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });

  async function createUser() {
    const username = randomUUID().slice(0, 20);
    const user = await db.user.create({
      data: {
        username,
        email: `${username}@example.test`,
        passwordHash: "test",
        termsAcceptedAt: new Date(),
        termsVersion: CURRENT_TERMS_VERSION,
        privacyAcceptedAt: new Date(),
        privacyVersion: CURRENT_PRIVACY_VERSION,
      },
    });
    users.push(user.id);
    const token = jwt.sign({ userId: user.id }, secret, {
      expiresIn: "1h",
      jwtid: randomUUID(),
    });
    await db.session.create({
      data: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    return { user, token };
  }

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (
      url.hostname !== "127.0.0.1" ||
      url.pathname !== "/fotolokashen_follow_request_test"
    ) {
      throw new Error(
        "Follow request tests require the disposable loopback test database",
      );
    }
    vi.stubEnv("JWT_SECRET", secret);
    vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
    db = new PrismaClient({ datasourceUrl: databaseUrl });
    vi.doMock("@/lib/prisma", () => ({ default: db }));
    vi.doMock("@/lib/follow-request-email", () => ({
      notifyFollowEvent: vi.fn(),
    }));
    vi.doMock("@/lib/rate-limit", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
      enforceRateLimit: async () => null,
    }));
    ({ POST: follow } =
      await import("@/app/api/v1/users/[username]/follow/route"));
    ({ POST: unfollow } =
      await import("@/app/api/v1/users/[username]/unfollow/route"));
    ({ GET: status } =
      await import("@/app/api/v1/users/me/follow-status/[username]/route"));
    ({ GET: list } =
      await import("@/app/api/v1/users/me/follow-requests/route"));
    ({ PATCH: resolve } =
      await import("@/app/api/v1/users/me/follow-requests/[id]/route"));
    ({ DELETE: removeFollower } =
      await import("@/app/api/v1/users/me/followers/[username]/route"));
    const fixtures = await Promise.all([
      createUser(),
      createUser(),
      createUser(),
    ]);
    [requester, recipient] = fixtures.map((item) => item.user);
    [requesterToken, recipientToken, otherToken] = fixtures.map(
      (item) => item.token,
    );
  });

  afterAll(async () => {
    try {
      await db?.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await db?.$disconnect();
      vi.doUnmock("@/lib/prisma");
      vi.doUnmock("@/lib/follow-request-email");
      vi.doUnmock("@/lib/rate-limit");
      vi.unstubAllEnvs();
    }
  });

  const target = () => ({
    params: Promise.resolve({ username: recipient.username }),
  });
  const send = () =>
    follow(
      request("/follow", requesterToken, "POST", undefined, {
        "X-Follow-Approval": "pending-v1",
      }),
      target(),
    );
  const cancel = () =>
    unfollow(request("/unfollow", requesterToken, "POST"), target());
  const decide = (id: number, token: string, action: string) =>
    resolve(request(`/requests/${id}`, token, "PATCH", { action }), {
      params: Promise.resolve({ id: String(id) }),
    });

  it("blocks unsupported clients without creating or changing requests", async () => {
    for (const version of [undefined, "unknown"]) {
      const response = await follow(
        request(
          "/follow",
          requesterToken,
          "POST",
          undefined,
          version ? { "X-Follow-Approval": version } : undefined,
        ),
        target(),
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "FOLLOW_APPROVAL_CLIENT_UPDATE_REQUIRED",
      });
    }
    expect(await db.followRequest.count()).toBe(0);
    expect(await db.userFollow.count()).toBe(0);

    expect((await send()).status).toBe(201);
    const response = await follow(
      request("/follow", requesterToken, "POST"),
      target(),
    );
    expect(response.status).toBe(409);
    expect(await db.followRequest.count()).toBe(1);
    expect(await db.userFollow.count()).toBe(0);
    expect((await cancel()).status).toBe(200);
  });

  it("keeps requests pending until the recipient approves them", async () => {
    expect(
      (await follow(request("/follow", undefined, "POST"), target())).status,
    ).toBe(401);
    const sent = await Promise.all([send(), send()]);
    expect(sent.map((response) => response.status).sort()).toEqual([200, 201]);
    for (const response of sent) {
      expect(await response.json()).toEqual({
        success: true,
        status: "pending",
      });
    }
    expect(
      await db.userFollow.count({
        where: { followerId: requester.id, followingId: recipient.id },
      }),
    ).toBe(0);
    const pending = await db.followRequest.findUniqueOrThrow({
      where: {
        requesterId_recipientId: {
          requesterId: requester.id,
          recipientId: recipient.id,
        },
      },
    });
    const statusResponse = await status(
      request("/status", requesterToken),
      target(),
    );
    expect(await statusResponse.json()).toMatchObject({
      isFollowing: false,
      requestPending: true,
    });
    expect((await list(request("/requests"))).status).toBe(401);
    const ownerList = await list(request("/requests", recipientToken));
    expect(ownerList.headers.get("cache-control")).toBe("private, no-store");
    expect((await ownerList.json()).requests).toHaveLength(1);
    expect(
      (await (await list(request("/requests", otherToken))).json()).requests,
    ).toHaveLength(0);
    expect((await decide(pending.id, otherToken, "approve")).status).toBe(404);
    expect((await decide(pending.id, recipientToken, "invalid")).status).toBe(
      400,
    );
    expect((await decide(pending.id, recipientToken, "approve")).status).toBe(
      200,
    );
    expect(await db.followRequest.count()).toBe(0);
    expect(
      await db.userFollow.count({
        where: { followerId: requester.id, followingId: recipient.id },
      }),
    ).toBe(1);
    expect(
      await (await status(request("/status", requesterToken), target())).json(),
    ).toMatchObject({ isFollowing: true, requestPending: false });
    expect((await send()).status).toBe(400);
    expect((await cancel()).status).toBe(200);
  });

  it("supports rejection, cancellation, and racing cancellation with approval", async () => {
    expect((await send()).status).toBe(201);
    let pending = await db.followRequest.findFirstOrThrow({
      where: { requesterId: requester.id },
    });
    expect((await decide(pending.id, recipientToken, "reject")).status).toBe(
      200,
    );
    expect(await db.userFollow.count()).toBe(0);
    expect((await send()).status).toBe(201);
    expect((await cancel()).status).toBe(200);
    expect(await db.followRequest.count()).toBe(0);
    expect((await send()).status).toBe(201);
    pending = await db.followRequest.findFirstOrThrow({
      where: { requesterId: requester.id },
    });
    const results = await Promise.all([
      decide(pending.id, recipientToken, "approve"),
      cancel(),
    ]);
    expect(results[1].status).toBe(200);
    expect([200, 404]).toContain(results[0].status);
    expect(await db.followRequest.count()).toBe(0);
    expect(await db.userFollow.count()).toBe(0);
  });

  it("allows only the recipient to remove an approved follower", async () => {
    await db.userFollow.create({
      data: { followerId: requester.id, followingId: recipient.id },
    });
    const followerParams = {
      params: Promise.resolve({ username: requester.username }),
    };
    expect(
      (
        await removeFollower(
          request("/follower", undefined, "DELETE"),
          followerParams,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await removeFollower(
          request("/follower", otherToken, "DELETE"),
          followerParams,
        )
      ).status,
    ).toBe(404);
    expect(
      await db.userFollow.count({
        where: { followerId: requester.id, followingId: recipient.id },
      }),
    ).toBe(1);
    expect(
      (
        await removeFollower(
          request("/follower", recipientToken, "DELETE"),
          followerParams,
        )
      ).status,
    ).toBe(200);
    expect(
      await db.userFollow.count({
        where: { followerId: requester.id, followingId: recipient.id },
      }),
    ).toBe(0);
    expect((await send()).status).toBe(201);
    expect((await cancel()).status).toBe(200);
  });

  it("rejects self-follows, disabled requests, and malformed cursors", async () => {
    expect(
      (await follow(request("/follow", recipientToken, "POST"), target()))
        .status,
    ).toBe(400);
    await db.user.update({
      where: { id: recipient.id },
      data: { allowFollowRequests: false },
    });
    try {
      expect((await send()).status).toBe(403);
      expect(await db.followRequest.count()).toBe(0);
    } finally {
      await db.user.update({
        where: { id: recipient.id },
        data: { allowFollowRequests: true },
      });
    }
    for (const cursor of ["0", "1e2", "2147483648"]) {
      expect(
        (await list(request(`/requests?cursor=${cursor}`, recipientToken)))
          .status,
      ).toBe(400);
    }
  });

  it("preserves immediate follows when the approval flag is disabled", async () => {
    vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
    try {
      expect((await list(request("/requests", recipientToken))).status).toBe(
        404,
      );
      expect(
        (await follow(request("/follow", requesterToken, "POST"), target()))
          .status,
      ).toBe(200);
      expect(
        await db.userFollow.count({
          where: { followerId: requester.id, followingId: recipient.id },
        }),
      ).toBe(1);
      expect(
        await (
          await status(request("/status", requesterToken), target())
        ).json(),
      ).not.toHaveProperty("requestPending");
      expect((await cancel()).status).toBe(200);
    } finally {
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
    }
  });
});
