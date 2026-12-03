/**
 * Photo EXIF metadata normalization.
 *
 * Uploaded image files are re-encoded without embedded metadata for privacy,
 * so EXIF values must be captured as Photo database fields instead. This module
 * validates metadata sent by web and iOS clients, extracts embedded metadata
 * from the original upload as a fallback, and maps both to Photo columns.
 */
import exifr from "exifr";
import { sanitizeUserInput } from "@/lib/sanitize";

const MAX_TEXT_LENGTH = 100;

export interface PhotoExifFields {
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAltitude: number | null;
  hasGpsData: boolean;
  dateTaken: Date | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lensMake: string | null;
  lensModel: string | null;
  iso: number | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  exposureMode: string | null;
  whiteBalance: string | null;
  flash: string | null;
  orientation: number | null;
  colorSpace: string | null;
}

/** Shape returned in the upload response; consumed by web forms and iOS. */
export interface UploadResponseMetadata {
  hasGPS: boolean;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAltitude: number | null;
  dateTaken: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lensMake: string | null;
  lensModel: string | null;
  iso: number | null;
  orientation: number | null;
  focalLength: string | null;
  aperture: string | null;
  exposureTime: string | null;
  exposureMode: string | null;
  whiteBalance: string | null;
  flash: string | null;
  colorSpace: string | null;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function text(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    value = String(value);
  }
  if (typeof value !== "string") return null;
  const cleaned = sanitizeUserInput(value).slice(0, MAX_TEXT_LENGTH).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function number(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

function integer(value: unknown, min: number, max: number): number | null {
  const n = number(value, min, max);
  return n !== null && Number.isInteger(n) ? n : null;
}

function date(value: unknown): Date | null {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const parsed = new Date(value);
  const year = parsed.getUTCFullYear();
  return Number.isNaN(parsed.getTime()) || year < 1900 || year > 2200
    ? null
    : parsed;
}

function buildFields(input: {
  lat: unknown;
  lng: unknown;
  altitude: unknown;
  gpsAllowed: boolean;
  dateTaken: unknown;
  cameraMake: unknown;
  cameraModel: unknown;
  lensMake: unknown;
  lensModel: unknown;
  iso: unknown;
  focalLength: unknown;
  aperture: unknown;
  shutterSpeed: unknown;
  exposureMode: unknown;
  whiteBalance: unknown;
  flash: unknown;
  orientation: unknown;
  colorSpace: unknown;
}): PhotoExifFields {
  const lat = input.gpsAllowed ? number(input.lat, -90, 90) : null;
  const lng = input.gpsAllowed ? number(input.lng, -180, 180) : null;
  const hasGpsData = lat !== null && lng !== null;
  return {
    gpsLatitude: hasGpsData ? lat : null,
    gpsLongitude: hasGpsData ? lng : null,
    gpsAltitude: hasGpsData ? number(input.altitude, -20_000, 100_000) : null,
    hasGpsData,
    dateTaken: date(input.dateTaken),
    cameraMake: text(input.cameraMake),
    cameraModel: text(input.cameraModel),
    lensMake: text(input.lensMake),
    lensModel: text(input.lensModel),
    iso: integer(input.iso, 1, 10_000_000),
    focalLength: text(input.focalLength),
    aperture: text(input.aperture),
    shutterSpeed: text(input.shutterSpeed),
    exposureMode: text(input.exposureMode),
    whiteBalance: text(input.whiteBalance),
    flash: text(input.flash),
    orientation: integer(input.orientation, 1, 8),
    colorSpace: text(input.colorSpace),
  };
}

export function emptyPhotoExif(): PhotoExifFields {
  return buildFields({
    lat: null,
    lng: null,
    altitude: null,
    gpsAllowed: false,
    dateTaken: null,
    cameraMake: null,
    cameraModel: null,
    lensMake: null,
    lensModel: null,
    iso: null,
    focalLength: null,
    aperture: null,
    shutterSpeed: null,
    exposureMode: null,
    whiteBalance: null,
    flash: null,
    orientation: null,
    colorSpace: null,
  });
}

/**
 * Normalizes the multipart `metadata` JSON sent to /api/photos/upload.
 * Web sends lens/exposure values at the top level and under `lens`;
 * iOS nests lens values under `camera` and exposure values under `exif`.
 */
export function normalizeUploadMetadata(raw: unknown): PhotoExifFields {
  const m = asRecord(raw);
  const camera = asRecord(m.camera);
  const lens = asRecord(m.lens);
  const exif = asRecord(m.exif);
  const pick = (key: string) => m[key] ?? exif[key];
  return buildFields({
    lat: m.lat,
    lng: m.lng,
    altitude: m.altitude,
    gpsAllowed: m.hasGPS !== false,
    dateTaken: pick("dateTaken"),
    cameraMake: camera.make,
    cameraModel: camera.model,
    lensMake: lens.make ?? camera.lensMake,
    lensModel: lens.model ?? camera.lensModel,
    iso: pick("iso"),
    focalLength: pick("focalLength"),
    aperture: pick("aperture"),
    shutterSpeed: pick("exposureTime") ?? pick("shutterSpeed"),
    exposureMode: pick("exposureMode"),
    whiteBalance: pick("whiteBalance"),
    flash: pick("flash"),
    orientation: pick("orientation"),
    colorSpace: pick("colorSpace"),
  });
}

/**
 * Normalizes flat Photo-column fields sent when saving a photo record
 * (web location forms and iOS photo association).
 */
export function photoExifFromRecord(raw: unknown): PhotoExifFields {
  const p = asRecord(raw);
  return buildFields({
    lat: p.gpsLatitude,
    lng: p.gpsLongitude,
    altitude: p.gpsAltitude,
    gpsAllowed: true,
    dateTaken: p.dateTaken,
    cameraMake: p.cameraMake,
    cameraModel: p.cameraModel,
    lensMake: p.lensMake,
    lensModel: p.lensModel,
    iso: p.iso,
    focalLength: p.focalLength,
    aperture: p.aperture,
    shutterSpeed: p.shutterSpeed ?? p.exposureTime,
    exposureMode: p.exposureMode,
    whiteBalance: p.whiteBalance,
    flash: p.flash,
    orientation: p.orientation,
    colorSpace: p.colorSpace,
  });
}

function formatExposure(seconds: unknown): string | null {
  if (typeof seconds !== "number" || !(seconds > 0)) return null;
  return seconds < 1
    ? `1/${Math.round(1 / seconds)}s`
    : `${Number(seconds.toFixed(2))}s`;
}

/** Reads embedded EXIF/GPS from the original upload before it is stripped. */
export async function extractEmbeddedPhotoExif(
  buffer: Buffer,
): Promise<PhotoExifFields> {
  try {
    const [exif, orientation] = await Promise.all([
      exifr.parse(buffer, {
        tiff: true,
        exif: true,
        gps: true,
        ifd1: false,
        xmp: false,
        icc: false,
        iptc: false,
        jfif: false,
        ihdr: false,
      }),
      exifr.orientation(buffer),
    ]);
    const e = asRecord(exif);
    const altitude =
      typeof e.GPSAltitude === "number"
        ? e.GPSAltitudeRef === 1
          ? -e.GPSAltitude
          : e.GPSAltitude
        : null;
    return buildFields({
      lat: e.latitude,
      lng: e.longitude,
      altitude,
      gpsAllowed: true,
      dateTaken: e.DateTimeOriginal ?? e.CreateDate ?? e.DateTime,
      cameraMake: e.Make,
      cameraModel: e.Model,
      lensMake: e.LensMake,
      lensModel: e.LensModel,
      iso: e.ISO ?? e.ISOSpeedRatings,
      focalLength:
        typeof e.FocalLength === "number" ? `${e.FocalLength}mm` : null,
      aperture: typeof e.FNumber === "number" ? `f/${e.FNumber}` : null,
      shutterSpeed: formatExposure(e.ExposureTime),
      exposureMode: e.ExposureMode,
      whiteBalance: e.WhiteBalance,
      flash: e.Flash,
      orientation,
      colorSpace: e.ColorSpace,
    });
  } catch {
    return emptyPhotoExif();
  }
}

/** Keeps client-provided values and fills only missing fields from fallback. */
export function mergePhotoExif(
  primary: PhotoExifFields,
  fallback: PhotoExifFields,
): PhotoExifFields {
  const gps = primary.hasGpsData ? primary : fallback;
  const merged = { ...primary } as Record<string, unknown>;
  for (const [key, value] of Object.entries(fallback)) {
    if (merged[key] === null) merged[key] = value;
  }
  return {
    ...(merged as unknown as PhotoExifFields),
    gpsLatitude: gps.gpsLatitude,
    gpsLongitude: gps.gpsLongitude,
    gpsAltitude: gps.gpsAltitude,
    hasGpsData: gps.hasGpsData,
  };
}

export function toUploadResponseMetadata(
  fields: PhotoExifFields,
): UploadResponseMetadata {
  return {
    hasGPS: fields.hasGpsData,
    gpsLatitude: fields.gpsLatitude,
    gpsLongitude: fields.gpsLongitude,
    gpsAltitude: fields.gpsAltitude,
    dateTaken: fields.dateTaken?.toISOString() ?? null,
    cameraMake: fields.cameraMake,
    cameraModel: fields.cameraModel,
    lensMake: fields.lensMake,
    lensModel: fields.lensModel,
    iso: fields.iso,
    orientation: fields.orientation,
    focalLength: fields.focalLength,
    aperture: fields.aperture,
    exposureTime: fields.shutterSpeed,
    exposureMode: fields.exposureMode,
    whiteBalance: fields.whiteBalance,
    flash: fields.flash,
    colorSpace: fields.colorSpace,
  };
}
