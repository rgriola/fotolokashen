/**
 * Storage — public entry point.
 *
 * All app code should import from `@/lib/storage`, never from a vendor-specific
 * adapter file directly. Today this re-exports the ImageKit adapter; a future
 * vendor migration only needs to change what this file points to.
 */

export type {
  PhotoVariant,
  PhotoSizes,
  StorageAdapter,
  StorageUploadResult,
  StorageDeleteResult,
  StorageFileDetails,
} from "./types";

export {
  IMAGEKIT_URL_ENDPOINT,
  getImageKitFolder,
  getImageKitUrl,
  getPhotoUrl,
  getPhotoVariants,
  getSignedPhotoUrl,
  getSignedPhotoVariants,
  getSignedPhotoUrlExpiresAt,
  attachSignedPhotoUrls,
  PHOTO_URL_TTL_SECONDS,
  attachPhotoSizes,
  getSignedOriginalUrl,
  getOptimizedAvatarUrl,
  uploadToImageKit,
  deleteFromImageKit,
  deleteImageKitFolder,
  getStorageFileDetails,
  requestStoragePurge,
  getStoragePurgeStatus,
  imagekitAdapter,
} from "./imagekit-adapter";
