import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import {
  apiResponse,
  apiError,
  requireAuth,
  parseBoundsFilter,
  USER_SUMMARY_SELECT,
  authErrorResponse,
} from "@/lib/api-middleware";
import { getSignedPhotoVariants } from "@/lib/storage";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  siteAssessmentReadsEnabled,
  visibleSiteAssessments,
} from "@/lib/site-assessment-read";
import { approvedFollowerLocationAccessEnabled } from "@/lib/location-visibility";
import { locationReadAccess, visibleSocialFeedPageIds } from "@/lib/location-read-access";
import type { BoundsFilter } from "@/lib/api-middleware";

/**
 * GET /api/v1/locations/friends
 * Get public and permitted follower-only locations from friends.
 * Requires authentication
 */
export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const currentUserId = authResult.user.id;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      identity: `user:${currentUserId}`,
      keyPrefix: "friends-locations",
    });
    if (limited) return limited;

    const searchParams = request.nextUrl.searchParams;
    const boundsParam = searchParams.get("bounds");
    const typeFilter = searchParams.get("type");

    // Enforce stricter limit when bounds not provided
    const requestedLimit = parseInt(searchParams.get("limit") || "100");
    const limit = boundsParam
      ? Math.min(requestedLimit, 500) // Map view: max 500
      : Math.min(requestedLimit, 100); // Grid view: max 100

    // Cursor-based pagination: client passes the last UserSave.id from previous page
    const cursorParam = searchParams.get("cursor");
    const cursorId = cursorParam ? parseInt(cursorParam, 10) : undefined;
    if (cursorParam && (cursorId === undefined || isNaN(cursorId))) {
      return apiError("Invalid cursor", 400, "INVALID_CURSOR");
    }

    // Build location filter with proper typing
    interface LocationFilter {
      type?: string;
      lat?: { gte: number; lte: number };
      lng?: { gte: number; lte: number };
    }

    const locationFilter: LocationFilter = {};

    // Add type filter if provided
    if (typeFilter) {
      locationFilter.type = typeFilter;
    }

    // Add bounds filtering if provided
    let boundsFilter: BoundsFilter | null;
    try {
      boundsFilter = parseBoundsFilter(searchParams);
      if (boundsFilter) {
        locationFilter.lat = boundsFilter.lat;
        locationFilter.lng = boundsFilter.lng;
      }
    } catch (e) {
      return apiError(e as string, 400, "INVALID_BOUNDS");
    }

    const newPolicy = approvedFollowerLocationAccessEnabled();
    const visibleIds = newPolicy
      ? await visibleSocialFeedPageIds(authResult.user, {
          feed: "friends", type: typeFilter, bounds: boundsFilter,
          cursor: cursorId, limit: limit + 1,
        })
      : null;
    const fetchedLocations = await prisma.userSave.findMany({
      where: {
        userId: { not: currentUserId },
        ...(visibleIds && { id: { in: visibleIds } }),
        OR: [
          {
            visibility: "public",
            user: { followers: { some: { followerId: currentUserId } } },
          },
          {
            visibility: "following",
            user: newPolicy
              ? { followers: { some: { followerId: currentUserId } } }
              : { following: { some: { followingId: currentUserId } } },
          },
        ],
        ...(Object.keys(locationFilter).length > 0 && {
          location: {
            is: locationFilter,
          },
        }),
      },
      take: limit + 1, // Fetch one extra to check if there are more
      select: {
        id: true,
        locationId: true,
        caption: true,
        isFavorite: true,
        personalRating: true,
        tags: true,
        color: true,
        savedAt: true,
        visibility: true,
        location: {
          select: {
            id: true,
            createdBy: true,
            placeId: true,
            name: true,
            address: true,
            city: true,
            state: true,
            lat: true,
            lng: true,
            type: true,
            indoorOutdoor: true,
            photos: {
              orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
              select: {
                id: true,
                imagekitFilePath: true,
                isPrimary: true,
              },
            },
          },
        },
        user: {
          select: USER_SUMMARY_SELECT,
        },
      },
      // Stable ordering: savedAt desc with id desc tiebreaker for cursor stability
      orderBy: [{ savedAt: "desc" }, { id: "desc" }],
      ...(!newPolicy && cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });

    const access = newPolicy
      ? await locationReadAccess(fetchedLocations.map((save) => save.location), authResult.user)
      : null;
    const friendsLocations = access
      ? fetchedLocations.filter(({ location }) => access.assessmentIds.has(location.id))
      : fetchedLocations;

    // Check if there are more results
    const hasMore = friendsLocations.length > limit;
    const locationsToReturn = hasMore
      ? friendsLocations.slice(0, limit)
      : friendsLocations;
    const nextCursor =
      hasMore && locationsToReturn.length > 0
        ? String(locationsToReturn[locationsToReturn.length - 1].id)
        : null;
    const assessmentReads = siteAssessmentReadsEnabled();
    const assessments = assessmentReads
      ? await visibleSiteAssessments(
          locationsToReturn.map((save) => save.location),
          authResult.user,
        )
      : null;

    // Flatten nested location structure to match iOS MapSocialLocation model
    const flatLocations = locationsToReturn.map((save) => ({
      id: save.location.id,
      placeId: save.location.placeId,
      name: save.location.name,
      address: save.location.address ?? null,
      city: save.location.city ?? null,
      state: save.location.state ?? null,
      lat: save.location.lat,
      lng: save.location.lng,
      type: save.location.type ?? null,
      rating: save.personalRating ?? null,
      caption: save.caption ?? null,
      tags: save.tags ?? [],
      savedAt: save.savedAt ? save.savedAt.toISOString() : null,
      photos: save.location.photos.map((photo) => ({
        ...photo,
        sizes: getSignedPhotoVariants(photo.imagekitFilePath),
      })),
      user: save.user,
      ...(assessments
        ? { siteAssessment: assessments.get(save.location.id) ?? null }
        : {}),
    }));

    const response = apiResponse({
      locations: flatLocations,
      total: flatLocations.length,
      limit: limit,
      hasMore: hasMore,
      nextCursor: nextCursor,
    });
    response.headers.set("Cache-Control", "private, no-store");
    outcome = "success";
    return response;
  } catch (error: unknown) {
    outcome = "error";
    console.error("Error fetching friends locations:", error);
    return apiError("Failed to fetch friends locations", 500, "FETCH_ERROR");
  } finally {
    metric("location.friends_reads", 1, { outcome });
    metric("location.friends_read_duration_ms", performance.now() - startedAt, {
      outcome,
    });
  }
}
