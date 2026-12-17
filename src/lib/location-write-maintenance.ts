import { apiError } from "@/lib/api-middleware";

export function locationWriteMaintenanceResponse() {
  if (process.env.LOCATION_WRITE_MAINTENANCE !== "true") return null;

  const response = apiError(
    "Location changes are temporarily unavailable. Please try again later.",
    503,
    "LOCATION_WRITE_MAINTENANCE",
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
