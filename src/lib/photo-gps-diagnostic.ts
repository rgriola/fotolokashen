export interface PhotoGpsDiagnostic {
  fileType: string;
  exifFound: boolean;
  latitudeFound: boolean;
  longitudeFound: boolean;
}

export async function inspectPhotoGps(file: File): Promise<PhotoGpsDiagnostic> {
  const exifr = await import("exifr");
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
  const parsed: unknown = await parse(await file.arrayBuffer(), options);
  const tags = parsed && typeof parsed === "object" ? Object.keys(parsed) : [];

  return {
    fileType: file.type || "Unknown",
    exifFound: tags.length > 0,
    latitudeFound: tags.includes("GPSLatitude") || tags.includes("latitude"),
    longitudeFound: tags.includes("GPSLongitude") || tags.includes("longitude"),
  };
}
