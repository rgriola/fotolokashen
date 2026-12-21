import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { followFindMany, requestFindMany } = vi.hoisted(() => ({
  followFindMany: vi.fn(),
  requestFindMany: vi.fn(),
}));

vi.mock("../prisma", () => ({
  default: {
    userFollow: { findMany: followFindMany },
    followRequest: { findMany: requestFindMany },
  },
}));

import prisma from "../prisma";
import { getFollowStatuses } from "../follow-status";

describe("getFollowStatuses", () => {
  beforeEach(() => {
    vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
    followFindMany.mockResolvedValue([{ followingId: 2 }]);
    requestFindMany.mockResolvedValue([{ recipientId: 3 }]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("returns status for a batch of targets with a single query per relation", async () => {
    const statuses = await getFollowStatuses(1, [2, 3, 4], "followers");

    expect(statuses).toEqual(
      new Map([
        [2, { isFollowing: true, requestPending: false }],
        [3, { isFollowing: false, requestPending: true }],
        [4, { isFollowing: false, requestPending: false }],
      ]),
    );
    expect(prisma.userFollow.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.followRequest.findMany).toHaveBeenCalledTimes(1);
  });

  it("does not query pending requests when follow approval is disabled", async () => {
    vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");

    const statuses = await getFollowStatuses(1, [2], "followers");

    expect(statuses.get(2)).toEqual({
      isFollowing: true,
      requestPending: false,
    });
    expect(prisma.followRequest.findMany).not.toHaveBeenCalled();
  });

  it("does not query the database for an empty batch", async () => {
    const statuses = await getFollowStatuses(1, [], "followers");

    expect(statuses.size).toBe(0);
    expect(prisma.userFollow.findMany).not.toHaveBeenCalled();
    expect(prisma.followRequest.findMany).not.toHaveBeenCalled();
  });
});
