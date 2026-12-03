import { NextRequest } from "next/server";
import {
  apiResponse,
  apiError,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

type RouteContext = {
  params: Promise<{ id: string; shareId: string }>;
};

function parsePositiveId(value: string): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * DELETE /api/locations/[id]/share/[shareId]
 * Revoke one share link owned by the authenticated user.
 */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) return authErrorResponse(auth);

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.SHARE_MANAGEMENT,
      keyPrefix: "share-link-revoke",
      identity: `user:${auth.user.id}`,
    });
    if (limited) return limited;

    const { id, shareId: shareIdParam } = await params;
    const locationId = parsePositiveId(id);
    const shareId = parsePositiveId(shareIdParam);
    if (!locationId || !shareId) {
      return apiError("Invalid share link", 400, "VALIDATION_ERROR");
    }

    const share = await prisma.shareLink.findFirst({
      where: {
        id: shareId,
        userSave: {
          userId: auth.user.id,
          locationId,
        },
      },
      select: { id: true, revokedAt: true },
    });
    if (!share) return apiError("Share link not found", 404, "NOT_FOUND");

    const revokedAt = share.revokedAt ?? new Date();
    if (!share.revokedAt) {
      await prisma.shareLink.update({
        where: { id: share.id },
        data: { revokedAt },
      });
    }

    const response = apiResponse({
      success: true,
      revokedAt: revokedAt.toISOString(),
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    console.error("Error revoking share link:", error);
    return apiError("Failed to revoke share link", 500, "SHARE_ERROR");
  }
}
