/**
 * ImageKit Storage Adapter
 *
 * Concrete implementation of `StorageAdapter` (see ./types) backed by ImageKit.
 * This is the ONLY file in the codebase that should import the `imagekit` SDK
 * or know about ImageKit-specific transform syntax. Everything else should
 * import from `@/lib/storage` (see ./index.ts).
 */

import type {
  PhotoVariant,
  PhotoSizes,
  StorageAdapter,
  StorageUploadResult,
  StorageDeleteResult,
  SignedUploadParams,
  StorageAuthParams,
} from "./types";

// ImageKit URL Endpoint - reads from environment variable
// Server-side: IMAGEKIT_URL_ENDPOINT (server-only operations)
// Client-side: Falls back to hardcoded value (since CDN URL is not sensitive)
export const IMAGEKIT_URL_ENDPOINT =
  process.env.IMAGEKIT_URL_ENDPOINT || // Server-side (from Vercel)
  "https://ik.imagekit.io/rgriola"; // Client-side fallback (safe to hardcode)

// Validate at module load
if (!IMAGEKIT_URL_ENDPOINT) {
  console.error("❌ CRITICAL: ImageKit URL endpoint not configured!");
  console.error("This should never happen - hardcoded fallback should work");
}

// Environment-based folder prefix
const ENV_FOLDER =
  process.env.NODE_ENV === "production" ? "/production" : "/development";

/**
 * Get ImageKit folder path with environment prefix
 * @param path - Path relative to environment (e.g., 'users/123/avatars')
 * @returns Full folder path with environment prefix
 */
export function getImageKitFolder(path: string): string {
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;
  return `${ENV_FOLDER}/${cleanPath}`;
}

/**
 * Constructs full ImageKit URL from file path
 * This is CLIENT-SAFE - no SDK initialization required
 * @param filePath - ImageKit file path (e.g., /development/locations/abc/photo.jpg)
 * @param transformations - Optional ImageKit transformations (e.g., 'w-400,h-300,c-at_max')
 * @returns Full ImageKit URL with optional transformations
 */
export function getImageKitUrl(
  filePath: string,
  transformations?: string,
): string {
  if (!IMAGEKIT_URL_ENDPOINT) {
    console.warn(
      "ImageKit URL endpoint not configured, photo URLs will be broken",
    );
    return "";
  }

  // Remove leading slash if present (ImageKit paths start with /)
  const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
  const baseUrl = `${IMAGEKIT_URL_ENDPOINT}${cleanPath}`;

  // Add transformations if provided
  if (transformations) {
    return `${baseUrl}?tr=${transformations}`;
  }

  return baseUrl;
}

const PHOTO_TRANSFORMS: Record<PhotoVariant, string> = {
  thumbnail: "w-200,h-200,c-at_max,fo-auto,q-80", // Thumbnail strips, list items
  card: "w-400,h-300,c-at_max,fo-auto,q-80", // Location cards, grid cells
  gallery: "w-1200,h-800,c-at_max,fo-auto,q-85", // Main gallery display
  full: "w-1600,fo-auto,q-90", // Lightbox / full screen
  og: "w-1200,h-630,c-at_max,fo-auto,q-80", // Open Graph / social share
};

/**
 * Get an optimized photo URL with predefined size variant.
 * This is the preferred way to load photos — ensures consistent sizing,
 * WebP auto-format, and quality optimization across all components.
 *
 * @param filePath - ImageKit file path (e.g., /production/locations/123/photo.jpg)
 * @param variant - Size preset: 'thumbnail' | 'card' | 'gallery' | 'full' | 'og'
 * @returns Full ImageKit URL with transforms applied
 */
export function getPhotoUrl(
  filePath: string,
  variant: PhotoVariant = "gallery",
): string {
  return getImageKitUrl(filePath, PHOTO_TRANSFORMS[variant]);
}

/**
 * Generate a time-limited ImageKit URL for a share-page photo.
 * SERVER-SIDE ONLY. The ImageKit endpoint must enforce signed requests for
 * the signature to prevent an unsigned URL from bypassing the expiry.
 */
