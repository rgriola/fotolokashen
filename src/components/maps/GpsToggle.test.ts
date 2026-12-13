import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GpsToggle } from "./GpsToggle";

describe("GpsToggle", () => {
  it("shows the compact prompt when GPS is off", () => {
    const markup = renderToStaticMarkup(
      createElement(GpsToggle, {
        enabled: false,
        location: null,
        onToggle: vi.fn(),
        rightPanelOpen: false,
      }),
    );

    expect(markup).toContain("Toggle GPS");
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).not.toContain("Lat:");
  });

  it("shows rounded coordinates, including zero, when GPS is on", () => {
    const markup = renderToStaticMarkup(
      createElement(GpsToggle, {
        enabled: true,
        location: { lat: 0, lng: -74.0064 },
        onToggle: vi.fn(),
        rightPanelOpen: false,
      }),
    );

    expect(markup).toContain("Lat: 0.000");
    expect(markup).toContain("Lng: -74.006");
    expect(markup).toContain('aria-pressed="true"');
  });
});
