import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import { requireAuth, apiResponse, apiError, authErrorResponse } from "@/lib/api-middleware";
import {
  uploadToImageKit,
  getImageKitFolder,
  deleteFromImageKit,
  IMAGEKIT_URL_ENDPOINT,
} from "@/lib/storage";
import {
  relativeProfileImage,
  resolveProfileImage,
} from "@/lib/storage/profile-images";
import prisma from "@/lib/prisma";
import { FILE_SIZE_LIMITS } from "@/lib/constants/upload";
import { scanFile } from "@/lib/virus-scan";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

/**
 * POST /api/auth/banner
 * Upload user banner image
 */
export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.UPLOAD,
      keyPrefix: "banner-upload",
      identity: `user:${authResult.user.id}`,
    });
    if (limited) return limited;
    const contentType = request.headers.get("content-type");
    let bannerUrl: string;
    let fileId: string | undefined;

    // Handle ImageKit direct upload (JSON with bannerUrl)
    if (contentType?.includes("application/json")) {
      const body = await request.json();
      bannerUrl = body.bannerUrl;
      fileId = body.fileId;

      if (typeof bannerUrl !== "string" || !bannerUrl) {
        return apiError("No banner URL provided", 400, "NO_URL");
      }
    }
    // Handle traditional FormData upload
    else {
      const formData = await request.formData();
      const file = formData.get("banner") as File;

      if (!file) {
        return apiError("No file provided", 400, "NO_FILE");
      }

      // Validate file type
      if (!file.type.startsWith("image/")) {
        return apiError("File must be an image", 400, "INVALID_FILE_TYPE");
      }

      // Validate file size
      const maxSizeMB = FILE_SIZE_LIMITS.BANNER;
      if (file.size > maxSizeMB * 1024 * 1024) {
        return apiError(
          `File size must be less than ${maxSizeMB}MB`,
          400,
          "FILE_TOO_LARGE",
        );
      }

      // Convert file to buffer
      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);

      // Scan for viruses and malware
      const scanResult = await scanFile(buffer, file.name);
      if (scanResult.isInfected) {
        console.error(
          `[Banner API] Virus detected in ${file.name}:`,
          scanResult.viruses,
        );
        return apiError(
          scanResult.error || "File failed security scan",
          400,
          "SECURITY_VIOLATION",
        );
      }

      // Upload to ImageKit
      const uploadResult = await uploadToImageKit({
        file: buffer,
        fileName: `banner-${randomUUID()}`,
        folder: getImageKitFolder(`users/${authResult.user.id}/banners`),
        tags: ["banner", `user-${authResult.user.id}`],
      });

      if (
        !uploadResult.success ||
        !uploadResult.url ||
        !uploadResult.filePath
      ) {
        return apiError("Failed to upload image", 500, "UPLOAD_FAILED");
      }

      bannerUrl = uploadResult.filePath;
      fileId = uploadResult.fileId;
    }

    console.log("[Banner API] Saving banner to database:", {
      userId: authResult.user.id,
      bannerUrl,
      fileId,
    });

    // Get current banner to delete old one
    const currentUser = await prisma.user.findUnique({
      where: { id: authResult.user.id },
      select: {
        bannerImage: true,
        bannerFileId: true,
      },
    });

    // Delete old banner from ImageKit BEFORE saving new one
    if (currentUser?.bannerFileId) {
      console.log(
        "[Banner API] Deleting old banner:",
        currentUser.bannerFileId,
      );
      const deleteResult = await deleteFromImageKit(currentUser.bannerFileId);
      if (!deleteResult.success) {
        console.warn(
          "[Banner API] Failed to delete old banner:",
          deleteResult.error,
        );
        // Continue anyway - don't block the upload
      } else {
        console.log("[Banner API] Old banner deleted successfully");
      }
    }

    // Update user banner in database
    await prisma.user.update({
      where: { id: authResult.user.id },
      data: {
        bannerImage: relativeProfileImage(bannerUrl, IMAGEKIT_URL_ENDPOINT),
        bannerFileId: fileId,
      },
    });

    console.log("[Banner API] Banner saved successfully");

    outcome = "success";
    return apiResponse({
      success: true,
      message: "Banner uploaded successfully",
      bannerUrl: resolveProfileImage(bannerUrl, IMAGEKIT_URL_ENDPOINT),
    });
  } catch (error) {
    outcome = "error";
    console.error("Banner upload error:", error);
    return apiError("Failed to upload banner", 500, "SERVER_ERROR");
  } finally {
    metric("profile.image_updates", 1, { type: "banner", outcome });
    metric("profile.image_update_duration_ms", performance.now() - startedAt, {
      type: "banner",
      outcome,
    });
  }
}

/**
 * DELETE /api/auth/banner
 * Remove user banner image
 */
export async function DELETE(request: NextRequest) {
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    // Remove banner from database
    await prisma.user.update({
      where: { id: authResult.user.id },
      data: { bannerImage: null },
    });

    return apiResponse({
      success: true,
      message: "Banner removed successfully",
    });
  } catch (error: any) {
    console.error("Banner delete error:", error);
    return apiError("Failed to remove banner", 500, "SERVER_ERROR");
  }
}
