/**
 * ImageKit Storage Adapter
 *
 * Concrete implementation of `StorageAdapter` (see ./types) backed by ImageKit.
 * This is the ONLY production file that should import the `@imagekit/nodejs` SDK
 * or know about ImageKit-specific transform syntax. Everything else should
 * import from `@/lib/storage` (see ./index.ts).
 */

import type ImageKit from "@imagekit/nodejs";
import type {
  PhotoVariant,
  PhotoSizes,
  StorageAdapter,
  StorageUploadResult,
  StorageDeleteResult,
  StorageFileDetails,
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

const SIGNED_PHOTO_TRANSFORMS: Record<PhotoVariant, ImageKit.Transformation> = {
  thumbnail: {
    width: 200,
    height: 200,
    crop: "at_max",
    focus: "auto",
    quality: 80,
  },
  card: {
    width: 400,
    height: 300,
    crop: "at_max",
    focus: "auto",
    quality: 80,
  },
  gallery: {
    width: 1200,
    height: 800,
    crop: "at_max",
    focus: "auto",
    quality: 85,
  },
  full: { width: 1600, focus: "auto", quality: 90 },
  og: {
    width: 1200,
    height: 630,
    crop: "at_max",
    focus: "auto",
    quality: 80,
  },
};

export const PHOTO_URL_TTL_SECONDS = 60 * 60;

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
  expireSeconds = PHOTO_URL_TTL_SECONDS,
): string {
  return getSignedPhotoVariantUrl(filePath, "gallery", expireSeconds);
}

export function getSignedPhotoVariantUrl(
  filePath: string,
  variant: PhotoVariant,
  expireSeconds = PHOTO_URL_TTL_SECONDS,
): string {
  validateSignedPhotoRequest(filePath, expireSeconds);
  return getImageKitInstance().helper.buildSrc({
    urlEndpoint: IMAGEKIT_URL_ENDPOINT,
    src: filePath.startsWith("/") ? filePath : `/${filePath}`,
    transformation: [SIGNED_PHOTO_TRANSFORMS[variant]],
    transformationPosition: "path",
    signed: true,
    expiresIn: expireSeconds,
  });
}

/** Build all standard variants as time-limited URLs for authorized delivery. */
export function getSignedPhotoVariants(
  filePath: string | null | undefined,
  expireSeconds = PHOTO_URL_TTL_SECONDS,
): PhotoSizes | null {
  if (!filePath) return null;
  validateSignedPhotoRequest(filePath, expireSeconds);

  const imagekit = getImageKitInstance();
  const signVariant = (variant: PhotoVariant) =>
    imagekit.helper.buildSrc({
      urlEndpoint: IMAGEKIT_URL_ENDPOINT,
      src: filePath.startsWith("/") ? filePath : `/${filePath}`,
      transformation: [SIGNED_PHOTO_TRANSFORMS[variant]],
      transformationPosition: "path",
      signed: true,
      expiresIn: expireSeconds,
    });

  return {
    thumbnail: signVariant("thumbnail"),
    card: signVariant("card"),
    gallery: signVariant("gallery"),
    full: signVariant("full"),
    og: signVariant("og"),
  };
}

/** Add expiring URLs to a photo record without dropping its stored metadata. */
export function attachSignedPhotoUrls<
  T extends { imagekitFilePath?: string | null },
>(
  photo: T,
): T & {
  url: string | null;
  thumbnailUrl: string | null;
  sizes: PhotoSizes | null;
  signedUrlExpiresAt: string | null;
} {
  const expireSeconds = PHOTO_URL_TTL_SECONDS;
  const sizes = getSignedPhotoVariants(photo.imagekitFilePath, expireSeconds);
  const url = photo.imagekitFilePath
    ? getSignedOriginalUrl(
        photo.imagekitFilePath.startsWith("/")
          ? photo.imagekitFilePath
          : `/${photo.imagekitFilePath}`,
        expireSeconds,
      )
    : null;

  return {
    ...photo,
    url,
    thumbnailUrl: sizes?.thumbnail ?? null,
    sizes,
    signedUrlExpiresAt: sizes
      ? getSignedPhotoUrlExpiresAt(sizes.gallery)
      : null,
  };
}

