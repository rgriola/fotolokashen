import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { apiResponse, apiError, requireAuth } from "@/lib/api-middleware";
import {
  deleteFromImageKit,
  getSignedOriginalUrl,
  getStorageFileDetails,
} from "@/lib/storage";
import { FILE_SIZE_LIMITS, FOLDER_PATHS } from "@/lib/constants/upload";
import { scanFile } from "@/lib/virus-scan";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { lockLocationForPhotoWrite, LocationDeletionPendingError } from "@/lib/location-photo-limit";
import {
  associateStagedPhotos,
  fencePhotoDeletion,
  PhotoUploadUnavailableError,
} from "@/lib/staged-photo-uploads";

function isUploaderPhotoPath(filePath: string, userId: number): boolean {
  const folder = `${FOLDER_PATHS.userPhotos(userId)}/`;
  if (!filePath.startsWith(folder)) return false;
  const uploadedName = filePath.slice(folder.length);
  return (
    uploadedName !== "." &&
    uploadedName !== ".." &&
    /^[A-Za-z0-9._-]+$/.test(uploadedName)
  );
}

async function readFileForScan(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  const length = response.headers.get("content-length");
  if (length && Number(length) > maxBytes) {
    throw new Error("Uploaded file exceeds the size limit");
  }
  if (!response.body) throw new Error("Uploaded file has no response body");

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Uploaded file exceeds the size limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw new Error("Uploaded file is empty");
  return Buffer.concat(chunks, total);
}

/**
 * POST /api/locations/[id]/photos/[photoId]/confirm
 *
 * Finish an in-flight legacy upload using verified storage metadata.
 * New direct-upload credentials are no longer issued.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; photoId: string }> },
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
      identity: `user:${authResult.user.id}`,
    });
    if (limited) return limited;

    const { id, photoId: photoIdParam } = await params;
    const locationId = parseInt(id);
    const photoId = parseInt(photoIdParam);

    if (isNaN(locationId) || isNaN(photoId)) {
      return apiError("Invalid location or photo ID", 400);
    }

    // Parse request body
    const body = await request.json();
    const { imagekitFileId, imagekitUrl } = body;

    if (
      typeof imagekitFileId !== "string" ||
      !imagekitFileId ||
      typeof imagekitUrl !== "string" ||
      !imagekitUrl
    ) {
      return apiError(
        "Missing required fields: imagekitFileId, imagekitUrl",
        400,
      );
    }

    // Find photo record
    const photo = await prisma.photo.findUnique({
      where: { id: photoId },
    });

    if (!photo) {
      return apiError("Photo not found", 404);
    }

    // Verify photo belongs to this location
    if (photo.locationId !== locationId) {
      return apiError("Photo does not belong to this location", 400);
    }

    // Verify photo belongs to authenticated user
    if (photo.userId !== authResult.user.id) {
      return apiError("Unauthorized", 403);
    }

    // Verify photo hasn't already been confirmed
    if (photo.imagekitFileId) {
      return apiError("Photo already confirmed", 400);
    }

    const storedFile = await getStorageFileDetails(imagekitFileId);
    if (
      !storedFile ||
      storedFile.fileId !== imagekitFileId ||
      storedFile.fileType !== "image" ||
      !isUploaderPhotoPath(storedFile.filePath, authResult.user.id)
    ) {
      return apiError("Uploaded file does not belong to this uploader", 400);
    }

    const maxBytes = FILE_SIZE_LIMITS.PHOTO * 1024 * 1024;
    if (storedFile.size > maxBytes) {
      return apiError("Uploaded file exceeds the size limit", 413);
    }

    // ── Virus scan ────────────────────────────────────────────────────────
    // The client URL is never fetched; the stored path is verified above.
    const imagekitFilePath = storedFile.filePath;
    const signedUrl = getSignedOriginalUrl(imagekitFilePath);
    const fileName =
      imagekitFilePath.split("/").filter(Boolean).pop() ?? "uploaded-file";

    let fileBuffer: Buffer;
    try {
      const fileResponse = await fetch(signedUrl, {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!fileResponse.ok) {
        throw new Error(`Storage returned HTTP ${fileResponse.status}`);
      }
      fileBuffer = await readFileForScan(fileResponse, maxBytes);
    } catch (fetchError) {
      console.error("[Confirm Upload] Fetch error during scan:", fetchError);
      return apiError("Failed to verify uploaded file", 500);
    }

    const scanResult = await scanFile(fileBuffer, fileName);

    if (scanResult.isInfected) {
      console.error(
        `[Confirm Upload] 🚨 INFECTED file detected: ${fileName}`,
        scanResult.viruses,
      );

      await prisma.$transaction(async (tx) => {
        await lockLocationForPhotoWrite(tx, locationId);
        const fenced = await fencePhotoDeletion(tx, {
          fileId: imagekitFileId,
          filePath: imagekitFilePath,
          userId: user.id,
        });
        if (!fenced) throw new PhotoUploadUnavailableError();
        const result = await tx.photo.deleteMany({
          where: {
            id: photoId,
            imagekitFileId: "",
            userId: user.id,
            locationId,
          },
        });
        if (result.count !== 1) throw new PhotoUploadUnavailableError();
      });
      const deletion = await deleteFromImageKit(imagekitFileId);
      if (deletion.success) {
        await prisma.stagedPhotoUpload.updateMany({
          where: { fileId: imagekitFileId, status: "deleting" },
          data: { status: "deleted", lastError: null },
        });
      }

      // Audit trail
      await prisma.securityLog.create({
        data: {
          userId: authResult.user.id,
          eventType: "PHOTO_UPLOAD_BLOCKED",
          metadata: {
            viruses: scanResult.viruses,
            filename: fileName,
            directUpload: true,
            locationId,
            photoId,
            imagekitFileId,
            storageDeleted: deletion.success,
          },
          ipAddress: request.headers.get("x-forwarded-for") ?? "unknown",
        },
      });

      if (!deletion.success) {
        console.error("[Confirm Upload] Failed to delete blocked upload", {
          photoId,
        });
        return apiError(
          "Failed to remove blocked upload",
          500,
          "CLEANUP_ERROR",
        );
      }

      return apiError(
        scanResult.error ?? "File failed security scan",
        400,
        "SECURITY_VIOLATION",
      );
    }

    console.log(`[Confirm Upload] ✅ File clean: ${fileName}`);
    // ─────────────────────────────────────────────────────────────────────

    // Update photo record with ImageKit details
    await prisma.$transaction(async (tx) => {
      await lockLocationForPhotoWrite(tx, locationId);
      await associateStagedPhotos(
        tx,
        [{ fileId: imagekitFileId, filePath: imagekitFilePath }],
        user.id,
      );
      const result = await tx.photo.updateMany({
        where: {
          id: photoId,
          imagekitFileId: "",
          userId: user.id,
          locationId,
        },
        data: { imagekitFileId, imagekitFilePath },
      });
      if (result.count !== 1) throw new PhotoUploadUnavailableError();
    });

    // Return success with photo details
    const response = apiResponse({
      success: true,
      photo: {
        id: photo.id,
        imagekitFilePath,
        url: signedUrl,
        uploadedAt: photo.uploadedAt.toISOString(),
      },
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof LocationDeletionPendingError) {
      return apiError(error.message, 409, "LOCATION_DELETION_PENDING");
    }
    if (error instanceof PhotoUploadUnavailableError) {
      return apiError(error.message, 409, "PHOTO_UPLOAD_UNAVAILABLE");
    }
    console.error("Confirm upload error:", error);
    return apiError("Failed to confirm upload", 500);
  }
}
