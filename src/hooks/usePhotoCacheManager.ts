/**
 * Photo Cache Manager Hook
 *
 * Manages photos in browser cache before uploading to ImageKit
 * Uploads cached photos when the user saves and reuses successful uploads on retry.
 */

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import { useAuth } from "@/lib/auth-context";
import type {
  CachedPhoto,
  UploadedPhotoData,
  PhotoCacheManagerResult,
} from "@/types/photo-cache";
import { FILE_SIZE_LIMITS, PHOTO_LIMITS } from "@/lib/constants/upload";
import { needsConversion, convertToJpeg } from "@/lib/image-converter";
import { photoExifFromUploadMetadata } from "@/lib/photo-exif-payload";
import { extractPhotoGPS, type PhotoMetadata } from "@/lib/photo-utils";
import {
  PhotoUploadError,
  buildUploadMetadata,
  compressPhotoForUpload,
  photoUploadErrorFromResponse,
} from "@/lib/photo-upload-client";
import { uploadCachedPhotos } from "@/lib/resumable-photo-upload";

interface UsePhotoCacheManagerOptions {
  maxPhotos?: number;
  maxFileSize?: number; // in MB
}

export function usePhotoCacheManager(
  options: UsePhotoCacheManagerOptions = {},
): PhotoCacheManagerResult {
  const { user } = useAuth();
  const {
    maxPhotos = PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION,
    maxFileSize = FILE_SIZE_LIMITS.PHOTO,
  } = options;

  const [cachedPhotos, setCachedPhotos] = useState<CachedPhoto[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const completedUploadsRef = useRef(new Map<string, UploadedPhotoData>());
  const uploadInProgressRef = useRef(false);

  // Debug: Log every time cachedPhotos changes
  useEffect(() => {
    console.log(
      "[PhotoCacheManager Hook] cachedPhotos state changed:",
      cachedPhotos.length,
      cachedPhotos,
    );
  }, [cachedPhotos]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    const objectUrls = objectUrlsRef.current;
    return () => {
      objectUrls.forEach((url) => {
        URL.revokeObjectURL(url);
      });
      objectUrls.clear();
    };
  }, []);

  /**
   * Validate photo file before adding to cache
   */
  const validatePhoto = useCallback(
    (file: File): string | null => {
      // Check file type
      if (!file.type.startsWith("image/")) {
        return "File must be an image";
      }

      // Check file size
      const maxBytes = maxFileSize * 1024 * 1024;
      if (file.size > maxBytes) {
        return `File size must be less than ${maxFileSize}MB`;
      }

      // Check if we've reached max photos
      if (cachedPhotos.length >= maxPhotos) {
        return `Maximum ${maxPhotos} photos allowed`;
      }

      return null;
    },
    [cachedPhotos.length, maxFileSize, maxPhotos],
  );

  /**
   * Load image and get dimensions
   * For browser-incompatible formats (HEIC, TIFF), returns placeholder dimensions
   */
  const getImageDimensions = useCallback(
    (file: File): Promise<{ width: number; height: number }> => {
      return new Promise((resolve, reject) => {
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);

        img.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve({ width: img.width, height: img.height });
        };

        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);

          // For formats browser can't preview (HEIC, TIFF, etc.), use placeholder dimensions
          // Actual dimensions will be determined server-side during upload/conversion
          console.log(
            "[PhotoCache] Browser cannot preview this format, using placeholder dimensions",
          );
          resolve({ width: 1920, height: 1080 }); // Placeholder - server will provide real dimensions
        };

        img.src = objectUrl;
      });
    },
    [],
  );

  /**
   * Add photo to cache. EXIF is read from the original file (or taken from
   * `options.metadata` when the caller already extracted it) because
   * conversion and compression drop embedded metadata.
   */
  const addPhoto = useCallback(
    async (
      file: File,
      options?: { metadata?: PhotoMetadata },
    ): Promise<void> => {
      console.log("[PhotoCache] addPhoto called with file:", file.name);
      console.log(
        "[PhotoCache] File size:",
        file.size,
        "bytes (",
        (file.size / 1024 / 1024).toFixed(2),
        "MB)",
      );
      console.log("[PhotoCache] File type:", file.type);
      console.log("[PhotoCache] Max file size:", maxFileSize, "MB");

      // Validate file type
      if (!file.type.startsWith("image/")) {
        console.log("[PhotoCache] REJECTED: Not an image");
        toast.error(TOAST.PHOTO.NOT_IMAGE);
        return;
      }

      // Validate file size
      const maxBytes = maxFileSize * 1024 * 1024;
      console.log("[PhotoCache] Max bytes:", maxBytes);
      if (file.size > maxBytes) {
        console.log("[PhotoCache] REJECTED: File too large");
        toast.error(TOAST.PHOTO.SIZE_EXCEEDED(maxFileSize));
        return;
      }

      console.log("[PhotoCache] Validation passed, proceeding with upload...");

      try {
        const exif = options?.metadata ?? (await extractPhotoGPS(file));

        // Convert HEIC/TIFF to JPEG if needed (for browser preview)
        let fileToCache = file;
        const originalFilename = file.name;

        if (needsConversion(file)) {
          console.log(
            "[PhotoCache] 🔄 Converting",
            file.type,
            "to JPEG for preview...",
          );
          toast.info(TOAST.PHOTO.CONVERTING(file.name));

          try {
            const convertedBlob = await convertToJpeg(file);

            // Create new File from converted Blob with .jpg extension
            const newFilename = originalFilename.replace(
              /\.(heic|heif|tif|tiff)$/i,
              ".jpg",
            );
            fileToCache = new File([convertedBlob], newFilename, {
              type: "image/jpeg",
            });

            console.log("[PhotoCache] ✅ Conversion successful:", newFilename);
            console.log(
              "[PhotoCache] Original size:",
              (file.size / 1024 / 1024).toFixed(2),
              "MB",
            );
            console.log(
              "[PhotoCache] Converted size:",
              (fileToCache.size / 1024 / 1024).toFixed(2),
              "MB",
            );
          } catch (conversionError) {
            console.error(
              "[PhotoCache] ❌ Conversion failed:",
              conversionError,
            );
            toast.error(TOAST.PHOTO.CONVERSION_FAILED);
            return;
          }
        }

        // Resize/compress to the shared upload targets (matches iOS)
        fileToCache = await compressPhotoForUpload(fileToCache);

        // Get dimensions from the file to cache (converted or original)
        const { width, height } = await getImageDimensions(fileToCache);
        console.log("[PhotoCache] Got dimensions:", width, "x", height);

        // Create preview URL from converted file (browsers can display JPEG)
        const preview = URL.createObjectURL(fileToCache);
        objectUrlsRef.current.add(preview);
        console.log("[PhotoCache] Created preview URL:", preview);

        // Create cached photo with converted file
        const cachedPhoto: CachedPhoto = {
          id: `cached-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          file: fileToCache, // Use converted file (JPEG) for upload
          preview,
          originalFilename, // Keep original filename for display
          fileSize: fileToCache.size, // Use converted file size
          mimeType: fileToCache.type, // Will be 'image/jpeg' if converted
          width,
          height,
          isPrimary: false, // Will be set in the updater function
          uploading: false,
          uploadProgress: 0,
          uploadMetadata: buildUploadMetadata(exif),
        };

        console.log("[PhotoCache] About to call setCachedPhotos...");

        // Use functional update to avoid stale closure issues
        setCachedPhotos((prev) => {
          console.log(
            "[PhotoCache] setCachedPhotos updater - prev.length:",
            prev.length,
          );
          const updated = [
            ...prev,
            { ...cachedPhoto, isPrimary: prev.length === 0 },
          ];
          console.log(
            "[PhotoCache] setCachedPhotos updater - new length:",
            updated.length,
          );
          return updated;
        });

        console.log(
          "[PhotoCache] setCachedPhotos called, photo added:",
          cachedPhoto.id,
        );
      } catch (error) {
        console.error("[PhotoCache] Failed to add photo:", error);
        toast.error(
          error instanceof PhotoUploadError
            ? error.message
            : TOAST.PHOTO.PROCESS_FAILED,
        );
      }
    },
    [maxFileSize, getImageDimensions],
  );

  /**
   * Remove photo from cache
   */
  const removePhoto = useCallback((id: string): void => {
    completedUploadsRef.current.delete(id);
    setCachedPhotos((prev) => {
      const photoToRemove = prev.find((p) => p.id === id);
      if (photoToRemove) {
        // Revoke object URL
        URL.revokeObjectURL(photoToRemove.preview);
        objectUrlsRef.current.delete(photoToRemove.preview);
        console.log("[PhotoCache] Removed photo from cache:", id);
      }

      const remaining = prev.filter((p) => p.id !== id);

      // If we removed the primary photo, make the first remaining photo primary
      if (photoToRemove?.isPrimary && remaining.length > 0) {
        remaining[0].isPrimary = true;
      }

      return remaining;
    });
  }, []);

  /**
   * Update photo caption
   */
  const updateCaption = useCallback((id: string, caption: string): void => {
    setCachedPhotos((prev) =>
      prev.map((photo) => (photo.id === id ? { ...photo, caption } : photo)),
    );
  }, []);

  /**
   * Set photo as primary
   */
  const setPrimary = useCallback((id: string): void => {
    setCachedPhotos((prev) =>
      prev.map((photo) => ({
        ...photo,
        isPrimary: photo.id === id,
      })),
    );
  }, []);

  /**
   * Upload single photo via secure server endpoint
   * Server handles: virus scan, format conversion, compression, CDN upload
   */
  const uploadPhotoSecurely = useCallback(
    async (cachedPhoto: CachedPhoto): Promise<UploadedPhotoData> => {
      const { file, originalFilename, uploadMetadata } = cachedPhoto;

      // Prepare form data for secure upload endpoint
      const formData = new FormData();
      formData.append("photo", file);
      formData.append("uploadType", "location"); // All cached photos are for locations
      if (uploadMetadata) {
        formData.append("metadata", JSON.stringify(uploadMetadata));
      }

      console.log("[PhotoCache] Uploading via secure endpoint...");

      // Upload via secure endpoint (includes virus scan, format validation, compression)
      const response = await fetch("/api/photos/upload", {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      if (!response.ok) {
        const uploadError = await photoUploadErrorFromResponse(response);
        console.error("[PhotoCache] Secure upload failed:", uploadError);
        throw uploadError;
      }

      const uploadData = await response.json();

      console.log(
        "[PhotoCache] Upload successful:",
        uploadData.upload.filePath,
      );

      return {
        imagekitFileId: uploadData.upload.fileId,
        imagekitFilePath: uploadData.upload.filePath,
        originalFilename,
        fileSize: uploadData.file.size,
        mimeType: uploadData.file.mimeType,
        width: uploadData.upload.width,
        height: uploadData.upload.height,
        url: uploadData.upload.url,
        isPrimary: cachedPhoto.isPrimary,
        caption: cachedPhoto.caption,
        ...photoExifFromUploadMetadata(uploadData.metadata),
      };
    },
    [],
  );

  /**
   * Upload all cached photos to ImageKit
   */
  const uploadAllToImageKit = useCallback(async (): Promise<
    UploadedPhotoData[]
  > => {
    if (cachedPhotos.length === 0) {
      return [];
    }

    if (uploadInProgressRef.current) {
      throw new Error("Photo upload is already in progress.");
    }
    uploadInProgressRef.current = true;
    setIsUploading(true);

    try {
      console.log(
        "[PhotoCache] Starting upload of",
        cachedPhotos.length,
        "photos...",
      );

      return await uploadCachedPhotos(
        cachedPhotos,
        completedUploadsRef.current,
        uploadPhotoSecurely,
        {
          started: (cachedPhoto) => {
            setCachedPhotos((prev) =>
              prev.map((p) =>
                p.id === cachedPhoto.id
                  ? {
                      ...p,
                      uploading: true,
                      uploadProgress: 0,
                      error: undefined,
                    }
                  : p,
              ),
            );
          },
          succeeded: (cachedPhoto, uploadedPhoto) => {
            setCachedPhotos((prev) =>
              prev.map((p) =>
                p.id === cachedPhoto.id
                  ? {
                      ...p,
                      uploading: false,
                      uploadProgress: 100,
                      imagekitFileId: uploadedPhoto.imagekitFileId,
                      imagekitFilePath: uploadedPhoto.imagekitFilePath,
                      url: uploadedPhoto.url,
                    }
                  : p,
              ),
            );
          },
          failed: (cachedPhoto, error) => {
            console.error(
              "[PhotoCache] Failed to upload photo:",
              cachedPhoto.id,
              error,
            );

            setCachedPhotos((prev) =>
              prev.map((p) =>
                p.id === cachedPhoto.id
                  ? {
                      ...p,
                      uploading: false,
                      error:
                        error instanceof Error
                          ? error.message
                          : "Upload failed",
                    }
                  : p,
              ),
            );
          },
        },
      );
    } catch (error) {
      // Callers own the user-facing toast so only one error is shown.
      console.error("[PhotoCache] Upload failed:", error);
      throw error;
    } finally {
      uploadInProgressRef.current = false;
      setIsUploading(false);
    }
  }, [cachedPhotos, uploadPhotoSecurely]);

  /**
   * Clear all cached photos
   */
  const clearCache = useCallback((): void => {
    console.log("[PhotoCache] Clearing cache, photos:", cachedPhotos.length);
    completedUploadsRef.current.clear();

    // Revoke all object URLs
    cachedPhotos.forEach((photo) => {
      URL.revokeObjectURL(photo.preview);
      objectUrlsRef.current.delete(photo.preview);
    });

    setCachedPhotos([]);
  }, [cachedPhotos]);

  // Memoize the return object so it only changes when cachedPhotos or isUploading changes
  return useMemo(
    () => ({
      cachedPhotos,
      addPhoto,
      removePhoto,
      updateCaption,
      setPrimary,
      uploadAllToImageKit,
      clearCache,
      isUploading,
      hasPhotos: cachedPhotos.length > 0,
    }),
    [
      cachedPhotos,
      addPhoto,
      removePhoto,
      updateCaption,
      setPrimary,
      uploadAllToImageKit,
      clearCache,
      isUploading,
    ],
  );
}
