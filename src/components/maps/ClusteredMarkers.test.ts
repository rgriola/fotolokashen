import { afterEach, describe, expect, it, vi } from "vitest";
import { SuperClusterAlgorithm } from "@googlemaps/markerclusterer";
import { CLUSTER_ALGORITHM_OPTIONS, createClusterMarker } from "./ClusteredMarkers";

describe("location clustering", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("clusters at zoom 10 and separates at zoom 11, including when zooming back out", () => {
    class LatLng {
      constructor(private position: google.maps.LatLngLiteral) {}
      lat() { return this.position.lat; }
      lng() { return this.position.lng; }
    }
    class Marker {
      constructor(private options: google.maps.MarkerOptions) {}
      getPosition() { return new LatLng(this.options.position as google.maps.LatLngLiteral); }
    }
    vi.stubGlobal("google", { maps: { LatLng, Marker } });

    const markers = [0, 0.0001].map((offset) =>
      new google.maps.Marker({ position: { lat: 40.7 + offset, lng: -74 } }),
    );
    let zoom = 10;
    const map = { getZoom: () => zoom } as google.maps.Map;
    const algorithm = new SuperClusterAlgorithm(CLUSTER_ALGORITHM_OPTIONS);
    const input = {
      map,
      markers,
      mapCanvasProjection: {} as google.maps.MapCanvasProjection,
    };

    expect(algorithm.calculate(input).clusters.map((cluster) => cluster.markers.length))
      .toEqual([2]);
    zoom = 11;
    expect(algorithm.calculate(input).clusters.map((cluster) => cluster.markers.length))
      .toEqual([1, 1]);
    zoom = 10;
    expect(algorithm.calculate(input).clusters.map((cluster) => cluster.markers.length))
      .toEqual([2]);
  });
});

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
