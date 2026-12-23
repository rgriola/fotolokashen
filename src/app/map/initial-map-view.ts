type InitialGpsResult =
  | { status: "available"; position: { lat: number; lng: number } }
  | { status: "unavailable" };

export function getUrlMapPosition(
  params: Pick<URLSearchParams, "get">,
): { lat: number; lng: number } | null {
  const lat = params.get("lat");
  const lng = params.get("lng");
  if (!lat?.trim() || !lng?.trim()) return null;
  const position = { lat: Number(lat), lng: Number(lng) };
  if (
    !Number.isFinite(position.lat) ||
    !Number.isFinite(position.lng) ||
    Math.abs(position.lat) > 90 ||
    Math.abs(position.lng) > 180
  ) return null;
  return position;
}

export function getInitialMapView(
  params: Pick<URLSearchParams, "get">,
  gpsPosition: { lat: number; lng: number } | null,
): { center: { lat: number; lng: number }; zoom: number } {
  const urlPosition = getUrlMapPosition(params);
  if (urlPosition) {
    const zoomText = params.get("zoom");
    const zoom = zoomText?.trim() ? Number(zoomText) : NaN;
    return { center: urlPosition, zoom: Number.isFinite(zoom) ? zoom : 17 };
  }
  if (gpsPosition) return { center: gpsPosition, zoom: 15 };
  return { center: { lat: 40.7128, lng: -74.006 }, zoom: 12 };
}

export function getInitialGpsPosition(
  browser: Pick<Navigator, "permissions" | "geolocation">,
  signal: AbortSignal,
): Promise<InitialGpsResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: InitialGpsResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      resolve(result);
    };
    const cancel = () => finish({ status: "unavailable" });
    const timer = setTimeout(cancel, 5000);

    if (signal.aborted || !browser.permissions?.query || !browser.geolocation) {
      cancel();
      return;
    }

    signal.addEventListener("abort", cancel, { once: true });
    let permissionRequest: Promise<PermissionStatus>;
    try {
      permissionRequest = browser.permissions.query({ name: "geolocation" });
    } catch (error) {
      console.warn("Unable to check browser location permission:", error);
      cancel();
      return;
    }

    permissionRequest.then(
      (permission) => {
        if (settled) return;
        if (permission.state !== "granted") {
          cancel();
          return;
        }

        try {
          browser.geolocation.getCurrentPosition(
            ({ coords }) => finish({
              status: "available",
              position: { lat: coords.latitude, lng: coords.longitude },
            }),
            (error) => {
              console.warn("Unable to determine initial map location:", error.message);
              cancel();
            },
            { timeout: 4000, maximumAge: 60_000 },
          );
        } catch (error) {
          console.warn("Unable to determine initial map location:", error);
          cancel();
        }
      },
      (error: unknown) => {
        console.warn("Unable to check browser location permission:", error);
        cancel();
      },
    );
  });
}
