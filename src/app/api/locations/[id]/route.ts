import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import {
  assertLocationPhotoCapacity,
  LocationPhotoLimitError,
  LocationDeletionPendingError,
  lockLocationForPhotoWrite,
} from "@/lib/location-photo-limit";
import prisma from "@/lib/prisma";
import { apiResponse, apiError, requireAuth, authErrorResponse } from "@/lib/api-middleware";
import { canEditLocation, canDeleteUserSave } from "@/lib/permissions";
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
import { locationReadAccess, redactLocationContacts } from "@/lib/location-read-access";
import { attachSignedPhotoUrls } from "@/lib/storage";
import { approvedFollowerLocationAccessEnabled, isLocationVisibility } from "@/lib/location-visibility";
import {
  visibilityPolicyError,
  visibilityVersionError,
  visibilitySaveIdError,
  VisibilityConflictError,
  updateVersionedVisibility,
} from "@/lib/visibility-concurrency";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { photoExifFromRecord } from "@/lib/photo-exif";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import { associateStagedPhotos, PhotoUploadUnavailableError, deleteSavedLocationWithMedia, LocationMediaDeletionError } from "@/lib/staged-photo-uploads";

/**
 * GET /api/locations/[id]
 * Get a single saved location by UserSave ID
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      keyPrefix: "location-read",
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    const { id: idParam } = await params;
    const id = parseInt(idParam);

    const userSave = await prisma.userSave.findUnique({
      where: { id },
      include: {
        location: {
          include: {
            creator: {
              select: {
                id: true,
                username: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
            photos: {
              orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
              select: {
                id: true,
                imagekitFilePath: true,
                isPrimary: true,
                caption: true,
                originalFilename: true,
              },
            },
          },
        },
      },
    });

    if (!userSave) {
      return apiError("Location not found", 404, "NOT_FOUND");
    }

    // Check ownership
    if (userSave.userId !== user.id) {
      return apiError("Permission denied", 403, "FORBIDDEN");
    }

    const access = await locationReadAccess([userSave.location], user);
    if (
      approvedFollowerLocationAccessEnabled() &&
      !access.assessmentIds.has(userSave.location.id)
    ) {
      const response = apiError("Location not found", 404, "NOT_FOUND");
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const assessmentAllowed =
      siteAssessmentReadsEnabled() && access.assessmentIds.has(userSave.location.id);
    const siteAssessment = assessmentAllowed
      ? await prisma.siteAssessment.findUnique({
          where: { locationId: userSave.location.id },
          select: siteAssessmentSelect,
        })
      : undefined;

    // Attach pre-computed ImageKit size variants to each photo (additive)
    const userSaveWithSizes = {
      ...userSave,
      location: {
        ...redactLocationContacts(
          userSave.location,
          access.contactIds.has(userSave.location.id),
        ),
        creator: {
          ...userSave.location.creator,
          email: access.contactIds.has(userSave.location.id)
            ? userSave.location.creator.email
            : null,
        },
        ...(assessmentAllowed ? { siteAssessment } : {}),
        photos: userSave.location.photos.map(attachSignedPhotoUrls),
      },
    };

    const response = apiResponse({ userSave: userSaveWithSizes });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error: any) {
    if (error.message === "UNAUTHORIZED") {
      return apiError("Authentication required", 401, "UNAUTHORIZED");
    }
    console.error("Error fetching location:", error);
    return apiError("Failed to fetch location", 500, "FETCH_ERROR");
  }
}

/**
 * PATCH /api/locations/[id]
 * Update location details (name, address, type, rating, address components, production details)
 * Only creator or admin can update
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const maintenance = locationWriteMaintenanceResponse();
  if (maintenance) return maintenance;

  const startedAt = performance.now();
  let outcome = "rejected";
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
    const hasNewPhotos = Array.isArray(body.photos) && body.photos.some((photo: any) => !photo?.id);
    const limited = await enforceRateLimit(request, {
      ...(hasNewPhotos ? RateLimitPresets.PHOTO_ASSOCIATION : {
        ...RateLimitPresets.SOCIAL,
        keyPrefix: "location-edit",
      }),
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    const { id: idParam } = await params;
    const id = parseInt(idParam);
    if (
      body.visibility !== undefined &&
      !isLocationVisibility(body.visibility)
    ) {
      return apiError("Invalid visibility value", 400, "INVALID_VISIBILITY");
    }
    if (body.visibility !== undefined) {
      const policyError = visibilityPolicyError(body.expectedVisibilityPolicy);
      if (policyError) {
        return apiError(policyError.message, policyError.status, policyError.code);
      }
      const versionError = visibilityVersionError(
        body.expectedVisibilityVersion,
      );
      if (versionError) {
        return apiError(
          versionError.message,
          versionError.status,
          versionError.code,
        );
      }
      const saveIdError = visibilitySaveIdError(body.expectedUserSaveId);
      if (saveIdError) {
        return apiError(
          saveIdError.message,
          saveIdError.status,
          saveIdError.code,
        );
      }
    }

    // Get the location
    const location = await prisma.location.findUnique({
      where: { id },
    });

    if (!location) {
      return apiError("Location not found", 404, "NOT_FOUND");
    }

    // Check permission (creator OR admin)
    if (!canEditLocation(user, location)) {
      return apiError(
        "Permission denied. Only the creator or admin can edit this location.",
        403,
        "FORBIDDEN",
      );
    }

    if (body.isPermanent !== undefined) {
      if (typeof body.isPermanent !== "boolean") {
        return apiError("isPermanent must be a boolean", 400, "VALIDATION_ERROR");
      }
      const allowed = user.isAdmin === true || body.isPermanent === location.isPermanent;
      metric("location.permanent_status_requests", 1, {
        operation: "edit",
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

    const hasUserSaveUpdates =
      body.tags !== undefined ||
      body.isFavorite !== undefined ||
      body.personalRating !== undefined ||
      body.color !== undefined ||
      body.visibility !== undefined ||
      body.caption !== undefined;
    const existingUserSave = hasUserSaveUpdates
      ? await prisma.userSave.findFirst({
          where: { userId: user.id, locationId: id },
        })
      : null;
    if (body.visibility !== undefined && !existingUserSave) {
      return apiError("Saved location not found", 404, "NOT_FOUND");
    }
    if (
      body.visibility !== undefined &&
      existingUserSave?.id !== body.expectedUserSaveId
    ) {
      throw new VisibilityConflictError();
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
        if (record.id) return [];
        const fileId = record.imagekitFileId;
        if (typeof fileId !== "string" || !fileId || seenFileIds.has(fileId)) {
          return [];
        }
        seenFileIds.add(fileId);
        return [{ fileId, filePath: record.imagekitFilePath }];
      });

      if (!(await photoUploadsBelongToUser(photoReferences, user.id))) {
        return apiError(
          "One or more uploaded photos are invalid",
          400,
          "INVALID_PHOTO_UPLOAD",
        );
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockLocationForPhotoWrite(tx, id);
      // All metadata and photos must roll back if the visibility precondition fails.
      const updatedLocation = await tx.location.update({
        where: { id },
        data: {
          ...merged.location,
          // Address components
          ...(body.street !== undefined && {
            street: sanitizeUserInput(body.street),
          }),
          ...(body.number !== undefined && {
            number: sanitizeUserInput(body.number),
          }),
          ...(body.city !== undefined && {
            city: sanitizeUserInput(body.city),
          }),
          ...(body.state !== undefined && {
            state: sanitizeUserInput(body.state),
          }),
          ...(body.zipcode !== undefined && {
            zipcode: sanitizeUserInput(body.zipcode),
          }),
          // Metadata
          ...(user.isAdmin === true && body.isPermanent !== undefined && {
            isPermanent: body.isPermanent,
          }),
          // Location group: pass groupId to link, null to unlink
          ...(body.groupId !== undefined && { groupId: body.groupId }),
          // Audit trail
          lastModifiedBy: user.id,
          lastModifiedAt: new Date(),
        },
        include: {
          creator: {
            select: {
              id: true,
              username: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          lastModifier: {
            select: {
              id: true,
              username: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });
      await writeSiteAssessment(tx, updatedLocation, merged.assessment);

      // Update UserSave fields if provided
      let userSave = null;
      if (hasUserSaveUpdates) {
        if (process.env.NODE_ENV !== "production") {
          console.log("[PATCH /api/locations] UserSave lookup:", {
            userId: user.id,
            locationId: id,
            found: !!existingUserSave,
          });
        }

        if (existingUserSave) {
          const data = {
            ...(body.tags !== undefined && {
              tags: parsedTags.data,
            }),
            ...(body.isFavorite !== undefined && {
              isFavorite: body.isFavorite,
            }),
            ...(body.personalRating !== undefined && {
              personalRating: body.personalRating,
            }),
            ...(body.color !== undefined && { color: body.color }),
            ...(body.visibility !== undefined && {
              visibility: body.visibility,
            }),
            ...(body.caption !== undefined && {
              caption: sanitizeUserInput(body.caption),
            }),
          };
          userSave =
            body.visibility !== undefined
              ? await updateVersionedVisibility(
                  tx,
                  body.expectedUserSaveId,
                  user.id,
                  body.expectedVisibilityVersion,
                  data,
                )
              : await tx.userSave.update({
                  where: { id: existingUserSave.id },
                  data,
                });
          if (process.env.NODE_ENV !== "production") {
            console.log("[PATCH /api/locations] UserSave updated:", {
              id: userSave.id,
            });
          }
        } else {
          console.error(
            "[PATCH /api/locations] UserSave NOT FOUND for userId:",
            user.id,
            "locationId:",
            id,
          );
        }
      }

      // Handle photo updates if provided
      if (body.photos && Array.isArray(body.photos)) {
        // Separate new photos from existing photos
        const newPhotos = body.photos.filter((photo: any) => !photo.id);
        const existingPhotos = body.photos.filter((photo: any) => photo.id);

        // Update existing photos (caption, isPrimary, etc.)
        for (const photo of existingPhotos) {
          await tx.photo.update({
            where: { id: photo.id, locationId: location.id, userId: user.id },
            data: {
              caption: photo.caption ? sanitizeUserInput(photo.caption) : null,
              isPrimary: photo.isPrimary || false,
            },
          });
        }

        // Create new photos
        if (newPhotos.length > 0) {
          // Dedupe: drop entries with the same imagekitFileId within the payload
          // AND drop any that already exist on this location (e.g. client retried).
          const seenFileIds = new Set<string>();
          const candidates = newPhotos.filter((photo: any) => {
            const fileId: string | undefined = photo?.imagekitFileId;
            if (!fileId) return false;
            if (seenFileIds.has(fileId)) return false;
            seenFileIds.add(fileId);
            return true;
          });

          let photosToCreate = candidates;
          if (candidates.length > 0) {
            const existing = await tx.photo.findMany({
              where: {
                locationId: location.id,
                imagekitFileId: {
                  in: candidates.map((p: any) => p.imagekitFileId),
                },
              },
              select: { imagekitFileId: true },
            });
            const existingIds = new Set(existing.map((p) => p.imagekitFileId));
            photosToCreate = candidates.filter(
              (p: any) => !existingIds.has(p.imagekitFileId),
            );
          }

          if (photosToCreate.length > 0) {
            await assertLocationPhotoCapacity(
              tx,
              location.id,
              photosToCreate.length,
            );
            await associateStagedPhotos(
              tx,
              photosToCreate.map((photo: any) => ({
                fileId: photo.imagekitFileId,
                filePath: photo.imagekitFilePath,
              })),
              user.id,
            );
            const selectedPrimary = photosToCreate.findIndex(
              (photo: { isPrimary?: boolean }) => photo.isPrimary === true,
            );
            const primaryIndex = existingPhotos.some((photo: { isPrimary?: boolean }) => photo.isPrimary === true)
              ? -1
              : selectedPrimary >= 0
                ? selectedPrimary
                : body.photos.length === photosToCreate.length ? 0 : -1;
            await tx.photo.createMany({
              data: photosToCreate.map((photo: any, index: number) => ({
                locationId: location.id, // Link to user's specific location
                placeId: location.placeId,
                userId: user.id,
                imagekitFileId: photo.imagekitFileId,
                imagekitFilePath: photo.imagekitFilePath,
                originalFilename: photo.originalFilename,
                fileSize: photo.fileSize,
                mimeType: photo.mimeType,
                width: photo.width,
                height: photo.height,
                isPrimary: index === primaryIndex,
                caption: photo.caption
                  ? sanitizeUserInput(photo.caption)
                  : null,
                ...photoExifFromRecord(photo),
              })),
            });
          }
        }
      }

      // Fetch updated location with photos to return
      const finalLocation = await tx.location.findUnique({
        where: { id },
        include: {
          creator: {
            select: {
              id: true,
              username: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          lastModifier: {
            select: {
              id: true,
              username: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

      const photos = await tx.photo.findMany({
        where: { locationId: location.id },
        orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
      });
      const assessmentReads = siteAssessmentReadsEnabled();
      const siteAssessment = assessmentReads
        ? await tx.siteAssessment.findUnique({
            where: { locationId: location.id },
            select: siteAssessmentSelect,
          })
        : undefined;

      return {
        location: {
          ...finalLocation,
          ...(assessmentReads ? { siteAssessment } : {}),
          photos: photos.map(attachSignedPhotoUrls),
        },
        userSave,
      };
    });
    const response = apiResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    outcome = "success";
    return response;
  } catch (error: any) {
    if (error instanceof LocationDeletionPendingError) {
      return apiError(error.message, 409, "LOCATION_DELETION_PENDING");
    }
    if (error instanceof PhotoUploadUnavailableError) {
      return apiError(error.message, 409, "PHOTO_UPLOAD_UNAVAILABLE");
    }
    if (error instanceof LocationPhotoLimitError) {
      return apiError(error.message, 400, "PHOTO_LIMIT_EXCEEDED");
    }
    if (error instanceof VisibilityConflictError) {
      return apiError(error.message, 409, "VISIBILITY_CONFLICT");
    }
    if (error.message === "UNAUTHORIZED") {
      return apiError("Authentication required", 401, "UNAUTHORIZED");
    }
    outcome = "error";
    console.error("Error updating location:", error);
    return apiError("Failed to update location", 500, "UPDATE_ERROR");
  } finally {
    metric("location.combined_updates", 1, { outcome });
    metric("location.combined_update_duration_ms", performance.now() - startedAt, { outcome });
  }
}

/**
 * DELETE /api/locations/[id]
 * Remove location from user's saves (deletes UserSave only)
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (process.env.NODE_ENV !== "production") {
      console.log("\n========================================");
      console.log("🗑️  DELETE LOCATION - START");
      console.log("========================================");
    }

    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.SOCIAL,
      keyPrefix: "location-save-delete",
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    const { id: idParam } = await params;
    const id = parseInt(idParam);

    // This endpoint addresses the caller's UserSave, not the Location ID.
    const userSave = await prisma.userSave.findUnique({
      where: { id },
    });

    if (!userSave) {
      return apiError("Saved location not found", 404, "NOT_FOUND");
    }

    // Check ownership
    if (!canDeleteUserSave(user, userSave)) {
      return apiError("Permission denied", 403, "FORBIDDEN");
    }

    const deleted = await deleteSavedLocationWithMedia(id, userSave.locationId, user.id);

    if (process.env.NODE_ENV !== "production") {
      console.log("✅ DELETE LOCATION - COMPLETE");
    }

    return apiResponse({
      message: deleted.location
        ? "Location and all associated photos deleted successfully"
        : "Location removed from your saves",
      deleted: {
        userSave: true,
        ...deleted,
      },
    });
  } catch (error: unknown) {
    if (error instanceof LocationMediaDeletionError) {
      return apiError(error.message, error.status, error.code);
    }
    if (error instanceof PhotoUploadUnavailableError) {
      return apiError(error.message, 409, "PHOTO_UPLOAD_UNAVAILABLE");
    }
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";
    if (errorMessage === "UNAUTHORIZED") {
      console.log("❌ Unauthorized error");
      return apiError("Authentication required", 401, "UNAUTHORIZED");
    }
    console.error("\n❌ ERROR in DELETE handler:");
    console.error(error);
    console.log("\n========================================\n");
    return apiError("Failed to delete location", 500, "DELETE_ERROR");
  }
}
