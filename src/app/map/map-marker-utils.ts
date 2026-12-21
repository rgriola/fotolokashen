import type { MarkerData } from "./types";

export function mergeMapMarkers(
  publicMarkers: readonly MarkerData[],
  savedMarkers: readonly MarkerData[],
  temporaryMarkers: readonly MarkerData[],
  targetPublicLocationId: number | null,
): MarkerData[] {
  const markerMap = new Map<string, MarkerData>();

  for (const marker of publicMarkers) {
    if (marker.data?.placeId) {
      markerMap.set(marker.data.placeId, marker);
    }
  }
  for (const marker of savedMarkers) {
    if (marker.data?.placeId) {
      markerMap.set(marker.data.placeId, marker);
    }
  }

  if (targetPublicLocationId !== null) {
    const targetMarker = publicMarkers.find(
      (marker) => marker.publicLocationRaw?.id === targetPublicLocationId,
    );
    if (targetMarker) {
      const key =
        targetMarker.data?.placeId ||
        `profile-public-${targetPublicLocationId}`;
      markerMap.set(key, targetMarker);
    }
  }

  return [...markerMap.values(), ...temporaryMarkers];
}
