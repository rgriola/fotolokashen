export function profileLocationMapHref(location: {
  id: number;
  lat: number;
  lng: number;
}): string {
  const params = new URLSearchParams({
    lat: String(location.lat),
    lng: String(location.lng),
    zoom: "17",
    locationId: String(location.id),
  });

  return `/map?${params.toString()}`;
}
