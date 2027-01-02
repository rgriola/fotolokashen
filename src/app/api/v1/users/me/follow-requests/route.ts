import { NextRequest } from "next/server";
import {
  apiError,
  apiResponse,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import {
  followApprovalEnabled,
  measureFollowRequest,
} from "@/lib/follow-requests";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  try {
    return await measureFollowRequest("list", async () => {
      if (!followApprovalEnabled()) {
        return apiError("Follow requests are unavailable", 404, "NOT_FOUND");
      }
      const auth = await requireAuth(request);
      if (!auth.authorized || !auth.user) return authErrorResponse(auth);
      const recipientId = auth.user.id;
      const limited = await enforceRateLimit(request, {
        ...RateLimitPresets.SOCIAL,
        identity: `user:${auth.user.id}`,
        keyPrefix: "follow-request-list",
      });
      if (limited) return limited;

      const cursorValue = request.nextUrl.searchParams.get("cursor");
      const cursor = cursorValue === null ? null : Number(cursorValue);
      if (
        cursor !== null &&
        (!cursorValue ||
          !/^[1-9]\d*$/.test(cursorValue) ||
          !Number.isSafeInteger(cursor) ||
          cursor > 2147483647)
      ) {
        return apiError("Invalid cursor", 400, "INVALID_CURSOR");
      }
      const [requests, totalCount] = await prisma.$transaction(
        async (tx) =>
          Promise.all([
            tx.followRequest.findMany({
              where: {
                recipientId,
                ...(cursor !== null && { id: { lt: cursor } }),
              },
              orderBy: { id: "desc" },
              take: 51,
              select: {
                id: true,
                createdAt: true,
                requester: {
                  select: {
                    username: true,
                    firstName: true,
                    lastName: true,
                    avatar: true,
                  },
                },
              },
            }),
            tx.followRequest.count({ where: { recipientId } }),
          ]),
        { isolationLevel: "RepeatableRead" },
      );
      const page = requests.slice(0, 50);
      const response = apiResponse({
        requests: page,
        totalCount,
        nextCursor: requests.length > 50 ? page[page.length - 1].id : null,
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    });
  } catch (error) {
    console.error("Error listing follow requests:", error);
    return apiError("Failed to load follow requests", 500);
  }
}
