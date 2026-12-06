import { describe, expect, it } from "vitest";
import {
  sharedLocationMapPin,
  sharedLocationMapUrl,
} from "./shared-location-map";

describe("shared location map", () => {
  it("preserves coordinates including zero", () => {
    const url = new URL(
      sharedLocationMapUrl(0, -72.4),
      "https://fotolokashen.com",
    );
    expect(sharedLocationMapPin(url.searchParams)).toEqual({
      lat: 0,
      lng: -72.4,
    });
  });

  it("rejects absent, invalid and out-of-range shared coordinates", () => {
    for (const search of [
      "lat=1&lng=2",
      "shared=1&lat=&lng=2",
      "shared=1&lat=NaN&lng=2",
      "shared=1&lat=91&lng=2",
      "shared=1&lat=1&lng=181",
    ]) {
      expect(sharedLocationMapPin(new URLSearchParams(search))).toBeNull();
    }
  });
});
