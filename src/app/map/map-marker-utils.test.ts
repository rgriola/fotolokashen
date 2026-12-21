import { describe, expect, it } from "vitest";
import type { MarkerData } from "./types";
import { mergeMapMarkers, publicLocationMarker } from "./map-marker-utils";

function publicMarker(id: number, placeId: string): MarkerData {
  return {
    id: `public-${id}`,
    position: { lat: 40, lng: -74 },
    data: { placeId, name: `Location ${id}`, latitude: 40, longitude: -74 },
    isPublic: true,
    publicLocationRaw: {
      id,
      placeId,
      name: `Location ${id}`,
      address: null,
      city: null,
      state: null,
      lat: 40,
      lng: -74,
      type: null,
      rating: null,
      caption: null,
      tags: [],
      savedAt: null,
      photos: [],
      user: {
        id: 1,
        username: "owner",
        firstName: null,
        lastName: null,
        avatar: null,
      },
    },
  };
}

describe("mergeMapMarkers", () => {
  it("builds a details marker from a directly resolved public location", () => {
    const location = publicMarker(42, "place").publicLocationRaw!;
    expect(publicLocationMarker(location)).toMatchObject({
      id: "public-42",
      position: { lat: 40, lng: -74 },
      isPublic: true,
      ownerUsername: "owner",
      publicLocationRaw: location,
    });
  });

  it("keeps the specifically requested public location when a saved marker shares its place ID", () => {
    const target = publicMarker(42, "same-place");
    const saved: MarkerData = {
      id: "saved-7",
      position: { lat: 40, lng: -74 },
      data: {
        placeId: "same-place",
        name: "My saved location",
        latitude: 40,
        longitude: -74,
      },
      isPublic: false,
    };

    expect(mergeMapMarkers([target], [saved], [], 42)).toEqual([target]);
  });

  it("retains a targeted public location without a place ID", () => {
    const target = publicMarker(42, "");

    expect(mergeMapMarkers([target], [], [], 42)).toEqual([target]);
  });

  it("keeps the existing saved-marker priority when there is no targeted public location", () => {
    const publicLocation = publicMarker(42, "same-place");
    const saved: MarkerData = {
      id: "saved-7",
      position: { lat: 40, lng: -74 },
      data: {
        placeId: "same-place",
        name: "My saved location",
        latitude: 40,
        longitude: -74,
      },
      isPublic: false,
    };

    expect(mergeMapMarkers([publicLocation], [saved], [], null)).toEqual([
      saved,
    ]);
  });
});
