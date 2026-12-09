import { UPLOAD_SOURCES } from "@/lib/constants/upload";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

export function firstPhotoCoordinates(photos: CachedPhoto[]) {
  const metadata = photos[0]?.uploadMetadata;
  const lat = metadata?.lat;
  const lng = metadata?.lng;
  if (
    metadata?.hasGPS !== true ||
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    typeof lng !== "number" ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

export function locationPhotoPayload(photos: UploadedPhotoData[]) {
  return photos.map((photo) => ({
    ...photo,
    uploadSource: UPLOAD_SOURCES.PHOTO_GPS,
  }));
}
