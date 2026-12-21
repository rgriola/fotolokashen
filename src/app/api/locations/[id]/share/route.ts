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
  type ShareBlockReason,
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

    let canCreateShare =
      save.location.createdBy === auth.user.id &&
      (save.visibility === "public" || save.visibility === "following") &&
      (save.user.profileVisibility === "public" ||
        save.user.profileVisibility === "followers") &&
      (save.location.creator.profileVisibility === "public" ||
        save.location.creator.profileVisibility === "followers");
    let creatorSave: { visibility: string } | null = null;
    if (locationPrivacyCeilingsEnabled()) {
      creatorSave = await prisma.userSave.findUnique({
        where: {
          userId_locationId: { userId: save.location.createdBy, locationId },
        },
        select: { visibility: true },
      });
      canCreateShare =
        canCreateShare &&
        creatorSave !== null &&
        (creatorSave.visibility === "public" || creatorSave.visibility === "following");
    }

    let shareBlockReason: ShareBlockReason | null = null;
    if (!canCreateShare) {
      if (save.location.createdBy !== auth.user.id) {
        shareBlockReason = "not_creator";
      } else if (
        save.user.profileVisibility === "private" ||
        save.location.creator.profileVisibility === "private"
      ) {
        shareBlockReason = "private_account";
      } else if (save.visibility === "private" || creatorSave?.visibility === "private") {
        shareBlockReason = "private_location";
      } else {
        shareBlockReason = "unavailable";
      }
    }

    const shares = await prisma.shareLink.findMany({
      where: {
        ...(save.location.createdBy === auth.user.id
          ? { userSave: { locationId } }
          : { userSaveId: save.id }),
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
      canCreateShare,
      shareBlockReason,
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

    if (approvedFollowerLocationAccessEnabled()) {
      const access = await locationReadAccess([save.location], auth.user);
      if (!access.assessmentIds.has(locationId)) {
        return apiError("Location not found", 404, "NOT_FOUND");
      }
    }
    if (save.location.createdBy !== auth.user.id) {
      return apiError("Only the location creator can share it", 403, "NOT_LOCATION_CREATOR");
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
    const result = await prisma.$transaction(async (tx) => {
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
        if (!currentSave || !creatorSave || !creator) {
          return { status: "unavailable" as const };
        }
        if (
          currentSave.user.profileVisibility === "private" ||
          creator.profileVisibility === "private"
        ) return { status: "private_account" as const };
        if (currentSave.visibility === "private" || creatorSave.visibility === "private") {
          return { status: "private_location" as const };
        }
        if (
          !["public", "following"].includes(currentSave.visibility) ||
          !["public", "following"].includes(creatorSave.visibility) ||
          !["public", "followers"].includes(currentSave.user.profileVisibility) ||
          !["public", "followers"].includes(creator.profileVisibility)
        ) return { status: "unavailable" as const };
        const activeShare = await tx.shareLink.findFirst({
          where: {
            userSave: { locationId },
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (activeShare) return { status: "exists" as const };
        const share = await tx.shareLink.create({
          data: shareData,
          select: { id: true, expiresAt: true },
        });
        return { status: "created" as const, share };
      });
    if (result.status === "private_account") {
      return apiError("Private accounts cannot share locations", 403, "PRIVATE_ACCOUNT");
    }
    if (result.status === "private_location") {
      return apiError("Private locations cannot be shared", 403, "PRIVATE_LOCATION");
    }
    if (result.status === "unavailable") {
      return apiError("Could not confirm sharing availability", 403, "SHARING_UNAVAILABLE");
    }
    if (result.status === "exists") {
      outcome = "active_link_exists";
      return apiError(
        "An active link already exists. Revoke it or wait for it to expire before creating another.",
        409,
        "ACTIVE_SHARE_LINK_EXISTS",
      );
    }
    const { share } = result;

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
