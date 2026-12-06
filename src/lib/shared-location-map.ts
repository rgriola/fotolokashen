export function sharedLocationMapUrl(lat: number, lng: number): string {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    zoom: "17",
    shared: "1",
  });
  return `/map?${params}`;
}

export function sharedLocationMapPin(
  params: Pick<URLSearchParams, "get">,
): { lat: number; lng: number } | null {
  if (params.get("shared") !== "1") return null;
  const lat = params.get("lat");
  const lng = params.get("lng");
  if (!lat?.trim() || !lng?.trim()) return null;
  const position = { lat: Number(lat), lng: Number(lng) };
  if (
    !Number.isFinite(position.lat) ||
    !Number.isFinite(position.lng) ||
    Math.abs(position.lat) > 90 ||
    Math.abs(position.lng) > 180
  ) {
    return null;
  }
  return position;
}
