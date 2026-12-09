/**
 * Browser-side helpers for location photo uploads.
 *
 * Mirrors the iOS pipeline: photos are resized and compressed before
 * POST /api/photos/upload (keeping requests under Vercel's body limit), EXIF is
 * sent as JSON because re-encoding drops it, and failed responses — including
 * Vercel's plain-text 413 — become readable messages instead of JSON errors.
 */
import { PHOTO_UPLOAD } from "@/lib/constants/upload";
import { TOAST } from "@/lib/constants/messages";
import type { PhotoMetadata } from "@/lib/photo-utils";

const MAX_REQUEST_BYTES = PHOTO_UPLOAD.MAX_REQUEST_MB * 1024 * 1024;

export class PhotoUploadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PhotoUploadError";
  }
}

export function rateLimitRetryMessage(response: Response): string {
  const retryAfter = response.headers.get("Retry-After")?.trim();
  let seconds: number | undefined;
  if (retryAfter && /^\d+$/.test(retryAfter)) {
    seconds = Number(retryAfter);
  } else if (retryAfter) {
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) {
      seconds = Math.max(0, Math.ceil((date - Date.now()) / 1000));
    }
  }
  return seconds !== undefined && Number.isFinite(seconds) && seconds > 0
    ? TOAST.PHOTO.RATE_LIMIT_RETRY(Math.ceil(seconds / 60))
    : TOAST.PHOTO.RATE_LIMITED;
}

export function photoAssociationErrorMessage(
  code: unknown,
): string | undefined {
  return code === "PHOTO_UPLOAD_UNAVAILABLE" || code === "INVALID_PHOTO_UPLOAD"
    ? TOAST.PHOTO.UPLOAD_UNAVAILABLE
    : undefined;
}

/** Builds a user-facing error from a failed upload response of any body type. */
export async function photoUploadErrorFromResponse(
  response: Response,
): Promise<PhotoUploadError> {
  if (response.status === 413) {
    return new PhotoUploadError(TOAST.PHOTO.TOO_LARGE_TO_UPLOAD, 413);
  }
  if (response.status === 429) {
    return new PhotoUploadError(rateLimitRetryMessage(response), 429);
  }
  try {
    const body: unknown = await response.json();
    const message =
      body !== null && typeof body === "object" && "error" in body
        ? body.error
        : null;
    if (typeof message === "string" && message.trim()) {
      return new PhotoUploadError(message, response.status);
    }
  } catch {
    // Non-JSON body, e.g. a platform error page.
  }
  return new PhotoUploadError(
    TOAST.PHOTO.UPLOAD_SERVER_ERROR(response.status),
    response.status,
  );
}

/** Scales dimensions so the longest side is at most `maxDimension`. */
export function fitWithin(
  width: number,
  height: number,
  maxDimension: number = PHOTO_UPLOAD.MAX_DIMENSION,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDimension) return { width, height };
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Lowers JPEG quality until the size target or quality floor is reached. */
export async function encodeWithinTarget(
  encode: (quality: number) => Promise<Blob>,
): Promise<Blob> {
  let quality = PHOTO_UPLOAD.QUALITY_START;
  let blob = await encode(quality);
  while (
    blob.size > PHOTO_UPLOAD.TARGET_BYTES &&
    quality > PHOTO_UPLOAD.QUALITY_FLOOR
  ) {
    // Round to avoid floating-point drift below the floor.
    quality = Math.round((quality - PHOTO_UPLOAD.QUALITY_STEP) * 100) / 100;
    blob = await encode(quality);
  }
  return blob;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new PhotoUploadError(TOAST.PHOTO.PROCESS_FAILED));
    };
    img.src = url;
  });
}

function canvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new PhotoUploadError(TOAST.PHOTO.PROCESS_FAILED)),
      "image/jpeg",
      quality,
    );
  });
}

/**
 * Resizes and compresses a browser-decodable image to the shared upload
 * targets. JPEGs already within the targets are returned unchanged.
 */
export async function compressPhotoForUpload(file: File): Promise<File> {
  const img = await loadImage(file);
  const sourceWidth = img.naturalWidth;
  const sourceHeight = img.naturalHeight;
  const { width, height } = fitWithin(sourceWidth, sourceHeight);

  if (
    file.type === "image/jpeg" &&
    file.size <= PHOTO_UPLOAD.TARGET_BYTES &&
    width === sourceWidth &&
    height === sourceHeight
  ) {
    return file;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new PhotoUploadError(TOAST.PHOTO.PROCESS_FAILED);
  ctx.drawImage(img, 0, 0, width, height);

  try {
    const blob = await encodeWithinTarget((quality) =>
      canvasToJpeg(canvas, quality),
    );
    if (blob.size > MAX_REQUEST_BYTES) {
      throw new PhotoUploadError(TOAST.PHOTO.TOO_LARGE_TO_UPLOAD, 413);
    }
    const name = file.name.replace(/\.[^.]*$/, "") + ".jpg";
    return new File([blob], name, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } finally {
    // Release the canvas backing store promptly on memory-constrained devices.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Shapes browser-extracted EXIF for the upload route's `metadata` field. */
export function buildUploadMetadata(
  metadata: PhotoMetadata,
): Record<string, unknown> {
  return {
    hasGPS: metadata.hasGPS,
    lat: metadata.lat,
    lng: metadata.lng,
    altitude: metadata.altitude,
    dateTaken: metadata.dateTaken,
    camera: metadata.camera,
    lens: metadata.lens,
    iso: metadata.iso,
    focalLength: metadata.focalLength,
    aperture: metadata.aperture,
    exposureTime: metadata.exposureTime,
    exposureMode: metadata.exposureMode,
    whiteBalance: metadata.whiteBalance,
    flash: metadata.flash,
    orientation: metadata.orientation,
    colorSpace: metadata.colorSpace,
  };
}
