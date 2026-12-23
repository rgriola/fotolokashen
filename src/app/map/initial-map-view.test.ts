import { afterEach, describe, expect, it, vi } from "vitest";
import { getInitialGpsPosition, getInitialMapView } from "./initial-map-view";

describe("initial map view", () => {
  it("uses explicit URL coordinates before GPS, including zero", () => {
    const params = new URLSearchParams("lat=0&lng=-74&zoom=17");
    expect(getInitialMapView(params, { lat: 10, lng: 20 })).toEqual({
      center: { lat: 0, lng: -74 },
      zoom: 17,
    });
  });

  it("uses GPS when the URL has no valid coordinates", () => {
    const params = new URLSearchParams("lat=91&lng=20");
    expect(getInitialMapView(params, { lat: 0, lng: 20 })).toEqual({
      center: { lat: 0, lng: 20 },
      zoom: 15,
    });
  });

  it("falls back to the existing default without GPS or URL coordinates", () => {
    expect(getInitialMapView(new URLSearchParams(), null)).toEqual({
      center: { lat: 40.7128, lng: -74.006 },
      zoom: 12,
    });
  });
});

describe("initial GPS permission", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses coordinates only when browser permission is already granted", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 0, longitude: 12, accuracy: 10, altitude: null,
          altitudeAccuracy: null, heading: null, speed: null,
          toJSON: () => ({}),
        },
        timestamp: 0,
        toJSON: () => ({}),
      });
    });
    vi.stubGlobal("navigator", {
      permissions: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      geolocation: { getCurrentPosition },
    });
    await expect(getInitialGpsPosition(navigator, new AbortController().signal))
      .resolves.toEqual({ status: "available", position: { lat: 0, lng: 12 } });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
  });

  it.each(["prompt", "denied"])("never requests GPS when permission is %s", async (state) => {
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      permissions: { query: vi.fn().mockResolvedValue({ state }) },
      geolocation: { getCurrentPosition },
    });
    await expect(getInitialGpsPosition(navigator, new AbortController().signal))
      .resolves.toEqual({ status: "unavailable" });
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("falls back without requesting GPS if the permission check stalls", async () => {
    vi.useFakeTimers();
    const getCurrentPosition = vi.fn();
    let resolvePermission: ((value: { state: string }) => void) | undefined;
    vi.stubGlobal("navigator", {
      permissions: {
        query: () => new Promise((resolve) => { resolvePermission = resolve; }),
      },
      geolocation: { getCurrentPosition },
    });
    const result = getInitialGpsPosition(navigator, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toEqual({ status: "unavailable" });
    resolvePermission?.({ state: "granted" });
    await Promise.resolve();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("does not start a location request after cancellation", async () => {
    let resolvePermission: ((value: { state: string }) => void) | undefined;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      permissions: {
        query: () => new Promise((resolve) => { resolvePermission = resolve; }),
      },
      geolocation: { getCurrentPosition },
    });
    const controller = new AbortController();
    const result = getInitialGpsPosition(navigator, controller.signal);
    controller.abort();
    await expect(result).resolves.toEqual({ status: "unavailable" });
    resolvePermission?.({ state: "granted" });
    await Promise.resolve();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("falls back when the browser cannot check permission", async () => {
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    await expect(getInitialGpsPosition(navigator, new AbortController().signal))
      .resolves.toEqual({ status: "unavailable" });
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("falls back when geolocation fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("navigator", {
      permissions: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
      geolocation: {
        getCurrentPosition: vi.fn((_success, failure) => failure({ message: "Unavailable" })),
      },
    });
    await expect(getInitialGpsPosition(navigator, new AbortController().signal))
      .resolves.toEqual({ status: "unavailable" });
  });
});
