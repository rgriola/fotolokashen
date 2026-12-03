/**
 * Client-safe mapping of /api/photos/upload response metadata to Photo
 * database fields, so EXIF survives into the save-location requests.
 */

export interface PhotoExifPayload {
  gpsLatitude?: number;
  gpsLongitude?: number;
  gpsAltitude?: number;
  hasGpsData?: boolean;
  dateTaken?: string;
  cameraMake?: string;
  cameraModel?: string;
  lensMake?: string;
  lensModel?: string;
  iso?: number;
  focalLength?: string;
  aperture?: string;
  shutterSpeed?: string;
  exposureMode?: string;
  whiteBalance?: string;
  flash?: string;
  orientation?: number;
  colorSpace?: string;
}

type UploadMetadata = Record<string, unknown> | null | undefined;

const PASSTHROUGH_KEYS = [
  "gpsLatitude",
  "gpsLongitude",
  "gpsAltitude",
  "dateTaken",
  "cameraMake",
  "cameraModel",
  "lensMake",
  "lensModel",
  "iso",
  "focalLength",
  "aperture",
  "exposureMode",
  "whiteBalance",
  "flash",
  "orientation",
  "colorSpace",
] as const;

export function photoExifFromUploadMetadata(
  metadata: UploadMetadata,
): PhotoExifPayload {
  if (!metadata) return {};
  const fields: Record<string, unknown> = {};
  for (const key of PASSTHROUGH_KEYS) {
    if (metadata[key] !== null && metadata[key] !== undefined) {
      fields[key] = metadata[key];
    }
  }
  if (typeof metadata.exposureTime === "string") {
    fields.shutterSpeed = metadata.exposureTime;
  }
  fields.hasGpsData = metadata.hasGPS === true;
  return fields as PhotoExifPayload;
}