export function getSignedPhotoUrl(
  filePath: string,
  expireSeconds = 60 * 60,
): string {
  if (!process.env.IMAGEKIT_PRIVATE_KEY) {
    throw new Error("ImageKit private key is required to sign photo URLs");
  }
  const imagekit = getImageKitInstance();
  return imagekit.url({
    path: filePath.startsWith("/") ? filePath : `/${filePath}`,
    transformation: [
      { width: 1200, height: 800, crop: "at_max", quality: 85 },
    ],
    signed: true,
    expireSeconds,
  });
}

/**
 * Build all photo size variants for a given ImageKit file path.
 * Returns null when filePath is empty/missing so callers can omit the
 * `sizes` field cleanly.
 */
export function getPhotoVariants(
  filePath: string | null | undefined,
): PhotoSizes | null {
  if (!filePath) return null;
  return {
    thumbnail: getPhotoUrl(filePath, "thumbnail"),
    card: getPhotoUrl(filePath, "card"),
    gallery: getPhotoUrl(filePath, "gallery"),
    full: getPhotoUrl(filePath, "full"),
    og: getPhotoUrl(filePath, "og"),
  };
}

/**
 * Attach a `sizes` object (PhotoSizes) to a photo-shaped record.
 * Additive serializer: returns the original photo plus a `sizes` field
 * derived from `imagekitFilePath`. Existing fields are preserved exactly
 * so this is safe to drop into any Photo response.
 */
export function attachPhotoSizes<
  T extends { imagekitFilePath?: string | null },
>(photo: T): T & { sizes: PhotoSizes | null } {
  return {
    ...photo,
    sizes: getPhotoVariants(photo.imagekitFilePath),
  };
}

/**
 * Optimize avatar URL with ImageKit transformations
 * This is CLIENT-SAFE - just URL manipulation
 * @param url - Full ImageKit URL
 * @param size - Desired size in pixels (32, 64, 128, or 256)
 * @returns Optimized ImageKit URL with transformations
 */
export function getOptimizedAvatarUrl(
  url: string | null | undefined,
  size: 32 | 64 | 128 | 256 = 128,
): string | null {
  if (!url) return null;

  // ImageKit transformation parameters:
  // w-X,h-X = width and height
  // c-at_max = maintain aspect ratio, fit within bounds
  // fo-auto = auto format (WebP for modern browsers, fallback for others)
  // q-80 = 80% quality (excellent balance of quality vs size)
  return `${url}?tr=w-${size},h-${size},c-at_max,fo-auto,q-80`;
}

/**
 * Get ImageKit instance for SERVER-SIDE operations only
 * This lazy-loads the SDK to avoid client-side issues
 */
function getImageKitInstance() {
  // Dynamic import to ensure this only runs on server
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImageKit = require("imagekit");

  return new ImageKit({
    publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY || "",
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY || "",
    urlEndpoint: IMAGEKIT_URL_ENDPOINT,
  });
}

/**
 * Upload file to ImageKit
 * SERVER-SIDE ONLY
 */
export async function uploadToImageKit({
  file,
  fileName,
  folder = "/",
  tags = [],
}: {
  file: Buffer | string;
  fileName: string;
  folder?: string;
  tags?: string[];
}): Promise<StorageUploadResult> {
  try {
    const imagekit = getImageKitInstance();

    const result = await imagekit.upload({
      file,
      fileName,
      folder,
      tags,
      useUniqueFileName: true,
    });

    return {
      success: true,
      url: result.url,
      fileId: result.fileId,
      filePath: result.filePath,
      thumbnailUrl: result.thumbnailUrl,
      width: result.width,
      height: result.height,
    };
  } catch (error: unknown) {
    console.error("ImageKit upload error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Upload failed",
    };
  }
}

/**
 * Delete file from ImageKit
 * SERVER-SIDE ONLY
 */
export async function deleteFromImageKit(
  fileId: string,
): Promise<StorageDeleteResult> {
  try {
    const imagekit = getImageKitInstance();
    await imagekit.deleteFile(fileId);
    return { success: true };
  } catch (error: unknown) {
    if (isStorageNotFound(error)) return { success: true };
    console.error("ImageKit delete error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Delete failed",
    };
  }
}

