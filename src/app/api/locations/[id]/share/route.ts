import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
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
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  approvedFollowerLocationAccessEnabled,
  locationPrivacyCeilingsEnabled,
  locationVisibilityPolicy,
} from "@/lib/location-visibility";
import { locationReadAccess } from "@/lib/location-read-access";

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
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) return authErrorResponse(auth);

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      keyPrefix: "share-link-list",
      identity: `user:${auth.user.id}`,
    });
    if (limited) return limited;

    const locationId = parseLocationId((await params).id);
    if (!locationId)
      return apiError("Invalid location ID", 400, "VALIDATION_ERROR");

    const save = await prisma.userSave.findFirst({
      where: { userId: auth.user.id, locationId },
      select: {
        id: true,
        visibility: true,
        user: { select: { profileVisibility: true } },
        location: {
          select: {
            createdBy: true,
            creator: { select: { profileVisibility: true } },
          },
        },
      },
    });
    if (!save) return apiError("Location not found", 404, "NOT_FOUND");

    let canCreateShare: boolean | undefined;
    if (locationPrivacyCeilingsEnabled()) {
      const creatorSave = await prisma.userSave.findUnique({
        where: {
          userId_locationId: { userId: save.location.createdBy, locationId },
        },
        select: { visibility: true },
      });
      canCreateShare =
        save.location.createdBy === auth.user.id &&
        (save.visibility === "public" || save.visibility === "following") &&
        (save.user.profileVisibility === "public" ||
          save.user.profileVisibility === "followers") &&
        creatorSave !== null &&
        (creatorSave.visibility === "public" || creatorSave.visibility === "following") &&
        (save.location.creator.profileVisibility === "public" ||
          save.location.creator.profileVisibility === "followers");
    }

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
      visibilityPolicy: locationVisibilityPolicy(),
      ...(canCreateShare !== undefined && { canCreateShare }),
    });
    response.headers.set("Cache-Control", "private, no-store");
    outcome = "success";
    return response;
  } catch (error) {
    outcome = "error";
    console.error("Error listing share links:", error);
    return apiError("Failed to load share links", 500, "SHARE_ERROR");
  } finally {
    metric("location.share_management_reads", 1, { outcome });
    metric("location.share_management_read_duration_ms", performance.now() - startedAt, { outcome });
  }
}

/**
 * POST /api/locations/[id]/share
 * Create a seven-day bearer capability for the authenticated owner's save.
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const auth = await requireAuth(request);
    if (!auth.authorized || !auth.user) return authErrorResponse(auth);

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.SHARE_MANAGEMENT,
      keyPrefix: "share-link-create",
      identity: `user:${auth.user.id}`,
    });
    if (limited) return limited;

    const locationId = parseLocationId((await params).id);
    if (!locationId)
      return apiError("Invalid location ID", 400, "VALIDATION_ERROR");

    const save = await prisma.userSave.findFirst({
      where: { userId: auth.user.id, locationId },
      select: { id: true, location: { select: { id: true, createdBy: true } } },
    });
    if (!save) return apiError("Location not found", 404, "NOT_FOUND");

    if (locationPrivacyCeilingsEnabled() && save.location.createdBy !== auth.user.id) {
      return apiError("Only the location creator can share it", 403, "NOT_LOCATION_CREATOR");
    }

    if (approvedFollowerLocationAccessEnabled()) {
      const access = await locationReadAccess([save.location], auth.user);
      if (!access.assessmentIds.has(locationId)) {
        return apiError("Location not found", 404, "NOT_FOUND");
      }
    }

    const shareOrigin = shareBaseUrl();
    const token = createShareToken();
    const expiresAt = new Date(Date.now() + SHARE_LINK_TTL_MS);
    const userId = auth.user.id;
    const shareData = {
      userSaveId: save.id,
      createdById: userId,
      tokenHash: hashShareToken(token),
      expiresAt,
    };
    const share = locationPrivacyCeilingsEnabled()
      ? await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
        const [currentSave, creatorSave, creator] = await Promise.all([
          tx.userSave.findFirst({
            where: { id: save.id, userId, locationId },
            select: { visibility: true, user: { select: { profileVisibility: true } } },
          }),
          tx.userSave.findUnique({
            where: {
              userId_locationId: { userId: save.location.createdBy, locationId },
            },
            select: { visibility: true },
          }),
          tx.user.findUnique({
            where: { id: save.location.createdBy },
            select: { profileVisibility: true },
          }),
        ]);
        if (
          !currentSave || !["public", "following"].includes(currentSave.visibility) ||
          !["public", "followers"].includes(currentSave.user.profileVisibility) ||
          !creatorSave || !["public", "following"].includes(creatorSave.visibility) ||
          !creator || !["public", "followers"].includes(creator.profileVisibility)
        ) return null;
        return tx.shareLink.create({
          data: shareData,
          select: { id: true, expiresAt: true },
        });
      })
      : await prisma.shareLink.create({
          data: shareData,
          select: { id: true, expiresAt: true },
        });
    if (!share) {
      return apiError("Private locations cannot be shared", 403, "PRIVATE_LOCATION");
    }

    const response = apiResponse(
      {
        shareId: share.id,
        shareUrl: `${shareOrigin}/s/${token}`,
        expiresAt: share.expiresAt.toISOString(),
      },
      201,
    );
    response.headers.set("Cache-Control", "private, no-store");
    outcome = "success";
    return response;
  } catch (error) {
    outcome = "error";
    console.error("Error creating share link:", error);
    return apiError("Failed to create share link", 500, "SHARE_ERROR");
  } finally {
    metric("location.share_creates", 1, { outcome });
    metric("location.share_create_duration_ms", performance.now() - startedAt, { outcome });
  }
}
