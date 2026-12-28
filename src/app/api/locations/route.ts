import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import {
  apiResponse,
  apiError,
  requireAuth,
  authErrorResponse,
  withAuth,
  parseBoundsFilter,
} from "@/lib/api-middleware";
import { sanitizeUserInput } from "@/lib/sanitize";
import {
  isJsonObject,
  locationInputSchema,
  locationTagsSchema,
  mergeAssessmentInput,
  siteAssessmentInputSchema,
} from "@/lib/location-input";
import { writeSiteAssessment } from "@/lib/site-assessment-write";
import { locationWriteMaintenanceResponse } from "@/lib/location-write-maintenance";
import {
  siteAssessmentReadsEnabled,
  siteAssessmentSelect,
} from "@/lib/site-assessment-read";
import {
  locationReadAccess,
  redactLocationContacts,
  visibleUserSavePageIds,
} from "@/lib/location-read-access";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { photoExifFromRecord } from "@/lib/photo-exif";
import { attachSignedPhotoUrls } from "@/lib/storage";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import { associateStagedPhotos, PhotoUploadUnavailableError } from "@/lib/staged-photo-uploads";
import { approvedFollowerLocationAccessEnabled, isLocationVisibility } from "@/lib/location-visibility";
import { PHOTO_LIMITS } from "@/lib/constants/upload";
import type { PublicUser } from "@/types/user";

/**
 * GET /api/locations
 * Get all locations saved by the authenticated user
 * Query params:
 * - sort: 'createdAt' | 'name' | 'rating' (default: 'createdAt')
 * - order: 'asc' | 'desc' (default: 'desc')
 * - type: filter by location type
 * - bounds: 'lat1,lng1,lat2,lng2' for viewport filtering
 * - limit: page size (default: 50, max: 100)
 * - cursor: userSave.id for cursor-based pagination
 */
