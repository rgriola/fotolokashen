import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Location } from "@/types/location";
import { LocationDetailPanel } from "./LocationDetailPanel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../locations/PhotoGallery", () => ({ PhotoGallery: () => null }));
const mocks = vi.hoisted(() => ({ publicLocation: vi.fn() }));
vi.mock("@/hooks/usePublicLocation", () => ({
  usePublicLocation: mocks.publicLocation,
}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "");
  mocks.publicLocation.mockReturnValue({ data: null, isFetching: false, isError: false });
});
afterEach(() => vi.unstubAllEnvs());

const location: Location = {
  id: 1,
  placeId: "test-place",
  name: "Test stage",
  address: "100 Example Road",
  lat: 1,
  lng: 2,
  type: null,
  street: null,
  number: null,
  city: null,
  state: null,
  zipcode: null,
  productionNotes: null,
  details: null,
  entryPoint: null,
  parking: null,
  access: null,
  photoUrls: null,
  rating: null,
  isPermanent: false,
  permitRequired: false,
  permitCost: null,
  contactPerson: null,
  contactPhone: null,
  operatingHours: null,
  restrictions: null,
  indoorOutdoor: null,
  bestTimeOfDay: null,
  createdBy: 1,
  lastModifiedBy: null,
  lastModifiedAt: null,
  productionDate: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  siteAssessment: {
    lighting: "Soft lighting",
    power: null,
    facilities: null,
    camera: "Tripod space",
    lodging: "Nearby hotel",
    parking: "Lot B",
    access: "Ring bell",
    entryPoint: "South gate",
    operatingHours: "9 to 5",
  },
};

function renderLocation(value: Location) {
  return renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(LocationDetailPanel, {
        location: value,
        source: "public",
        canEdit: false,
        verifyAssessment: false,
      }),
    ),
  );
}

describe("location assessment details", () => {
  it("does not display the stored indoor/outdoor classification", () => {
    const markup = renderLocation({ ...location, indoorOutdoor: "indoor" });
    expect(markup).not.toContain("Environment");
    expect(markup).not.toContain(">indoor<");
  });

  it("displays authorized assessment and logistics fields from social responses", () => {
    const markup = renderLocation(location);
    for (const value of [
      "Soft lighting",
      "Tripod space",
      "Nearby hotel",
      "Lot B",
      "Ring bell",
      "South gate",
      "9 to 5",
    ]) {
      expect(markup).toContain(value);
    }
  });

  it("does not display assessment data when the response redacts it", () => {
    const markup = renderLocation({ ...location, siteAssessment: null });
    expect(markup).not.toContain("Soft lighting");
    expect(markup).not.toContain("Lot B");
    expect(markup).not.toContain("Nearby hotel");
  });

  it("displays authorized contacts in a shared location panel", () => {
    const markup = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(LocationDetailPanel, {
          location,
          source: "friend",
          canEdit: false,
          verifyAssessment: false,
          sharedContacts: [{
            name: "Location manager",
            role: "Manager",
            email: "manager@example.test",
            phone: null,
            notes: "Call before arriving",
          }],
        }),
      ),
    );
    expect(markup).toContain("Location manager");
    expect(markup).toContain("manager@example.test");
    expect(markup).toContain("Call before arriving");
    expect(markup).toContain("Soft lighting");
  });

  it("offers a public URL and displays authorized contacts after verification", () => {
    mocks.publicLocation.mockReturnValue({
      isFetching: false,
      isError: false,
      data: {
        id: 1,
        lat: 1,
        lng: 2,
        contactPerson: "Trusted contact",
        contactPhone: null,
        contacts: [],
      },
    });
    const markup = renderLocation(location);
    expect(markup).toContain('aria-label="Copy public location URL"');
    expect(markup).toContain("Trusted contact");
  });

  it("hides the public URL and contacts when access is restricted or unverified", () => {
    expect(renderLocation(location)).not.toContain('aria-label="Copy public location URL"');
    mocks.publicLocation.mockReturnValue({
      isFetching: false,
      isError: true,
      data: { id: 1, contactPerson: "Trusted contact" },
    });
    const markup = renderLocation(location);
    expect(markup).not.toContain('aria-label="Copy public location URL"');
    expect(markup).not.toContain("Trusted contact");
    expect(markup).toContain("Unable to verify whether a public location URL is available");
  });
});
