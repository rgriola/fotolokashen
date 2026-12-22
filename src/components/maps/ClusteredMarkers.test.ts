import { afterEach, describe, expect, it, vi } from "vitest";
import { createClusterMarker } from "./ClusteredMarkers";

describe("cluster marker accessibility", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the cluster with its location count and action", () => {
    const options: google.maps.MarkerOptions[] = [];
    class Marker {
      static MAX_ZINDEX = 1000;
      constructor(value: google.maps.MarkerOptions) {
        options.push(value);
      }
    }
    class Size {
      constructor(public width: number, public height: number) {}
    }
    class Point {
      constructor(public x: number, public y: number) {}
    }
    vi.stubGlobal("google", { maps: { Marker, Size, Point } });
    const position = { lat: () => 1, lng: () => 2 } as google.maps.LatLng;

    createClusterMarker(24, position);

    expect(options[0].title).toBe("24 locations. Activate to zoom in.");
    expect(options[0].position).toBe(position);
  });
});
