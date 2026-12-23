import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GoogleMap as GoogleMapComponent,
  useJsApiLoader,
  useLoadScript,
} from "@react-google-maps/api";
import { GoogleMapsProvider, useGoogleMaps } from "@/lib/GoogleMapsProvider";
import { GoogleMap } from "@/components/maps/GoogleMap";
import { CreateLocationWithPhoto } from "@/components/locations/CreateLocationWithPhoto";
import { PhotoUploadWithGPS } from "@/components/photos/PhotoUploadWithGPS";

vi.mock("@react-google-maps/api", () => ({
  GoogleMap: vi.fn(() => null),
  useJsApiLoader: vi.fn(),
  useLoadScript: vi.fn(() => ({ isLoaded: false, loadError: undefined })),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));
vi.mock("@/hooks/useSiteAssessmentAvailability", () => ({
  useSiteAssessmentAvailability: () => ({ data: true, isError: false }),
}));
vi.mock("@/hooks/useSaveLocation", () => ({
  saveLocationRequest: vi.fn(),
}));
vi.mock("@/components/ui/ImageKitUploader", () => ({
  ImageKitUploader: () => null,
}));
vi.mock("@/components/locations/LocationFormFields", () => ({
  LocationFormFields: () => null,
}));

function renderPhotoWorkflows() {
  return renderToStaticMarkup(
    createElement(
      GoogleMapsProvider,
      null,
      createElement(
        Fragment,
        null,
        createElement(CreateLocationWithPhoto),
        createElement(PhotoUploadWithGPS, { onPhotoProcessed: vi.fn() }),
      ),
    ),
  );
}

describe("shared Maps loading", () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useJsApiLoader).mockReturnValue({
      isLoaded: false,
      loadError: undefined,
    });
  });

  it("uses only the shared loader while leaving photo forms visible during loading", () => {
    const markup = renderPhotoWorkflows();

    expect(useJsApiLoader).toHaveBeenCalledTimes(1);
    expect(useLoadScript).not.toHaveBeenCalled();
    expect(markup).toContain("Save Location");
    expect(markup).toContain("Photo Upload");
  });

  it("shows a Maps load failure in both photo workflows", () => {
    vi.mocked(useJsApiLoader).mockReturnValue({
      isLoaded: false,
      loadError: new Error("SDK request failed"),
    });

    const markup = renderPhotoWorkflows();

    expect(markup.match(/role="alert"/g)).toHaveLength(2);
    expect(markup.match(/Failed to load Google Maps/g)).toHaveLength(2);
  });

  it("rejects a Maps consumer outside its provider instead of remaining unloaded", () => {
    function MissingProvider() {
      useGoogleMaps();
      return null;
    }

    expect(() => renderToStaticMarkup(createElement(MissingProvider))).toThrow(
      "useGoogleMaps must be used within GoogleMapsProvider",
    );
  });

  it("renders the map loading state before the Google SDK exists", () => {
    vi.stubGlobal("google", undefined);

    const markup = renderToStaticMarkup(
      createElement(GoogleMapsProvider, null, createElement(GoogleMap)),
    );

    expect(markup).toContain("Loading map");
    expect(GoogleMapComponent).not.toHaveBeenCalled();
  });

  it("requests vector rendering without unsupported inline styles once the SDK loads", () => {
    vi.stubGlobal("google", { maps: { RenderingType: { VECTOR: "VECTOR" } } });
    vi.mocked(useJsApiLoader).mockReturnValue({
      isLoaded: true,
      loadError: undefined,
    });

    renderToStaticMarkup(
      createElement(GoogleMapsProvider, null, createElement(GoogleMap)),
    );

    const options = vi.mocked(GoogleMapComponent).mock.calls[0][0].options;
    expect(options).toMatchObject({
      renderingType: "VECTOR",
      isFractionalZoomEnabled: false,
      clickableIcons: true,
    });
    expect(options).not.toHaveProperty("styles");
  });
});
