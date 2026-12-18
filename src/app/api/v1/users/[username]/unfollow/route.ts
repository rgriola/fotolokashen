import { NextRequest } from "next/server";
import {
  requireAuth,
  apiError,
  apiResponse,
  authErrorResponse,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  followApprovalEnabled,
  lockFollowPair,
  measureFollowRequest,
} from "@/lib/follow-requests";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ username: string }> },
) {
  try {
    return await measureFollowRequest("cancel", async () => {
      // Authenticate user
      const authResult = await requireAuth(request);

      if (!authResult.authorized || !authResult.user) {
        return authErrorResponse(authResult);
      }

      const currentUser = authResult.user;
      const limited = await enforceRateLimit(request, {
        ...RateLimitPresets.SOCIAL,
        identity: `user:${currentUser.id}`,
        keyPrefix: "social-follow",
      });
      if (limited) return limited;

      // Await params (Next.js 15+)
      const { username } = await params;

      // Get target user (case-insensitive)
      const normalizedUsername = username.toLowerCase().trim();
      const targetUser = await prisma.user.findFirst({
        where: {
          username: {
            equals: normalizedUsername,
            mode: "insensitive",
          },
        },
        select: { id: true, username: true },
      });

      if (!targetUser) {
        return apiError("User not found", 404, "USER_NOT_FOUND");
      }

      // Find and delete the follow relationship
      const deleted = followApprovalEnabled()
        ? await prisma.$transaction(async (tx) => {
            await lockFollowPair(tx, currentUser.id, targetUser.id);
            const [follow, pending] = await Promise.all([
              tx.userFollow.deleteMany({
                where: {
                  followerId: currentUser.id,
                  followingId: targetUser.id,
                },
              }),
              tx.followRequest.deleteMany({
                where: {
                  requesterId: currentUser.id,
                  recipientId: targetUser.id,
                },
              }),
            ]);
            return { count: follow.count + pending.count };
          })
        : await prisma.userFollow.deleteMany({
            where: { followerId: currentUser.id, followingId: targetUser.id },
          });

      if (deleted.count === 0) {
        return apiError(
          "You are not following this user",
          400,
          "NOT_FOLLOWING",
        );
      }

      return apiResponse({
        success: true,
        message: `Unfollowed @${targetUser.username}`,
      });
    });
  } catch (error) {
    console.error("Error deleting follow relationship:", error);
    return apiError("Failed to unfollow user", 500);
  }
}
