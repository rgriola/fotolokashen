import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SharedLocationClient from "./SharedLocationClient";

type SharedLocation = ComponentProps<typeof SharedLocationClient>["location"];

function renderShare(overrides: Partial<SharedLocation> = {}) {
  const location: SharedLocation = {
    expiresAt: "2026-12-10T12:00:00.000Z",
    name: "Riverside Stage",
    details: null,
    caption: null,
    productionNotes: null,
    productionDate: null,
    address: "100 River Road",
    lat: 41.5,
    lng: -72.4,
    type: "Outdoor",
    access: null,
    entryPoint: null,
    parking: null,
    bestTimeOfDay: null,
    indoorOutdoor: null,
    operatingHours: null,
    permitRequired: false,
    permitCost: null,
    restrictions: null,
    photos: [],
    ...overrides,
  };

  return renderToStaticMarkup(
    createElement(SharedLocationClient, {
      location,
      appUrl: "https://fotolokashen.com",
      token: "test-token",
    }),
  );
}

describe("shared location details", () => {
  it("renders the selected share fields", () => {
    const markup = renderShare({
      details: "Open field beside the river.",
      caption: "Shared by the location owner.",
      productionNotes: "Use the south entrance.",
      productionDate: "2026-12-01T00:00:00.000Z",
      access: "Call on arrival",
      entryPoint: "South gate",
      parking: "Lot B",
      bestTimeOfDay: "Golden hour",
      indoorOutdoor: "Outdoor",
      operatingHours: "6am to 10pm",
      permitRequired: true,
      permitCost: 125,
      restrictions: "No amplified sound",
    });

    for (const value of [
      "Open field beside the river.",
      "Shared by the location owner.",
      "Use the south entrance.",
      "December 1, 2026",
      "Call on arrival",
      "South gate",
      "Lot B",
      "Golden hour",
      "Outdoor",
      "6am to 10pm",
      "$125",
      "No amplified sound",
    ]) {
      expect(markup).toContain(value);
    }

    expect(markup).toContain("Details");
    expect(markup).toContain("Caption");
    expect(markup).toContain("Production notes");
    expect(markup).toContain("Logistics");
    expect(markup).toContain("Permits");
    expect(markup).toContain("Production date");
    expect(markup).toContain("Open in App");
    expect(markup).not.toContain("contactPerson");
    expect(markup).not.toContain("contactPhone");
  });

  it("hides empty optional sections and still shows the permit answer", () => {
    const markup = renderShare();

    expect(markup).not.toContain("Details");
    expect(markup).not.toContain("Caption");
    expect(markup).not.toContain("Production notes");
    expect(markup).not.toContain("Logistics");
    expect(markup).not.toContain("Production date");
    expect(markup).toContain("No");
  });
});
