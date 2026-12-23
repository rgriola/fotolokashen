export interface PhotoGpsDiagnostic {
  fileType: string;
  exifFound: boolean;
  latitudeFound: boolean;
  longitudeFound: boolean;
}

export class PhotoGpsDiagnosticError extends Error {
  constructor(
    public readonly stage: "Load reader" | "Read file" | "Parse metadata",
  ) {
    super(`${stage} failed`);
    this.name = "PhotoGpsDiagnosticError";
  }
}

export function createPhotoDownloadUrl(file: File): string {
  // Do not let a selected HTML or SVG file become an active same-origin page.
  return URL.createObjectURL(
    new Blob([file], { type: "application/octet-stream" }),
  );
}

export async function inspectPhotoGps(file: File): Promise<PhotoGpsDiagnostic> {
  const exifr = await import("exifr").catch(() => {
    throw new PhotoGpsDiagnosticError("Load reader");
  });
  const parse = exifr.default ? exifr.default.parse : exifr.parse;
  const options = {
    tiff: true,
    exif: true,
    gps: true,
    translateValues: false,
    reviveValues: false,
    sanitize: false,
    silentErrors: false,
  };
  const bytes = await file.arrayBuffer().catch(() => {
    throw new PhotoGpsDiagnosticError("Read file");
  });
  const parsed: unknown = await parse(bytes, options).catch(() => {
    throw new PhotoGpsDiagnosticError("Parse metadata");
  });
  const tags = parsed && typeof parsed === "object" ? Object.keys(parsed) : [];

  return {
    fileType: file.type || "Unknown",
    exifFound: tags.length > 0,
    latitudeFound: tags.includes("GPSLatitude") || tags.includes("latitude"),
    longitudeFound: tags.includes("GPSLongitude") || tags.includes("longitude"),
  };
}
