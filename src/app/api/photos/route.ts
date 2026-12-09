import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { apiResponse, apiError, requireAuth } from "@/lib/api-middleware";
import { attachSignedPhotoUrls } from "@/lib/storage";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { photoExifFromRecord } from "@/lib/photo-exif";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import {
  assertLocationPhotoCapacity,
  LocationPhotoLimitError,
  LocationDeletionPendingError,
} from "@/lib/location-photo-limit";
import { associateStagedPhotos, PhotoUploadUnavailableError } from "@/lib/staged-photo-uploads";

/**
 * GET /api/photos?locationId=xxx
 * Get all photos for a specific user's location
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return apiError(
        authResult.error || "Authentication required",
        401,
        "UNAUTHORIZED",
      );
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      identity: `user:${user.id}`,
      keyPrefix: "photos-list",
    });
    if (limited) return limited;

    const searchParams = request.nextUrl.searchParams;
    const locationId = searchParams.get("locationId");

    if (!locationId) {
      return apiError("locationId is required", 400, "VALIDATION_ERROR");
    }

    // Verify this location belongs to the user
    const location = await prisma.location.findFirst({
      where: {
        id: parseInt(locationId),
        createdBy: user.id,
      },
    });

    if (!location) {
      return apiError("Location not found or access denied", 404, "NOT_FOUND");
    }

    // Fetch photos for this user's location
    const photos = await prisma.photo.findMany({
      where: { locationId: parseInt(locationId) },
      orderBy: [{ isPrimary: "desc" }, { uploadedAt: "desc" }],
    });

    const response = apiResponse({
      photos: photos.map(attachSignedPhotoUrls),
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error: any) {
    console.error("Error fetching photos:", error);
    return apiError("Failed to fetch photos", 500, "FETCH_ERROR");
  }
}

/**
 * POST /api/photos
 * Save photo metadata after ImageKit upload
 * Body: { locationId, placeId, imagekitFileId, imagekitFilePath, originalFilename, fileSize, mimeType, width, height, isPrimary?, caption? }
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return apiError(
        authResult.error || "Authentication required",
        401,
        "UNAUTHORIZED",
      );
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PHOTO_ASSOCIATION,
      identity: `user:${user.id}`,
      keyPrefix: "photo-record-create",
    });
    if (limited) return limited;

    const body = await request.json();

    const {
      locationId,
      placeId,
      imagekitFileId,
      imagekitFilePath,
      originalFilename,
      fileSize,
      mimeType,
      width,
      height,
      isPrimary,
      caption,
    } = body;

    // Validation
    if (!locationId || !placeId || !imagekitFileId || !imagekitFilePath) {
      return apiError(
        "Missing required fields: locationId, placeId, imagekitFileId, imagekitFilePath",
        400,
        "VALIDATION_ERROR",
      );
    }

    // Verify this location belongs to the user
    const location = await prisma.location.findFirst({
      where: {
        id: locationId,
        createdBy: user.id,
      },
    });

    if (!location) {
      return apiError("Location not found or access denied", 404, "NOT_FOUND");
    }

    if (
      !(await photoUploadsBelongToUser(
        [{ fileId: imagekitFileId, filePath: imagekitFilePath }],
        user.id,
      ))
    ) {
      return apiError("Uploaded photo is invalid", 400, "INVALID_PHOTO_UPLOAD");
    }

    // Create photo record linked to user's specific location
    const photo = await prisma.$transaction(async (tx) => {
      await assertLocationPhotoCapacity(tx, locationId, 1);
      await associateStagedPhotos(tx, [{ fileId: imagekitFileId, filePath: imagekitFilePath }], user.id);
      return tx.photo.create({
        data: {
          locationId,
          placeId,
          userId: user.id,
          imagekitFileId,
          imagekitFilePath,
          originalFilename,
          fileSize,
          mimeType,
          width,
          height,
          isPrimary: isPrimary || false,
          caption,
          ...photoExifFromRecord(body),
        },
      });
    });

    const response = apiResponse({ photo: attachSignedPhotoUrls(photo) }, 201);
    response.headers.set("Cache-Control", "private, no-store");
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
    console.error("Error saving photo:", error);
    return apiError("Failed to save photo", 500, "SAVE_ERROR");
  }
}
