import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import {
  apiResponse,
  apiError,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import { attachSignedPhotoUrls } from "@/lib/storage";
import { approvedFollowerLocationAccessEnabled, visibleLocationSaves } from "@/lib/location-visibility";
import { locationReadAccess } from "@/lib/location-read-access";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { photoExifFromRecord } from "@/lib/photo-exif";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import { associateStagedPhotos, PhotoUploadUnavailableError } from "@/lib/staged-photo-uploads";
import {
  assertLocationPhotoCapacity,
  LocationPhotoLimitError,
  LocationDeletionPendingError,
} from "@/lib/location-photo-limit";
import { PHOTO_LIMITS } from "@/lib/constants/upload";

/**
 * GET /api/locations/[id]/photos
 *
 * List all photos for a location with pagination
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // Require authentication
    const authResult = await requireAuth(request);
    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      identity: `user:${authResult.user.id}`,
    });
    if (limited) return limited;

    const { id } = await params;
    const locationId = parseInt(id);
    if (isNaN(locationId)) {
      return apiError("Invalid location ID", 400);
    }

    const location = await prisma.location.findFirst({
      where: {
        id: locationId,
        savedBy: { some: visibleLocationSaves(authResult.user.id) },
      },
    });

    if (!location) {
      return apiError("Location not found", 404);
    }

    if (approvedFollowerLocationAccessEnabled()) {
      const access = await locationReadAccess([location], authResult.user);
      if (!access.assessmentIds.has(location.id)) {
        return apiError("Location not found", 404);
      }
    }

    // Parse pagination parameters
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = Math.min(
      parseInt(
        searchParams.get("limit") ||
          String(PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION),
      ),
      100,
    );
    const skip = (page - 1) * limit;

    // Get total count
    const total = await prisma.photo.count({
      where: {
        locationId,
        imagekitFileId: { not: "" }, // Only confirmed uploads
      },
    });

    // Get photos
    const photos = await prisma.photo.findMany({
      where: {
        locationId,
        imagekitFileId: { not: "" }, // Only confirmed uploads
      },
      orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
      skip,
      take: limit,
      select: {
        id: true,
        imagekitFilePath: true,
        caption: true,
        width: true,
        height: true,
        uploadedAt: true,
        gpsLatitude: true,
        gpsLongitude: true,
        isPrimary: true,
        fileSize: true,
        mimeType: true,
      },
    });

    // Format photos with URLs
    const formattedPhotos = photos.map((photo) => ({
      ...attachSignedPhotoUrls(photo),
      uploadedAt: photo.uploadedAt.toISOString(),
    }));

    const totalPages = Math.ceil(total / limit);

    // Create response with headers
    const response = apiResponse({
      photos: formattedPhotos,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    });

    response.headers.set("Cache-Control", "private, no-store");

    // Add pagination headers
    response.headers.set("X-Total-Count", total.toString());
    response.headers.set("X-Page", page.toString());
    response.headers.set("X-Per-Page", limit.toString());
    response.headers.set("X-Total-Pages", totalPages.toString());

    return response;
  } catch (error) {
    console.error("List photos error:", error);
    return apiError("Failed to list photos", 500);
  }
}

/**
 * POST /api/locations/[id]/photos
 *
 * Add a photo to a location (after secure upload via /api/photos/upload)
 * Creates a Photo record linked to the location
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // Require authentication
    const authResult = await requireAuth(request);
    if (!authResult.authorized || !authResult.user) {
      return apiError("Authentication required", 401);
    }
    const user = authResult.user;

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PHOTO_ASSOCIATION,
      keyPrefix: "photo-record-create",
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    const { id } = await params;
    const locationId = parseInt(id);
    if (isNaN(locationId)) {
      return apiError("Invalid location ID", 400);
    }

    // Verify location exists
    const location = await prisma.location.findUnique({
      where: { id: locationId },
    });

    if (!location) {
      return apiError("Location not found", 404);
    }

    // Parse request body
    const body = await request.json();
    if (location.createdBy !== user.id && !user.isAdmin) {
      return apiError("Only the location owner can add photos", 403, "FORBIDDEN");
    }
    const { fileId, filePath, url, width, height, caption } = body;
    const exif = photoExifFromRecord(body);

    // Validate required fields
    if (!fileId || !filePath || !url) {
      return apiError("Missing required fields: fileId, filePath, url", 400);
    }

    if (!(await photoUploadsBelongToUser([{ fileId, filePath }], user.id))) {
      return apiError("Uploaded photo is invalid", 400, "INVALID_PHOTO_UPLOAD");
    }

    // Create photo record
    const photo = await prisma.$transaction(async (tx) => {
      await assertLocationPhotoCapacity(tx, locationId, 1);
      await associateStagedPhotos(tx, [{ fileId, filePath }], user.id);
      return tx.photo.create({
        data: {
          locationId,
          placeId: location.placeId,
          userId: user.id,
          imagekitFileId: fileId,
          imagekitFilePath: filePath,
          originalFilename: filePath.split("/").pop() || "photo.jpg",
          width,
          height,
          ...exif,
          caption,
          uploadSource: "mobile",
        },
      });
    });

    // Format response
    const formattedPhoto = attachSignedPhotoUrls({
      id: photo.id,
      imagekitFilePath: photo.imagekitFilePath,
      caption: photo.caption,
      width: photo.width,
      height: photo.height,
      uploadedAt: photo.uploadedAt,
      gpsLatitude: photo.gpsLatitude,
      gpsLongitude: photo.gpsLongitude,
      isPrimary: photo.isPrimary,
      fileSize: photo.fileSize,
      mimeType: photo.mimeType,
    });

    const response = apiResponse(formattedPhoto, 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof LocationDeletionPendingError) {
      return apiError(error.message, 409, "LOCATION_DELETION_PENDING");
    }
    if (error instanceof PhotoUploadUnavailableError) {
      return apiError(error.message, 409, "PHOTO_UPLOAD_UNAVAILABLE");
    }
    if (error instanceof LocationPhotoLimitError) {
      return apiError(error.message, 400, "PHOTO_LIMIT_EXCEEDED");
    }
    console.error("Create photo error:", error);
    return apiError("Failed to create photo", 500);
  }
}
