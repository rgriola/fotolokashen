import { describe, expect, it } from "vitest";
import {
  firstPhotoCoordinates,
  locationPhotoPayload,
} from "../create-location-photos";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

function cachedPhoto(
  id: string,
  metadata: Record<string, unknown>,
): CachedPhoto {
  return {
    id,
    file: new File(["photo"], `${id}.jpg`, { type: "image/jpeg" }),
    preview: `blob:${id}`,
    originalFilename: `${id}.jpg`,
    fileSize: 5,
    mimeType: "image/jpeg",
    isPrimary: false,
    uploading: false,
    uploadProgress: 0,
    uploadMetadata: metadata,
  };
}

describe("create location from photos", () => {
  it("uses only the first photo's GPS, including zero coordinates", () => {
    const first = cachedPhoto("first", { hasGPS: true, lat: 0, lng: -73 });
    const second = cachedPhoto("second", { hasGPS: true, lat: 40, lng: -74 });
    expect(firstPhotoCoordinates([first, second])).toEqual({
      lat: 0,
      lng: -73,
    });
    expect(firstPhotoCoordinates([second])).toEqual({ lat: 40, lng: -74 });
    expect(
      firstPhotoCoordinates([cachedPhoto("no-gps", {}), second]),
    ).toBeNull();
    expect(
      firstPhotoCoordinates([
        cachedPhoto("invalid", { hasGPS: true, lat: 91, lng: 0 }),
      ]),
    ).toBeNull();
  });

  it("preserves all 25 photos and each photo's caption and GPS", () => {
    const photos: UploadedPhotoData[] = Array.from(
      { length: 25 },
      (_, index) => ({
        imagekitFileId: `file-${index}`,
        imagekitFilePath: `/photo-${index}.jpg`,
        originalFilename: `${index}.jpg`,
        fileSize: 100,
        mimeType: "image/jpeg",
        url: `https://example.test/${index}.jpg`,
        isPrimary: index === 0,
        caption: `caption ${index}`,
        hasGpsData: true,
        gpsLatitude: index,
        gpsLongitude: -index,
      }),
    );

    const payload = locationPhotoPayload(photos);
    expect(payload).toHaveLength(25);
    expect(payload[0]).toMatchObject({
      imagekitFileId: "file-0",
      caption: "caption 0",
      gpsLatitude: 0,
      isPrimary: true,
      uploadSource: "photo_gps",
    });
    expect(payload[24]).toMatchObject({
      imagekitFileId: "file-24",
      caption: "caption 24",
      gpsLatitude: 24,
      isPrimary: false,
    });
  });
});
