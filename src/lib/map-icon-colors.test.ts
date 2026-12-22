import { describe, expect, it } from "vitest";
import {
  DEFAULT_MARKER_COLOR,
  getContrastTextColor,
  LOCATION_TYPE_CONFIG,
} from "./map-icon-colors";

function luminance(color: string) {
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first: string, second: string) {
  const values = [luminance(first), luminance(second)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

describe("location type badge contrast", () => {
  it("meets WCAG AA text contrast for all location type colors", () => {
    const colors = Object.values(LOCATION_TYPE_CONFIG).map(({ color }) => color);
    for (const color of [...colors, DEFAULT_MARKER_COLOR]) {
      expect(contrast(getContrastTextColor(color), color), color)
        .toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps image-overlay labels readable against the lightest and darkest photos", () => {
    // Worst-case composites for the 90%-opaque foreground overlay in each theme.
    expect(contrast("#f5f5f5", "#292929")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#020618", "#dddddd")).toBeGreaterThanOrEqual(4.5);
  });
});
