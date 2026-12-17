import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { requireAuth, apiResponse, apiError } from "@/lib/api-middleware";
import {
  uploadToImageKit,
  getPhotoVariants,
  getSignedOriginalUrl,
  getSignedPhotoVariants,
  getSignedPhotoUrlExpiresAt,
} from "@/lib/storage";
import { scanFile } from "@/lib/virus-scan";
import {
  emptyPhotoExif,
  extractEmbeddedPhotoExif,
  mergePhotoExif,
  normalizeUploadMetadata,
  toUploadResponseMetadata,
  type UploadResponseMetadata,
} from "@/lib/photo-exif";
import {
  FILE_SIZE_LIMITS,
  FOLDER_PATHS,
  PHOTO_UPLOAD,
} from "@/lib/constants/upload";
import prisma from "@/lib/prisma";
import sharp from "sharp";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import {
  beginStagedPhotoUpload,
  completeStagedPhotoUpload,
} from "@/lib/staged-photo-uploads";

/**
 * POST /api/photos/upload
 * Unified secure photo upload endpoint for ALL photo types
 *
 * Body (FormData):
 * - photo: File (required)
 * - uploadType: 'location' | 'avatar' | 'banner' (required)
 * - metadata: JSON string (optional - for GPS/EXIF data)
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Authentication
    const authResult = await requireAuth(request);
    if (!authResult.authorized || !authResult.user) {
      return apiError("Authentication required", 401);
    }
    const user = authResult.user;

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PHOTO_UPLOAD,
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    // 2. Extract form data
    const formData = await request.formData();
    const file = formData.get("photo") as File;
    const uploadType = formData.get("uploadType") as string;
    const metadataJson = formData.get("metadata") as string | null;

    // 3. Validate required fields
    if (!file) {
      return apiError("No file provided", 400, "NO_FILE");
    }

    if (!uploadType || !["location", "avatar", "banner"].includes(uploadType)) {
      return apiError("Invalid uploadType", 400, "INVALID_TYPE");
    }

    // 4. Validate file type (server-side - can't be bypassed)
    // Allowed formats: JPEG, HEIC, TIFF
    const allowedMimeTypes = [
      "image/jpeg", // .jpg, .jpeg
      "image/heic", // .heic (Apple)
      "image/heif", // .heif (HEIC variant)
      "image/tiff", // .tif, .tiff
    ];

    // Also check file extension as fallback (case-insensitive)
    const allowedExtensions = [
      ".jpg",
      ".jpeg",
      ".JPG",
      ".JPEG",
      ".heic",
      ".HEIC",
      ".tif",
      ".tiff",
      ".TIF",
      ".TIFF",
    ];

    const fileExtension = file.name.substring(file.name.lastIndexOf("."));
    const isValidMimeType = allowedMimeTypes.includes(file.type.toLowerCase());
    const isValidExtension = allowedExtensions.includes(fileExtension);

    if (!isValidMimeType && !isValidExtension) {
      console.warn(
        `[Photo Upload] REJECTED: Invalid file type: ${file.type}, extension: ${fileExtension}`,
      );
      return apiError(
        "File must be JPEG, HEIC, or TIFF format",
        400,
        "INVALID_FILE_TYPE",
      );
    }

    // Log HEIC uploads for monitoring
    if (
      file.type.includes("heic") ||
      file.type.includes("heif") ||
      fileExtension.toLowerCase().includes("heic")
    ) {
      console.log(`[Photo Upload] HEIC format detected: ${file.name}`);
    }

    // 5. Validate file size based on type. Location photos are compressed by
    // clients first; the cap stays below Vercel's request body limit.
    const maxSize =
      uploadType === "location"
        ? PHOTO_UPLOAD.MAX_REQUEST_MB
        : uploadType === "banner"
          ? FILE_SIZE_LIMITS.BANNER
          : FILE_SIZE_LIMITS.AVATAR;

    const maxSizeBytes = maxSize * 1024 * 1024;

    if (file.size > maxSizeBytes) {
      console.warn(
        `[Photo Upload] REJECTED: File too large: ${(file.size / 1024 / 1024).toFixed(2)}MB (max ${maxSize}MB)`,
      );
      return apiError(
        `File size must be less than ${maxSize}MB`,
        413,
        "FILE_TOO_LARGE",
      );
    }

    // 6. Convert to buffer
    const buffer = Buffer.from(await file.arrayBuffer());
    console.log(
      `[Photo Upload] Processing ${file.name} (${(buffer.length / 1024).toFixed(2)} KB)`,
    );

    // 7. 🔐 VIRUS SCAN (CRITICAL SECURITY CHECK)
    console.log(`[Photo Upload] Scanning ${file.name} for viruses...`);
    const scanResult = await scanFile(buffer, file.name);

    if (scanResult.isInfected) {
      console.error(
        `[Photo Upload] Security scan blocked: ${file.name}`,
        scanResult.error || scanResult.viruses,
      );

      // Log security event
      await prisma.securityLog.create({
        data: {
          userId: user.id,
          eventType: "PHOTO_UPLOAD_BLOCKED",
          metadata: {
            viruses: scanResult.viruses,
            uploadType,
            filename: file.name,
          },
          ipAddress: request.headers.get("x-forwarded-for") || "unknown",
        },
      });

      return apiError(
        scanResult.error || "File failed security scan",
        400,
        "SECURITY_VIOLATION",
      );
    }

    if (scanResult.scannerAvailable) {
      console.log(`[Photo Upload] ✅ File clean: ${file.name}`);
    } else {
      console.warn(
        `[Photo Upload] Unscanned upload allowed: ${file.name} - scanner unavailable (fail-open mode)`,
      );
    }

    const embeddedMetadata =
      uploadType === "location"
        ? extractEmbeddedPhotoExif(buffer)
        : Promise.resolve(emptyPhotoExif());

    // Apply orientation before stripping embedded metadata, including GPS.
    let processedBuffer: Buffer;
    const finalMimeType = "image/jpeg";
    try {
      processedBuffer = await sharp(buffer)
        .rotate()
        .jpeg({ quality: 90 })
        .toBuffer();
    } catch (error) {
      console.error(`[Photo Upload] Conversion failed:`, error);
      return apiError(
        "Failed to process image format",
        500,
        "CONVERSION_ERROR",
      );
    }

    // Compress if needed to meet size targets
    const targetSize =
      uploadType === "location" ? 2 : uploadType === "banner" ? 2 : 1; // MB
    const currentSizeMB = processedBuffer.length / (1024 * 1024);

    if (currentSizeMB > targetSize) {
      console.log(
        `[Photo Upload] Compressing ${file.name} from ${currentSizeMB.toFixed(2)}MB to ${targetSize}MB...`,
      );
      try {
        // Get image metadata to preserve dimensions
        const metadata = await sharp(processedBuffer).metadata();
        const originalWidth = metadata.width;
        const originalHeight = metadata.height;

        console.log(
          `[Photo Upload] Original dimensions: ${originalWidth}x${originalHeight}`,
        );

        // Compress with adaptive quality
        let quality = 90;
        let compressed = processedBuffer;

        // Try compression at different quality levels
        while (quality >= 60 && compressed.length > targetSize * 1024 * 1024) {
          compressed = await sharp(processedBuffer)
            .resize(originalWidth, originalHeight, {
              // Preserve dimensions
              fit: "inside",
              withoutEnlargement: true,
            })
            .jpeg({ quality })
            .toBuffer();

          const compressedSizeMB = compressed.length / (1024 * 1024);
          console.log(
            `[Photo Upload] Quality ${quality}%: ${compressedSizeMB.toFixed(2)}MB`,
          );

          if (compressedSizeMB <= targetSize) {
            processedBuffer = compressed;
            console.log(
              `[Photo Upload] ✅ Compressed to ${compressedSizeMB.toFixed(2)}MB at ${quality}% quality`,
            );
            break;
          }

          quality -= 10;
        }

        // If still too large, reduce dimensions slightly
        if (processedBuffer.length > targetSize * 1024 * 1024) {
          const scaleFactor = 0.9;
          const newWidth = Math.round(originalWidth! * scaleFactor);
          const newHeight = Math.round(originalHeight! * scaleFactor);

          console.log(
            `[Photo Upload] Reducing dimensions to ${newWidth}x${newHeight}...`,
          );

          processedBuffer = await sharp(processedBuffer)
            .resize(newWidth, newHeight)
            .jpeg({ quality: 85 })
            .toBuffer();

          console.log(
            `[Photo Upload] ✅ Final size: ${(processedBuffer.length / 1024 / 1024).toFixed(2)}MB`,
          );
        }
      } catch (error) {
        console.error(`[Photo Upload] Compression failed:`, error);
        // Continue with uncompressed if compression fails (already converted to JPEG)
      }
    }

    // 9. Determine upload folder based on type
    let uploadFolder: string;
    let fileName: string;

    switch (uploadType) {
      case "avatar":
        uploadFolder = FOLDER_PATHS.userAvatars(user.id);
        fileName = `avatar-${randomUUID()}.jpg`;
        break;
      case "banner":
        uploadFolder = FOLDER_PATHS.userAvatars(user.id).replace(
          "/avatars",
          "/banners",
        );
        fileName = `banner-${randomUUID()}.jpg`;
        break;
      case "location":
      default:
        uploadFolder = FOLDER_PATHS.userPhotos(user.id);
        fileName = `photo-${randomUUID()}.jpg`;
    }

    // 10. Upload to ImageKit (with processed buffer)
    console.log(
      `[Photo Upload] Uploading to ImageKit: ${uploadFolder}/${fileName}`,
    );
    const staged = uploadType === "location"
      ? await beginStagedPhotoUpload(user.id, fileName)
      : null;
    const uploadResult = await uploadToImageKit({
      file: processedBuffer, // Use processed/compressed buffer
      fileName,
      folder: uploadFolder,
      tags: [uploadType, `user-${user.id}`],
    });

    if (!uploadResult.success || !uploadResult.url || !uploadResult.filePath || !uploadResult.fileId) {
      console.error(
        `[Photo Upload] ImageKit upload failed:`,
        uploadResult.error,
      );
      return apiError("Failed to upload to CDN", 500, "CDN_ERROR");
    }

    if (staged) {
      await completeStagedPhotoUpload(
        staged.id,
        uploadResult.fileId,
        uploadResult.filePath,
      );
    }

    console.log(
      `[Photo Upload] ✅ Upload successful: ${uploadResult.filePath}`,
    );

    // 11. Preserve EXIF as database fields: client values first, then values
    // read from the original file before it was stripped.
    let sanitizedMetadata: UploadResponseMetadata | null = null;

    if (uploadType === "location") {
      let clientMetadata = emptyPhotoExif();
      if (metadataJson) {
        try {
          clientMetadata = normalizeUploadMetadata(JSON.parse(metadataJson));
        } catch (error) {
          console.error(`[Photo Upload] Failed to parse metadata:`, error);
        }
      }
      sanitizedMetadata = toUploadResponseMetadata(
        mergePhotoExif(clientMetadata, await embeddedMetadata),
      );
    }

    // 12. Return upload result
    const signedSizes =
      uploadType === "location"
        ? getSignedPhotoVariants(uploadResult.filePath)
        : null;
    const response = {
      upload: {
        fileId: uploadResult.fileId,
        filePath: uploadResult.filePath,
        url:
          uploadType === "location"
            ? getSignedOriginalUrl(uploadResult.filePath)
            : uploadResult.url,
        thumbnailUrl: signedSizes?.thumbnail ?? uploadResult.thumbnailUrl,
        width: uploadResult.width,
        height: uploadResult.height,
      },
      // Pre-computed ImageKit variant URLs so clients (iOS, web) can use
      // the right size without building transform strings themselves.
      // Location-photo links expire; profile images remain public.
      sizes:
        uploadType === "location"
          ? signedSizes
          : getPhotoVariants(uploadResult.filePath),
      signedUrlExpiresAt: signedSizes
        ? getSignedPhotoUrlExpiresAt(signedSizes.gallery)
        : null,
      file: {
        originalFilename: file.name,
        size: processedBuffer.length, // Return processed size
        mimeType: finalMimeType, // Return final MIME type (always JPEG after processing)
      },
      metadata: sanitizedMetadata,
    };

    const apiResult = apiResponse(response, 201);
    apiResult.headers.set("Cache-Control", "private, no-store");
    return apiResult;
  } catch (error) {
    console.error("[Photo Upload] Unexpected error:", error);
    return apiError(
      "Upload failed",
      500,
      "UPLOAD_ERROR",
    );
  }
}
