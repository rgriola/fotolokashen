import { NextRequest } from "next/server";
import {
  apiError,
  apiResponse,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import {
  followApprovalEnabled,
  lockFollowPair,
  measureFollowRequest,
} from "@/lib/follow-requests";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ username: string }> },
) {
  try {
    return await measureFollowRequest("remove", async () => {
      if (!followApprovalEnabled()) {
        return apiError("Follow requests are unavailable", 404, "NOT_FOUND");
      }
      const auth = await requireAuth(request);
      if (!auth.authorized || !auth.user) return authErrorResponse(auth);
      const recipientId = auth.user.id;
      const limited = await enforceRateLimit(request, {
        ...RateLimitPresets.SOCIAL,
        identity: `user:${recipientId}`,
        keyPrefix: "follow-request-remove",
      });
      if (limited) return limited;
      const username = (await params).username.toLowerCase().trim();
      const follower = await prisma.user.findFirst({
        where: { username: { equals: username, mode: "insensitive" } },
        select: { id: true },
      });
      if (!follower) return apiError("Follower not found", 404, "NOT_FOUND");
      const removed = await prisma.$transaction(async (tx) => {
        await lockFollowPair(tx, follower.id, recipientId);
        const deleted = await tx.userFollow.deleteMany({
          where: { followerId: follower.id, followingId: recipientId },
        });
        return deleted.count > 0;
      });
      if (!removed) return apiError("Follower not found", 404, "NOT_FOUND");
      const response = apiResponse({ success: true });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    });
  } catch (error) {
    console.error("Error removing follower:", error);
    return apiError("Failed to remove follower", 500);
  }
}