export const GET = withAuth(async (request: NextRequest, user: PublicUser) => {
  const limited = await enforceRateLimit(request, {
    ...RateLimitPresets.LENIENT,
    keyPrefix: "locations-get",
    identity: `user:${user.id}`,
  });
  if (limited) return limited;

  const searchParams = request.nextUrl.searchParams;

  // Parse query parameters
  const sort = searchParams.get("sort") || "createdAt";
  const order = searchParams.get("order") || "desc";
  const type = searchParams.get("type");

  // Build where clause
  const where: any = {
    userId: user.id,
  };
  const hideInaccessible = approvedFollowerLocationAccessEnabled();
  if (hideInaccessible && order !== "asc" && order !== "desc") {
    return apiError("Invalid sort order", 400, "INVALID_SORT_ORDER");
  }

  // Add type filter if provided
  if (type) {
    where.location = { type };
  }

  // Add bounds filter for viewport loading
  let boundsFilter: ReturnType<typeof parseBoundsFilter> = null;
  try {
    boundsFilter = parseBoundsFilter(searchParams);
    if (boundsFilter) {
      where.location = {
        ...where.location,
        ...boundsFilter,
      };
    }
  } catch (e) {
    return apiError(e as string, 400, "INVALID_BOUNDS");
  }

  // Build orderBy clause
  let orderBy: any = {};
  if (sort === "name" || sort === "rating") {
    orderBy = { location: { [sort]: order } };
  } else {
    orderBy = { savedAt: order };
  }

  // Pagination: cursor-based, default 50, max 100
  const limitParam = parseInt(searchParams.get("limit") || "50", 10);
  const limit = Math.min(Math.max(1, isNaN(limitParam) ? 50 : limitParam), 100);
  const cursor = searchParams.get("cursor"); // userSave.id (string)
  const cursorId = cursor ? parseInt(cursor, 10) : undefined;
  if (hideInaccessible && (order === "asc" || order === "desc")) {
    where.id = {
      in: await visibleUserSavePageIds(user, {
        sort,
        order,
        type,
        bounds: boundsFilter,
        cursor: cursorId,
        limit: limit + 1,
      }),
    };
    orderBy = [orderBy, { id: order }];
  }

  // Fetch user's saved locations (single query — photos joined via include to avoid N+1)
  const userSaves = await prisma.userSave.findMany({
    where,
    include: {
      location: {
        include: {
          creator: {
            select: {
              id: true,
              username: true,
              firstName: true,
              lastName: true,
            },
          },
          photos: {
            orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
          },
        },
      },
    },
    orderBy,
    take: limit + 1, // Fetch one extra to determine if there's a next page
    ...(!hideInaccessible && cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
  });

  // Determine if there's a next page
  const hasNextPage = userSaves.length > limit;
  const page = hasNextPage ? userSaves.slice(0, limit) : userSaves;

  const assessmentReads = siteAssessmentReadsEnabled();
  const access = await locationReadAccess(
    page.map((save) => save.location),
    user,
  );
  const eligibleIds = assessmentReads ? [...access.assessmentIds] : [];
  const assessments = eligibleIds.length
    ? await prisma.siteAssessment.findMany({
        where: { locationId: { in: eligibleIds } },
        select: { locationId: true, ...siteAssessmentSelect },
      })
    : [];
  const assessmentsByLocation = new Map(
    assessments.map(({ locationId, ...assessment }) => [locationId, assessment]),
  );

  // Attach ImageKit transform variants to each photo (no extra DB calls)
  const visiblePage = hideInaccessible
    ? page.filter((save) => access.assessmentIds.has(save.location.id))
    : page;
  const nextCursor =
    hasNextPage && visiblePage.length > 0
      ? String(visiblePage[visiblePage.length - 1].id)
      : null;
  const locationsWithPhotos = visiblePage.map((userSave) => ({
    ...userSave,
    location: {
      ...redactLocationContacts(
        userSave.location,
        access.contactIds.has(userSave.location.id),
      ),
      ...(assessmentReads && access.assessmentIds.has(userSave.location.id)
        ? { siteAssessment: assessmentsByLocation.get(userSave.location.id) ?? null }
        : {}),
      photos: userSave.location.photos.map(attachSignedPhotoUrls),
    },
  }));

  const response = apiResponse({
    locations: locationsWithPhotos,
    siteAssessmentEnabled: assessmentReads,
    pagination: {
      limit,
      nextCursor,
      hasNextPage: hasNextPage && nextCursor !== null,
    },
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
});

/**
 * POST /api/locations
 * Save a new location for the authenticated user
 * Body: { placeId, name, address, latitude, longitude, type?, rating? }
 */
export async function POST(request: NextRequest) {
  const maintenance = locationWriteMaintenanceResponse();
  if (maintenance) return maintenance;

  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const user = authResult.user;
    let body;
    try {
      body = await request.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        return apiError("Invalid JSON body", 400, "VALIDATION_ERROR");
      }
      throw error;
    }
    if (!isJsonObject(body)) {
      return apiError("Expected a JSON object", 400, "VALIDATION_ERROR");
    }
    const hasPhotos = Array.isArray(body.photos) && body.photos.length > 0;
    const limited = await enforceRateLimit(request, {
      ...(hasPhotos ? RateLimitPresets.PHOTO_ASSOCIATION : {
        ...RateLimitPresets.LENIENT,
        keyPrefix: "locations-post",
      }),
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    if (body.isPermanent !== undefined) {
      if (typeof body.isPermanent !== "boolean") {
        return apiError("isPermanent must be a boolean", 400, "VALIDATION_ERROR");
      }
      const allowed = !body.isPermanent || user.isAdmin === true;
      metric("location.permanent_status_requests", 1, {
        operation: "create",
        outcome: allowed ? "allowed" : "rejected",
      });
      if (!allowed) {
        return apiError("Only admins can change permanent status", 403, "FORBIDDEN");
      }
    }

    const fields = locationInputSchema.safeParse(body);
    const parsedTags = locationTagsSchema.safeParse(body.tags);
    const assessment = siteAssessmentInputSchema.safeParse(body.siteAssessment);
    if (!fields.success || !parsedTags.success || !assessment.success) {
      const issues = !fields.success
        ? fields.error.issues
        : !parsedTags.success ? parsedTags.error.issues
          : !assessment.success ? assessment.error.issues : [];
      return apiError(
        issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
        400,
        "VALIDATION_ERROR",
      );
    }
    if (body.siteAssessment !== undefined && !siteAssessmentReadsEnabled()) {
      return apiError("Site assessment is not available yet", 409, "SITE_ASSESSMENT_UNAVAILABLE");
    }
    const merged = mergeAssessmentInput(fields.data, assessment.data);
    if (!merged.success) {
      return apiError(merged.error, 400, "VALIDATION_ERROR");
    }

    // Extract and sanitize inputs
    // NOTE: Coordinates accept BOTH `lat`/`lng` (canonical, per MOBILE_API_SCHEMAS.md)
    // AND `latitude`/`longitude` (legacy). Canonical wins when both are present.
    let {
      placeId,
      // Address components
      street,
      number,
      city,
      state,
      zipcode,
      // Photo data
      isPermanent,
      // Location group (optional — links to LocationGroup)
      groupId,
    } = body;
    const { name, address, type, indoorOutdoor } = merged.location;

    // Normalize coordinates: prefer canonical lat/lng, fall back to latitude/longitude
    const latitude: number | undefined =
      body.lat !== undefined ? body.lat : body.latitude;
    const longitude: number | undefined =
      body.lng !== undefined ? body.lng : body.longitude;

    // Sanitize all text inputs (strips HTML, control chars, URLs)
    street = street ? sanitizeUserInput(street) : undefined;
    number = number ? sanitizeUserInput(number) : undefined;
    city = city ? sanitizeUserInput(city) : undefined;
    state = state ? sanitizeUserInput(state) : undefined;
    zipcode = zipcode ? sanitizeUserInput(zipcode) : undefined;

    if (process.env.NODE_ENV !== "production") {
      console.log("[Save Location] Received data:", {
        placeId,
        name,
        address,
        latitude,
        longitude,
        type,
        indoorOutdoor,
        hasPhotos: !!body.photos,
        photoCount: body.photos ? body.photos.length : 0,
      });
    }

    // Validation - Required fields
    if (
      !placeId ||
      !name ||
      !address ||
      latitude === undefined ||
      longitude === undefined
    ) {
      console.error("[Save Location] Missing required fields:", {
        placeId: !!placeId,
        name: !!name,
        address: !!address,
        latitude,
        longitude,
      });
      return apiError("Missing required fields", 400, "VALIDATION_ERROR");
    }

    // Extract UserSave fields from body
    const { isFavorite, personalRating, color, visibility } = body;
    const tags = parsedTags.data;

    if (visibility !== undefined && !isLocationVisibility(visibility)) {
      return apiError("Invalid visibility value", 400, "INVALID_VISIBILITY");
    }

    // Validate groupId if provided (must belong to this user)
    if (groupId !== undefined && groupId !== null) {
      const parsedGroupId = parseInt(groupId, 10);
      if (isNaN(parsedGroupId)) {
        return apiError("Invalid groupId", 400, "VALIDATION_ERROR");
      }
      const group = await prisma.locationGroup.findFirst({
        where: { id: parsedGroupId, createdBy: user.id },
      });
      if (!group) {
        return apiError(
          "Location group not found or does not belong to you",
          404,
          "NOT_FOUND",
        );
      }
      groupId = parsedGroupId;
    }

    if (Array.isArray(body.photos)) {
      const seenFileIds = new Set<string>();
      const photoReferences = body.photos.flatMap((photo: unknown) => {
        if (
          typeof photo !== "object" ||
          photo === null ||
          Array.isArray(photo)
        ) {
          return [];
        }
        const record = photo as Record<string, unknown>;
        const fileId = record.imagekitFileId || record.fileId;
        if (typeof fileId !== "string" || !fileId || seenFileIds.has(fileId)) {
          return [];
        }
        seenFileIds.add(fileId);
        return [
          {
            fileId,
            filePath: record.imagekitFilePath || record.filePath,
          },
        ];
      });

      if (photoReferences.length > PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION) {
        return apiError(
          `A location can have at most ${PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION} photos.`,
          400,
          "PHOTO_LIMIT_EXCEEDED",
        );
      }

      if (!(await photoUploadsBelongToUser(photoReferences, user.id))) {
        return apiError(
          "One or more uploaded photos are invalid",
          400,
          "INVALID_PHOTO_UPLOAD",
        );
      }
    }

    // === TRANSACTION: Create Location + UserSave + Photos atomically ===
    // If any step fails, the entire operation is rolled back (no orphaned records).
    const userSave = await prisma.$transaction(async (tx) => {
      // 1. Create Location
      if (process.env.NODE_ENV !== "production") {
        console.log("[Save Location] Creating new location record:", {
          placeId,
          name,
          userId: user.id,
        });
      }
      const location = await tx.location.create({
        data: {
          placeId,
          name,
          address,
          lat: latitude,
          lng: longitude,
          ...merged.location,
          // Address components
          ...(street && { street }),
          ...(number && { number }),
          ...(city && { city }),
          ...(state && { state }),
          ...(zipcode && { zipcode }),
          // Metadata
          ...(isPermanent !== undefined && { isPermanent }),
          createdBy: user.id,
          // Link to location group (optional)
          ...(groupId && { groupId }),
        },
      });
      await writeSiteAssessment(tx, location, merged.assessment);
      if (process.env.NODE_ENV !== "production") {
        console.log(
          "[Save Location] New location created with ID:",
          location.id,
        );
      }

      // 2. Create UserSave
      const save = await tx.userSave.create({
        data: {
          userId: user.id,
          locationId: location.id,
          tags,
          isFavorite: isFavorite || false,
          personalRating: personalRating || undefined,
          color: color || undefined,
          ...(visibility !== undefined && { visibility }),
        },
        include: {
          location: {
            include: {
              creator: {
                select: {
                  id: true,
                  username: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
      });

      // 3. Create Photos (if provided)
      if (body.photos && Array.isArray(body.photos) && body.photos.length > 0) {
        if (process.env.NODE_ENV !== "production") {
          console.log(
            `[Save Location] Creating ${body.photos.length} photo(s) for locationId: ${location.id}`,
          );
        }

        // Dedupe within the payload by imagekitFileId — protects against
        // client retries that resend the same uploaded photo reference.
        const seenFileIds = new Set<string>();
        const uniquePhotos: any[] = [];
        for (const photo of body.photos) {
          const fileId: string | undefined =
            photo?.imagekitFileId || photo?.fileId;
          if (!fileId) continue; // skip malformed entries
          if (seenFileIds.has(fileId)) continue;
          seenFileIds.add(fileId);
          uniquePhotos.push(photo);
        }

        if (uniquePhotos.length === 0) {
          if (process.env.NODE_ENV !== "production") {
            console.log(
              "[Save Location] No valid (non-duplicate) photos to create",
            );
          }
        } else {
          const selectedPrimary = uniquePhotos.findIndex(
            (photo: any) => photo.isPrimary === true,
          );
          const primaryIndex = selectedPrimary === -1 ? 0 : selectedPrimary;
          await associateStagedPhotos(
            tx,
            uniquePhotos.map((photo: any) => ({
              fileId: photo.imagekitFileId || photo.fileId,
              filePath: photo.imagekitFilePath || photo.filePath,
            })),
            user.id,
          );
          await tx.photo.createMany({
            data: uniquePhotos.map((photo: any, index: number) => ({
              locationId: location.id,
              placeId: location.placeId,
              userId: user.id,
              imagekitFileId: photo.imagekitFileId || photo.fileId,
              imagekitFilePath: photo.imagekitFilePath || photo.filePath,
              originalFilename: photo.originalFilename || photo.name,
              fileSize: photo.fileSize || photo.size,
              mimeType: photo.mimeType || photo.type,
              width: photo.width,
              height: photo.height,
              isPrimary: index === primaryIndex,
              caption: photo.caption || null,
              // GPS/EXIF metadata (validated and sanitized)
              ...photoExifFromRecord(photo),
              uploadSource: photo.uploadSource || "manual",
            })),
          });

          if (process.env.NODE_ENV !== "production") {
            console.log(
              `[Save Location] Photos created successfully (${uniquePhotos.length} unique of ${body.photos.length} submitted)`,
            );
          }
        }
      }

      if (!siteAssessmentReadsEnabled()) return save;
      const siteAssessment = await tx.siteAssessment.findUnique({
        where: { locationId: location.id },
        select: siteAssessmentSelect,
      });
      return { ...save, location: { ...save.location, siteAssessment } };
    });

    return apiResponse({ userSave }, 201);
  } catch (error: any) {
    if (error instanceof PhotoUploadUnavailableError) {
      return apiError(error.message, 409, "PHOTO_UPLOAD_UNAVAILABLE");
    }
    console.error("Error saving location:", error);
    console.error("Error details:", {
      message: error.message,
      code: error.code,
      meta: error.meta,
      stack: error.stack,
    });
    return apiError(
      error.message || "Failed to save location",
      500,
      "SAVE_ERROR",
    );
  }
}
