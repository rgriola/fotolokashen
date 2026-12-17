import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { deleteFromImageKit } from "@/lib/storage";
import { apiResponse, apiError, requireAuth, authErrorResponse } from "@/lib/api-middleware";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import { fencePhotoDeletion, lockPhotoFile } from "@/lib/staged-photo-uploads";
import { locationWriteMaintenanceResponse } from "@/lib/location-write-maintenance";

/**
 * DELETE /api/photos/[id]
 * Delete a photo from both ImageKit and database
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const maintenance = locationWriteMaintenanceResponse();
  if (maintenance) return maintenance;

  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.SOCIAL,
      identity: `user:${user.id}`,
      keyPrefix: "photo-delete",
    });
    if (limited) return limited;

    const { id } = await params;
    const photoId = parseInt(id);

    if (isNaN(photoId)) {
      return apiError("Invalid photo ID", 400, "VALIDATION_ERROR");
    }

    // Find the photo
    const photo = await prisma.photo.findUnique({
      where: { id: photoId },
    });

    if (!photo) {
      return apiError("Photo not found", 404, "NOT_FOUND");
    }

    // Check permissions - only the uploader can delete
    if (photo.userId !== user.id && !user.isAdmin) {
      return apiError(
        "You do not have permission to delete this photo",
        403,
        "FORBIDDEN",
      );
    }

    const existingFence = await prisma.stagedPhotoUpload.findUnique({
      where: { fileId: photo.imagekitFileId },
    });
    const verifiedRetry =
      existingFence?.status === "deleting" &&
      existingFence.userId === photo.userId &&
      existingFence.filePath === photo.imagekitFilePath;
    if (
      !photo.userId ||
      (!verifiedRetry &&
        !(await photoUploadsBelongToUser(
          [{ fileId: photo.imagekitFileId, filePath: photo.imagekitFilePath }],
          photo.userId,
        )))
    ) {
      return apiError(
        "Unable to verify photo ownership",
        409,
        "PHOTO_OWNERSHIP_UNVERIFIED",
      );
    }

    const shouldDeleteStorage = await prisma.$transaction(async (tx) => {
      await lockPhotoFile(tx, photo.imagekitFileId, photo.imagekitFilePath);
      const current = await tx.photo.findUnique({ where: { id: photoId } });
      if (
        !current ||
        current.userId !== photo.userId ||
        current.imagekitFileId !== photo.imagekitFileId ||
        current.imagekitFilePath !== photo.imagekitFilePath
      ) {
        throw new Error("Photo changed during deletion");
      }
      const fenced = await fencePhotoDeletion(
        tx,
        {
          fileId: photo.imagekitFileId,
          filePath: photo.imagekitFilePath,
          userId: photo.userId!,
        },
        photoId,
      );
      if (!fenced) await tx.photo.delete({ where: { id: photoId } });
      return fenced;
    });
    if (!shouldDeleteStorage) {
      return apiResponse({ message: "Photo deleted successfully" });
    }

    // The durable fence prevents a concurrent save from reusing this file.
    const deleteResult = await deleteFromImageKit(photo.imagekitFileId);
    if (!deleteResult.success) {
      await prisma.stagedPhotoUpload.updateMany({
        where: { fileId: photo.imagekitFileId, status: "deleting" },
        data: { lastError: "Explicit photo deletion failed; retry required" },
      });
      return apiError(
        "Storage deletion failed; retry photo deletion",
        503,
        "STORAGE_DELETE_FAILED",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.photo.deleteMany({
        where: {
          id: photoId,
          imagekitFileId: photo.imagekitFileId,
          userId: photo.userId,
        },
      });
      await tx.stagedPhotoUpload.updateMany({
        where: { fileId: photo.imagekitFileId, status: "deleting" },
        data: { status: "deleted", lastError: null },
      });
    });

    return apiResponse({ message: "Photo deleted successfully" });
  } catch (error: any) {
    console.error("Error deleting photo:", error);
    return apiError("Failed to delete photo", 500, "DELETE_ERROR");
  }
}
