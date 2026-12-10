import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SharedLocationClient from "./SharedLocationClient";

const auth = vi.hoisted(() => ({
  user: null as object | null,
  isLoading: false,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));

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
  it.each(["America/New_York", "Pacific/Kiritimati", "UTC"])(
    "displays the production calendar date in %s",
    (timeZone) => {
      const previousTimeZone = process.env.TZ;
      try {
        process.env.TZ = timeZone;
        const markup = renderShare({
          productionDate: "2026-12-31T00:00:00.000Z",
        });
        expect(markup).toContain("December 31, 2026");
      } finally {
        if (previousTimeZone === undefined) delete process.env.TZ;
        else process.env.TZ = previousTimeZone;
      }
    },
  );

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

  it("sends a signed-out viewer to sign in and then to the shared map", () => {
    auth.user = null;
    const markup = renderShare();
    expect(markup).toContain(
      'href="/login?returnUrl=%2Fmap%3Flat%3D41.5%26lng%3D-72.4%26zoom%3D17%26shared%3D1"',
    );
    expect(markup).toContain("View 100 River Road on the fotolokashen map");
  });

  it("links a signed-in viewer directly to the shared map", () => {
    auth.user = {};
    const markup = renderShare();
    expect(markup).toContain(
      'href="/map?lat=41.5&amp;lng=-72.4&amp;zoom=17&amp;shared=1"',
    );
    auth.user = null;
  });

  it("does not navigate until authentication has been checked", () => {
    auth.isLoading = true;
    const markup = renderShare();
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).not.toContain('href="/login?returnUrl=');
    auth.isLoading = false;
  });
});
