import type { MarkerData } from "./types";
import type { PublicLocation } from "@/hooks/usePublicLocations";
import { PUBLIC_LOCATION_COLOR } from "@/lib/map-icon-colors";

export function publicLocationMarker(location: PublicLocation): MarkerData {
  return {
    id: `public-${location.id}`,
    position: { lat: location.lat, lng: location.lng },
    data: {
      placeId: location.placeId ?? "",
      name: location.name,
      address: location.address || undefined,
      latitude: location.lat,
      longitude: location.lng,
      type: location.type || undefined,
    },
    isTemporary: false,
    color: PUBLIC_LOCATION_COLOR,
    isPublic: true,
    ownerUsername: location.user.username,
    publicLocationRaw: location,
  };
}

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
