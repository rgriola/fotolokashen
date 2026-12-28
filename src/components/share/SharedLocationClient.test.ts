import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShareLinkDetails, ShareLinkPreview } from "@/lib/share-links";
import { loadSharedLocation, SharedLocationDetails } from "./SharedLocationClient";
import { loadSharedPanel } from "./SharedLocationPanel";

const auth = vi.hoisted(() => ({
  user: null as object | null,
  isLoading: false,
  isError: false,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const preview: ShareLinkPreview = {
  view: "preview",
  expiresAt: "2026-12-10T12:00:00.000Z",
  name: "Riverside Stage",
  productionNotes: "Use the south entrance.",
  address: "100 River Road",
  photos: [],
};
const full: ShareLinkDetails = {
  ...preview,
  view: "full",
  details: "Open field beside the river.",
  caption: null,
  productionDate: "2026-12-31T00:00:00.000Z",
  lat: 41.5,
  lng: -72.4,
  type: "Outdoor",
  access: "Call on arrival",
  entryPoint: null,
  parking: null,
  bestTimeOfDay: null,
  indoorOutdoor: null,
  operatingHours: null,
  permitRequired: true,
  permitCost: 125,
  restrictions: null,
  contactPerson: "Location manager",
  contactPhone: null,
  contacts: [],
  siteAssessment: {
    lighting: "Natural light",
    power: null,
    facilities: null,
    camera: null,
    parking: null,
    lodging: "Nearby hotel",
    access: null,
    entryPoint: null,
    operatingHours: null,
  },
};

function renderShare(location: ShareLinkPreview | ShareLinkDetails) {
  return renderToStaticMarkup(
    createElement(SharedLocationDetails, { location, token: "test-token" }),
  );
}

afterEach(() => {
  auth.user = null;
  auth.isLoading = false;
  auth.isError = false;
  vi.unstubAllGlobals();
});

describe("shared location", () => {
  it("does not display the stored indoor/outdoor classification", () => {
    const markup = renderShare({ ...full, indoorOutdoor: "indoor" });
    expect(markup).not.toContain("Indoor / outdoor");
    expect(markup).not.toContain(">indoor<");
  });

  it("loads the owner's own save for shared-panel actions", async () => {
    const share = {
      ...full,
      ownerSaveId: 18,
      panel: { id: 1, createdBy: 7 },
    };
    const userSave = {
      id: 18,
      userId: 7,
      locationId: 1,
      location: { id: 1, createdBy: 7, name: "Owner location" },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ share }))
      .mockResolvedValueOnce(Response.json({ userSave }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadSharedPanel("token", new AbortController().signal);
    expect(result.ownerLocation).toMatchObject({
      id: 1,
      userSave: { id: 18, userId: 7 },
    });
    expect(fetchMock.mock.calls[1][0]).toBe("/api/locations/18");
  });

  it("keeps follower panels read-only without fetching an owner save", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ share: { ...full, panel: { id: 1, createdBy: 7 } } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadSharedPanel("token", new AbortController().signal);
    expect(result.ownerLocation).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("fails closed when the owner save is unavailable or belongs to another location", async () => {
    const share = { ...full, ownerSaveId: 18, panel: { id: 1, createdBy: 7 } };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ share }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ share }))
      .mockResolvedValueOnce(Response.json({
        userSave: { id: 18, userId: 7, locationId: 2, location: { id: 2, createdBy: 7 } },
      }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadSharedPanel("token", new AbortController().signal)).rejects.toThrow("404");
    await expect(loadSharedPanel("token", new AbortController().signal)).rejects.toThrow("Invalid owner location");
  });

  it("uses an anonymous preview only when legal acceptance is required", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: "TERMS_ACCEPTANCE_REQUIRED" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ share: preview }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadSharedLocation("token", new AbortController().signal)).resolves.toEqual(preview);
    expect(fetchMock.mock.calls[1][1].credentials).toBe("omit");
  });

  it("does not bypass other access failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ code: "FORBIDDEN" }, { status: 403 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadSharedLocation("token", new AbortController().signal)).rejects.toThrow("403");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("shows a limited preview without maps, logistics, or a photo fallback", () => {
    const markup = renderShare(preview);
    expect(markup).toContain("Riverside Stage");
    expect(markup).toContain("100 River Road");
    expect(markup).toContain("Use the south entrance.");
    expect(markup).toContain("Sign in");
    for (const value of [
      "maps.googleapis.com",
      "Directions",
      "Logistics",
      "Permits",
      "Site assessment",
    ]) {
      expect(markup).not.toContain(value);
    }
  });

  it.each(["America/New_York", "Pacific/Kiritimati", "UTC"])(
    "renders authorized details and the correct production date in %s",
    (timeZone) => {
      const previousTimeZone = process.env.TZ;
      try {
        process.env.TZ = timeZone;
        const markup = renderShare(full);
        for (const value of [
          "December 31, 2026",
          "Natural light",
          "Nearby hotel",
          "Location manager",
          "Call on arrival",
          "$125",
        ]) {
          expect(markup).toContain(value);
        }
        expect(markup).toContain("/map?lat=41.5&amp;lng=-72.4");
      } finally {
        if (previousTimeZone === undefined) delete process.env.TZ;
        else process.env.TZ = previousTimeZone;
      }
    },
  );

  it("does not promise more access to signed-in viewers denied full details", () => {
    auth.user = {
      termsAcceptedAt: "2026-01-01",
      privacyAcceptedAt: "2026-01-01",
      termsVersion: "1.0",
      privacyVersion: "1.0",
    };
    const markup = renderShare(preview);
    expect(markup).toContain("does not have access");
    expect(markup).not.toContain("Sign in");
  });
});
