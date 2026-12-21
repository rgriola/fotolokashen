import { describe, expect, it } from "vitest";
import { profileLocationMapHref } from "./profile-location-navigation";

describe("profileLocationMapHref", () => {
  it("preserves the selected location ID and coordinates for map details", () => {
    expect(profileLocationMapHref({ id: 42, lat: 40.7, lng: -74.01 })).toBe(
      "/map?lat=40.7&lng=-74.01&zoom=17&locationId=42",
    );
  });
});
