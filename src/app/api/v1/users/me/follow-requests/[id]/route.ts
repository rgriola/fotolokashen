import { NextRequest } from "next/server";
import { z } from "zod";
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
import { notifyFollowEvent } from "@/lib/follow-request-email";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

const requestSchema = z
  .object({ action: z.enum(["approve", "reject"]) })
  .strict();

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    return await measureFollowRequest("resolve", async () => {
      if (!followApprovalEnabled()) {
        return apiError("Follow requests are unavailable", 404, "NOT_FOUND");
      }
      const auth = await requireAuth(request);
      if (!auth.authorized || !auth.user) return authErrorResponse(auth);
      const recipientId = auth.user.id;
      const limited = await enforceRateLimit(request, {
        ...RateLimitPresets.SOCIAL,
        identity: `user:${recipientId}`,
        keyPrefix: "follow-request-resolve",
      });
      if (limited) return limited;
      const idText = (await params).id;
      const id = Number(idText);
      if (
        !/^[1-9]\d*$/.test(idText) ||
        !Number.isSafeInteger(id) ||
        id > 2147483647
      ) {
        return apiError("Invalid request ID", 400, "INVALID_REQUEST_ID");
      }
      let body: unknown;
      try {
        body = await request.json();
      } catch (error) {
        if (error instanceof SyntaxError) {
          return apiError("Invalid JSON", 400, "INVALID_JSON");
        }
        throw error;
      }
      const parsed = requestSchema.safeParse(body);
      if (!parsed.success) {
        return apiError("Invalid request action", 400, "INVALID_ACTION");
      }
      const pending = await prisma.followRequest.findFirst({
        where: { id, recipientId },
        select: { requesterId: true },
      });
      if (!pending)
        return apiError("Follow request not found", 404, "NOT_FOUND");

      const resolved = await prisma.$transaction(async (tx) => {
        await lockFollowPair(tx, pending.requesterId, recipientId);
        const deleted = await tx.followRequest.deleteMany({
          where: { id, recipientId, requesterId: pending.requesterId },
        });
        if (deleted.count === 0) return false;
        if (parsed.data.action === "approve") {
          await tx.userFollow.upsert({
            where: {
              followerId_followingId: {
                followerId: pending.requesterId,
                followingId: recipientId,
              },
            },
            create: {
              followerId: pending.requesterId,
              followingId: recipientId,
            },
            update: {},
          });
        }
        return true;
      });
      if (!resolved)
        return apiError("Follow request not found", 404, "NOT_FOUND");
      if (parsed.data.action === "approve") {
        await notifyFollowEvent(
          "approved",
          id,
          pending.requesterId,
          recipientId,
        );
      }
      const response = apiResponse({
        success: true,
        action: parsed.data.action,
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    });
  } catch (error) {
    console.error("Error resolving follow request:", error);
    return apiError("Failed to resolve follow request", 500);
  }
}
