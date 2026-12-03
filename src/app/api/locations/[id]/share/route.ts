import { NextRequest } from "next/server";
import {
  apiResponse,
  apiError,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import {
  createShareToken,
  hashShareToken,
  SHARE_LINK_TTL_MS,
} from "@/lib/share-links";
import { addRateLimitHeaders, rateLimit } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ id: string }> };

function parseLocationId(value: string): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function shareBaseUrl(): string {
  return new URL(
    `/s/`,
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ).origin;
}

/**
 * GET /api/locations/[id]/share
 * List active share links for a location saved by the authenticated owner.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) return authErrorResponse(auth);

    const locationId = parseLocationId((await params).id);
    if (!locationId)
      return apiError("Invalid location ID", 400, "VALIDATION_ERROR");

    const save = await prisma.userSave.findFirst({
      where: { userId: auth.user.id, locationId },
      select: { id: true },
    });
    if (!save) return apiError("Location not found", 404, "NOT_FOUND");

    const shares = await prisma.shareLink.findMany({
      where: {
        userSaveId: save.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
    });

    const response = apiResponse({
      shares: shares.map((share) => ({
        shareId: share.id,
        createdAt: share.createdAt.toISOString(),
        expiresAt: share.expiresAt.toISOString(),
      })),
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    console.error("Error listing share links:", error);
    return apiError("Failed to load share links", 500, "SHARE_ERROR");
  }
}

/**
 * POST /api/locations/[id]/share
 * Create a seven-day bearer capability for the authenticated owner's save.
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const limit = await rateLimit(request, {
      limit: 20,
      windowMs: 60 * 60 * 1000,
      keyPrefix: "share-link-create",
    });
    if (!limit.allowed) {
      const response = apiError(
        "Too many share links created. Try again later.",
        429,
        "RATE_LIMIT_EXCEEDED",
      );
      addRateLimitHeaders(response.headers, limit);
      return response;
    }

    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) return authErrorResponse(auth);

    const locationId = parseLocationId((await params).id);
    if (!locationId)
      return apiError("Invalid location ID", 400, "VALIDATION_ERROR");

    const save = await prisma.userSave.findFirst({
      where: { userId: auth.user.id, locationId },
      select: { id: true },
    });
    if (!save) return apiError("Location not found", 404, "NOT_FOUND");

    const shareOrigin = shareBaseUrl();
    const token = createShareToken();
    const expiresAt = new Date(Date.now() + SHARE_LINK_TTL_MS);
    const share = await prisma.shareLink.create({
      data: {
        userSaveId: save.id,
        createdById: auth.user.id,
        tokenHash: hashShareToken(token),
        expiresAt,
      },
      select: { id: true, expiresAt: true },
    });

    const response = apiResponse(
      {
        shareId: share.id,
        shareUrl: `${shareOrigin}/s/${token}`,
        expiresAt: share.expiresAt.toISOString(),
      },
      201,
    );
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    console.error("Error creating share link:", error);
    return apiError("Failed to create share link", 500, "SHARE_ERROR");
  }
}