/**
 * Delete an entire folder (and its contents) from ImageKit.
 * SERVER-SIDE ONLY. Used for full cleanup of a user's files (e.g. account deletion).
 */
export async function deleteImageKitFolder(
  folderPath: string,
): Promise<StorageDeleteResult> {
  try {
    const imagekit = getImageKitInstance();
    await imagekit.deleteFolder(folderPath);
    return { success: true };
  } catch (error: unknown) {
    if (isStorageNotFound(error)) return { success: true };
    console.error("ImageKit folder delete error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Folder delete failed",
    };
  }
}

function isStorageNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if (!("$ResponseMetadata" in error)) return false;
  const metadata = error.$ResponseMetadata;
  return (
    typeof metadata === "object" &&
    metadata !== null &&
    "statusCode" in metadata &&
    metadata.statusCode === 404
  );
}

export async function requestStoragePurge(url: string): Promise<string> {
  const result = await getImageKitInstance().purgeCache(url);
  if (typeof result.requestId !== "string" || !result.requestId) {
    throw new Error("Storage purge response is missing a request ID");
  }
  return result.requestId;
}

export async function getStoragePurgeStatus(
  requestId: string,
): Promise<"pending" | "completed"> {
  const result = await getImageKitInstance().getPurgeCacheStatus(requestId);
  if (result.status === "Completed") return "completed";
  if (result.status === "Pending") return "pending";
  throw new Error("Storage purge returned an unexpected status");
}

/**
 * Generate signed upload parameters for ImageKit
 * SERVER-SIDE ONLY
 *
 * Returns authentication parameters that allow a mobile client to upload
 * directly to ImageKit with a time-limited signature (5 minutes)
 */
export async function generateSignedUploadUrl({
  folder,
  fileName,
}: {
  folder: string;
  fileName: string;
}): Promise<SignedUploadParams> {
  try {
    const imagekit = getImageKitInstance();

    // Generate authentication parameters from ImageKit SDK
    const authParams = imagekit.getAuthenticationParameters();

    return {
      uploadUrl: "https://upload.imagekit.io/api/v1/files/upload",
      uploadToken: authParams.token,
      signature: authParams.signature,
      expire: authParams.expire,
      fileName,
      folder: getImageKitFolder(folder),
      publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY || "",
    };
  } catch (error: unknown) {
    console.error("ImageKit signed URL generation error:", error);
    throw new Error(
      error instanceof Error ? error.message : "Failed to generate upload URL",
    );
  }
}

/**
 * Generate raw ImageKit client-authentication parameters for direct
 * browser-to-CDN uploads (no folder/fileName binding).
 * SERVER-SIDE ONLY.
 */
export function getImageKitAuthParams(): StorageAuthParams {
  const imagekit = getImageKitInstance();
  const authParams = imagekit.getAuthenticationParameters();

  return {
    token: authParams.token,
    signature: authParams.signature,
    expire: authParams.expire,
    publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY || "",
    urlEndpoint: IMAGEKIT_URL_ENDPOINT,
  };
}

/**
 * ImageKit implementation of the vendor-neutral `StorageAdapter` contract.
 * Prefer importing the named functions above for now (matches existing call
 * sites); use this object when code wants to depend on the `StorageAdapter`
 * interface directly (e.g. future vendor-swap tests).
 */
export const imagekitAdapter: StorageAdapter = {
  upload: (params) => uploadToImageKit(params),
  delete: (fileId) => deleteFromImageKit(fileId),
  deleteFolder: (folderPath) => deleteImageKitFolder(folderPath),
  getUrl: (filePath, transformations) =>
    getImageKitUrl(filePath, transformations),
  getPhotoUrl: (filePath, variant) => getPhotoUrl(filePath, variant),
  getPhotoVariants: (filePath) => getPhotoVariants(filePath),
  generateSignedUploadUrl: (params) => generateSignedUploadUrl(params),
  getAuthParams: () => getImageKitAuthParams(),
};
