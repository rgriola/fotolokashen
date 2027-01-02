import { NextRequest } from "next/server";
import {
  requireAuth,
  apiError,
  apiResponse,
  authErrorResponse,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { notifyFollowEvent } from "@/lib/follow-request-email";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  followApprovalEnabled,
  lockFollowPair,
  measureFollowRequest,
} from "@/lib/follow-requests";
import {
  FOLLOW_APPROVAL_HEADER,
  FOLLOW_APPROVAL_VERSION,
} from "@/lib/follow-approval-contract";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ username: string }> },
) {
  try {
    return await measureFollowRequest("request", async () => {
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
        select: { id: true, username: true, allowFollowRequests: true },
      });

      if (!targetUser) {
        return apiError("User not found", 404, "USER_NOT_FOUND");
      }

      // Validate: can't follow yourself
      if (currentUser.id === targetUser.id) {
        return apiError("You cannot follow yourself", 400, "INVALID_OPERATION");
      }

      if (followApprovalEnabled()) {
        if (
          request.headers.get(FOLLOW_APPROVAL_HEADER) !==
          FOLLOW_APPROVAL_VERSION
        ) {
          return apiError(
            "Update your app to send follow requests",
            409,
            "FOLLOW_APPROVAL_CLIENT_UPDATE_REQUIRED",
          );
        }
        if (!targetUser.allowFollowRequests) {
          return apiError(
            "This user is not accepting follow requests",
            403,
            "FOLLOW_REQUESTS_DISABLED",
          );
        }
        const result = await prisma.$transaction(async (tx) => {
          await lockFollowPair(tx, currentUser.id, targetUser.id);
          const existing = await tx.userFollow.findUnique({
            where: {
              followerId_followingId: {
                followerId: currentUser.id,
                followingId: targetUser.id,
              },
            },
          });
          if (existing) return { status: "following" } as const;
          const pending = await tx.followRequest.findUnique({
            where: {
              requesterId_recipientId: {
                requesterId: currentUser.id,
                recipientId: targetUser.id,
              },
            },
          });
          if (pending) return { status: "pending" } as const;
          const created = await tx.followRequest.create({
            data: { requesterId: currentUser.id, recipientId: targetUser.id },
          });
          return { status: "created", id: created.id } as const;
        });
        if (result.status === "following") {
          return apiError(
            "You are already following this user",
            400,
            "ALREADY_FOLLOWING",
          );
        }
        if (result.status === "created") {
          await notifyFollowEvent(
            "request",
            result.id,
            currentUser.id,
            targetUser.id,
          );
        }
        return apiResponse(
          { success: true, status: "pending" },
          result.status === "created" ? 201 : 200,
        );
      }

      // Check if already following
      const existingFollow = await prisma.userFollow.findUnique({
        where: {
          followerId_followingId: {
            followerId: currentUser.id,
            followingId: targetUser.id,
          },
        },
      });

      if (existingFollow) {
        return apiError(
          "You are already following this user",
          400,
          "ALREADY_FOLLOWING",
        );
      }

      // Create follow relationship
      const follow = await prisma.userFollow.create({
        data: {
          followerId: currentUser.id,
          followingId: targetUser.id,
        },
      });

      return apiResponse({
        success: true,
        follower: {
          id: currentUser.id,
          username: currentUser.username,
        },
        following: {
          id: targetUser.id,
          username: targetUser.username,
        },
        followedAt: follow.createdAt.toISOString(),
      });
    });
  } catch (error) {
    console.error("Error creating follow relationship:", error);
    return apiError("Failed to follow user", 500);
  }
}