export function getSignedPhotoUrlExpiresAt(url: string): string {
  const expiresAt = Number(new URL(url).searchParams.get("ik-t"));
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
    throw new Error("Signed photo URL is missing a valid expiry");
  }
  return new Date(expiresAt * 1000).toISOString();
}

function validateSignedPhotoRequest(
  filePath: string,
  expireSeconds: number,
): void {
  if (!process.env.IMAGEKIT_PRIVATE_KEY) {
    throw new Error("ImageKit private key is required to sign photo URLs");
  }
  if (
    !filePath ||
    filePath.includes("?") ||
    filePath.includes("#") ||
    !Number.isInteger(expireSeconds) ||
    expireSeconds <= 0
  ) {
    throw new Error("Invalid file path or signed URL lifetime");
  }
}

/** Sign an original stored file for a server-side scan or authorized delivery. */
export function getSignedOriginalUrl(
  filePath: string,
  expireSeconds = PHOTO_URL_TTL_SECONDS,
): string {
  validateSignedPhotoRequest(filePath, expireSeconds);
  if (!filePath.startsWith("/")) {
    throw new Error("Invalid file path or signed URL lifetime");
  }
  return getImageKitInstance().helper.buildSrc({
    urlEndpoint: IMAGEKIT_URL_ENDPOINT,
    src: filePath,
    signed: true,
    expiresIn: expireSeconds,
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
  const { default: ImageKit } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("@imagekit/nodejs") as typeof import("@imagekit/nodejs");

  return new ImageKit({
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY || "",
    maxRetries: 0,
  });
}

async function trackStorageOperation<T>(
  operation:
    "upload" | "delete" | "delete-folder" | "get" | "purge" | "purge-status",
  run: () => PromiseLike<T>,
): Promise<T> {
  const { metric } = await import("@vercel/functions");
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const result = await run();
    outcome = "success";
    return result;
  } finally {
    metric("storage.imagekit.operations", 1, { operation, outcome });
    metric("storage.imagekit.duration_ms", performance.now() - startedAt, {
      operation,
      outcome,
    });
  }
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

    const result = await trackStorageOperation("upload", () =>
      imagekit.files.upload({
        file: typeof file === "string" ? file : file.toString("base64"),
        fileName,
        folder,
        tags,
        useUniqueFileName: true,
      }),
    );

    if (!result.url || !result.fileId || !result.filePath) {
      throw new Error("Storage returned an incomplete upload response");
    }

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
    await trackStorageOperation("delete", () => imagekit.files.delete(fileId));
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
    await trackStorageOperation("delete-folder", () =>
      imagekit.folders.delete({ folderPath }),
    );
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
  return "status" in error && error.status === 404;
}

/** Read the canonical path and size from storage rather than from a client. */
export async function getStorageFileDetails(
  fileId: string,
): Promise<StorageFileDetails | null> {
  try {
    const result: unknown = await trackStorageOperation("get", () =>
      getImageKitInstance().files.get(fileId),
    );
    if (
      typeof result !== "object" ||
      result === null ||
      !("fileId" in result) ||
      result.fileId !== fileId ||
      !("filePath" in result) ||
      typeof result.filePath !== "string" ||
      !("fileType" in result) ||
      typeof result.fileType !== "string" ||
      !("size" in result) ||
      typeof result.size !== "number" ||
      !Number.isSafeInteger(result.size) ||
      result.size <= 0
    ) {
      throw new Error("Storage returned invalid file details");
    }
    return {
      fileId,
      filePath: result.filePath,
      fileType: result.fileType,
      size: result.size,
    };
  } catch (error) {
    if (isStorageNotFound(error)) return null;
    throw error;
  }
}

export async function requestStoragePurge(url: string): Promise<string> {
  const result = await trackStorageOperation("purge", () =>
    getImageKitInstance().cache.invalidation.create({ url }),
  );
  if (typeof result.requestId !== "string" || !result.requestId) {
    throw new Error("Storage purge response is missing a request ID");
  }
  return result.requestId;
}

export async function getStoragePurgeStatus(
  requestId: string,
): Promise<"pending" | "completed"> {
  const result = await trackStorageOperation("purge-status", () =>
    getImageKitInstance().cache.invalidation.get(requestId),
  );
  if (result.status === "Completed") return "completed";
  if (result.status === "Pending") return "pending";
  throw new Error("Storage purge returned an unexpected status");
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
};
