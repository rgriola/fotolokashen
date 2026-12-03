import { apiError } from "@/lib/api-middleware";

/** Retired: client credentials cannot be scoped to an authorized asset. */
export async function GET() {
  return apiError(
    "Direct uploads are no longer supported. Update your app and try again.",
    410,
    "DIRECT_UPLOAD_DISABLED",
  );
}
