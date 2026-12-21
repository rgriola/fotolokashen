import { NextRequest } from "next/server";
import {
  apiError,
  apiResponse,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { getFollowStatuses } from "@/lib/follow-status";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ username: string }> },
) {
  try {
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.SEARCH,
      keyPrefix: "public-followers",
    });
    if (limited) return limited;

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = Math.min(parseInt(searchParams.get("limit") || "20"), 100);
    const offset = (page - 1) * limit;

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

    const hasCredentials =
      request.cookies.has("auth_token") ||
      request.headers.get("authorization") !== null;
    const authResult = hasCredentials ? await requireAuth(request) : null;
    if (authResult?.status === 503) return authErrorResponse(authResult);
    const isOwnProfileRequest =
      authResult?.authorized && authResult.user?.id === targetUser.id;

    // Get followers with pagination
    const [followers, total] = await Promise.all([
      prisma.userFollow.findMany({
        where: {
          followingId: targetUser.id,
        },
        include: {
          follower: {
            select: {
              id: true,
              username: true,
              firstName: true,
              lastName: true,
              avatar: true,
              bio: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        take: limit,
        skip: offset,
      }),
      prisma.userFollow.count({
        where: {
          followingId: targetUser.id,
        },
      }),
    ]);

    const followStatuses = isOwnProfileRequest
      ? await getFollowStatuses(
          targetUser.id,
          followers.map((follow) => follow.follower.id),
          "followers",
        )
      : null;

    // Format response
    const formattedFollowers = followers.map((follow) => {
      const followStatus = followStatuses?.get(follow.follower.id);
      return {
        id: follow.follower.id,
        username: follow.follower.username,
        displayName:
          follow.follower.firstName && follow.follower.lastName
            ? `${follow.follower.firstName} ${follow.follower.lastName}`
            : follow.follower.username,
        avatar: follow.follower.avatar,
        bio: follow.follower.bio,
        followedAt: follow.createdAt.toISOString(),
        ...(followStatus ?? {}),
      };
    });

    const totalPages = Math.ceil(total / limit);

    const response = apiResponse({
      followers: formattedFollowers,
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
    });
    if (followStatuses) {
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  } catch (error) {
    console.error("Error fetching followers:", error);
    return apiError("Failed to fetch followers", 500);
  }
}
