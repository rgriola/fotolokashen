import { apiError } from "@/lib/api-middleware";

/** Retired: uploads must pass through the server-mediated photo pipeline. */
export async function POST() {
  return apiError(
    "Direct uploads are no longer supported. Update your app and try again.",
    410,
    "DIRECT_UPLOAD_DISABLED",
  );
}
