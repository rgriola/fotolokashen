import { metric } from "@vercel/functions";
import prisma from "./prisma";
import { followApprovalEnabled } from "./follow-requests";

export interface FollowStatus {
  isFollowing: boolean;
  requestPending: boolean;
}

export async function getFollowStatuses(
  viewerId: number,
  targetIds: number[],
  source: "followers",
): Promise<Map<number, FollowStatus>> {
  const uniqueTargetIds = [...new Set(targetIds)];
  const statuses = new Map<number, FollowStatus>();
  for (const targetId of uniqueTargetIds) {
    statuses.set(targetId, { isFollowing: false, requestPending: false });
  }

  if (uniqueTargetIds.length === 0) return statuses;

  const startedAt = performance.now();
  let outcome = "error";

  try {
    const pendingPromise: Promise<{ recipientId: number }[]> =
      followApprovalEnabled()
        ? prisma.followRequest.findMany({
            where: {
              requesterId: viewerId,
              recipientId: { in: uniqueTargetIds },
            },
            select: { recipientId: true },
          })
        : Promise.resolve([]);

    const [follows, pendingRequests] = await Promise.all([
      prisma.userFollow.findMany({
        where: {
          followerId: viewerId,
          followingId: { in: uniqueTargetIds },
        },
        select: { followingId: true },
      }),
      pendingPromise,
    ]);

    for (const follow of follows) {
      const status = statuses.get(follow.followingId);
      if (status) status.isFollowing = true;
    }

    for (const request of pendingRequests) {
      const status = statuses.get(request.recipientId);
      if (status) status.requestPending = true;
    }

    outcome = "success";
    return statuses;
  } finally {
    metric("follow_status.batch_lookups", 1, {
      source,
      outcome,
    });
    metric(
      "follow_status.batch_lookup_duration_ms",
      performance.now() - startedAt,
      { source, outcome },
    );
  }
}
