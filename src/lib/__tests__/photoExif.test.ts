/** Verifies EXIF is preserved as Photo fields for web and iOS uploads. */
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  emptyPhotoExif,
  extractEmbeddedPhotoExif,
  mergePhotoExif,
  normalizeUploadMetadata,
  photoExifFromRecord,
} from "../photo-exif";
import { photoExifFromUploadMetadata } from "../photo-exif-payload";

async function jpegWithExif() {
  return sharp({
    create: { width: 8, height: 4, channels: 3, background: "blue" },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Make: "Apple", Model: "iPhone 15 Pro" },
      IFD2: {
        DateTimeOriginal: "2024:05:06 07:08:09",
        FNumber: "178/100",
        ISOSpeedRatings: "125",
        ExposureTime: "1/120",
        FocalLength: "6765/1000",
        LensMake: "Apple",
        LensModel: "iPhone 15 Pro back camera",
      },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "40/1 45/1 0/1",
        GPSLongitudeRef: "W",
        GPSLongitude: "73/1 59/1 0/1",
      },
    })
    .toBuffer();
}

describe("normalizeUploadMetadata", () => {
  it("reads the web metadata shape", () => {
    const fields = normalizeUploadMetadata({
      hasGPS: true,
      lat: 40.75,
      lng: -73.98,
      altitude: 12,
      dateTaken: "2024-05-06T07:08:09.000Z",
      camera: { make: "Canon", model: "R5" },
      lens: { make: "Canon", model: "RF 24-70" },
      iso: 400,
      focalLength: "50mm",
      aperture: "f/2.8",
      exposureTime: "1/250s",
      whiteBalance: "Auto",
      orientation: 1,
    });

    expect(fields).toMatchObject({
      hasGpsData: true,
      gpsLatitude: 40.75,
      gpsLongitude: -73.98,
      gpsAltitude: 12,
      cameraMake: "Canon",
      cameraModel: "R5",
      lensMake: "Canon",
      lensModel: "RF 24-70",
      iso: 400,
      focalLength: "50mm",
      aperture: "f/2.8",
      shutterSpeed: "1/250s",
      whiteBalance: "Auto",
      orientation: 1,
    });
    expect(fields.dateTaken?.toISOString()).toBe("2024-05-06T07:08:09.000Z");
  });

  it("reads the iOS metadata shape with nested lens and exif values", () => {
    const fields = normalizeUploadMetadata({
      hasGPS: true,
      lat: 34.05,
      lng: -118.24,
      camera: {
        make: "Apple",
        model: "iPhone 16",
        lensMake: "Apple",
        lensModel: "iPhone 16 back camera",
      },
      exif: {
        iso: 64,
        shutterSpeed: "1/500",
        aperture: "f/1.6",
        exposureMode: "Auto",
        flash: "Off",
        colorSpace: "sRGB",
        orientation: 6,
        dateTaken: "2025-01-02T03:04:05Z",
      },
    });

    expect(fields).toMatchObject({
      lensMake: "Apple",
      lensModel: "iPhone 16 back camera",
      iso: 64,
      shutterSpeed: "1/500",
      aperture: "f/1.6",
      exposureMode: "Auto",
      flash: "Off",
      colorSpace: "sRGB",
      orientation: 6,
    });
    expect(fields.dateTaken?.toISOString()).toBe("2025-01-02T03:04:05.000Z");
  });

  it("ignores placeholder coordinates when the client reports no GPS", () => {
    const fields = normalizeUploadMetadata({ hasGPS: false, lat: 0, lng: 0 });
    expect(fields.hasGpsData).toBe(false);
    expect(fields.gpsLatitude).toBeNull();
  });

  it("drops values with invalid types or ranges and strips markup", () => {
    const fields = normalizeUploadMetadata({
      lat: 200,
      lng: "x",
      iso: "400",
      orientation: 12,
      dateTaken: "not a date",
      camera: { make: "<b>Sony</b>", model: { bad: true } },
    });
    expect(fields).toMatchObject({
      hasGpsData: false,
      iso: null,
      orientation: null,
      dateTaken: null,
      cameraMake: "Sony",
      cameraModel: null,
    });
  });
});

describe("extractEmbeddedPhotoExif", () => {
  it("reads GPS, date, camera, lens and exposure from the original file", async () => {
    const fields = await extractEmbeddedPhotoExif(await jpegWithExif());

    expect(fields).toMatchObject({
      hasGpsData: true,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lensMake: "Apple",
      lensModel: "iPhone 15 Pro back camera",
      iso: 125,
      aperture: "f/1.78",
      shutterSpeed: "1/120s",
      focalLength: "6.765mm",
      orientation: 6,
    });
    expect(fields.gpsLatitude).toBeCloseTo(40.75);
    expect(fields.gpsLongitude).toBeCloseTo(-73.983, 3);
    expect(fields.dateTaken).toBeInstanceOf(Date);
  });

  it("returns empty fields for files without metadata", async () => {
    const plain = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "red" },
    })
      .jpeg()
      .toBuffer();
    expect(await extractEmbeddedPhotoExif(plain)).toEqual(emptyPhotoExif());
  });
});

describe("mergePhotoExif", () => {
  it("keeps client values and fills only missing fields from the file", () => {
    const client = normalizeUploadMetadata({
      hasGPS: true,
      lat: 1,
      lng: 2,
      camera: { make: "Client" },
    });
    const embedded = photoExifFromRecord({
      gpsLatitude: 10,
      gpsLongitude: 20,
      cameraMake: "File",
      lensModel: "File lens",
    });

    expect(mergePhotoExif(client, embedded)).toMatchObject({
      gpsLatitude: 1,
      gpsLongitude: 2,
      cameraMake: "Client",
      lensModel: "File lens",
    });
  });

  it("uses file GPS when the client sent none", () => {
    const merged = mergePhotoExif(
      emptyPhotoExif(),
      photoExifFromRecord({ gpsLatitude: 10, gpsLongitude: 20 }),
    );
    expect(merged).toMatchObject({
      hasGpsData: true,
      gpsLatitude: 10,
      gpsLongitude: 20,
    });
  });
});

describe("photoExifFromUploadMetadata", () => {
  it("maps upload response metadata to Photo save fields", () => {
    expect(
      photoExifFromUploadMetadata({
        hasGPS: true,
        gpsLatitude: 1,
        gpsLongitude: 2,
        exposureTime: "1/60s",
        lensModel: "Lens",
        flash: null,
      }),
    ).toEqual({
      hasGpsData: true,
      gpsLatitude: 1,
      gpsLongitude: 2,
      shutterSpeed: "1/60s",
      lensModel: "Lens",
    });
  });
});
