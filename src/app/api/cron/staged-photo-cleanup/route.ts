/** Authenticated Vercel Cron entry point for tracked, unassociated uploads only. */
import { NextRequest } from "next/server";
import { apiError, apiResponse } from "@/lib/api-middleware";
import { processExpiredStagedPhotos } from "@/lib/staged-photo-uploads";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return apiError("Cleanup worker is not configured", 503);
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return apiError("Unauthorized cron request", 401, "CRON_UNAUTHORIZED");
  }
  try {
    const counts = await processExpiredStagedPhotos();
    const failed =
      counts.failed > 0 || counts.unresolved > 0 || counts.remaining > 0;
    if (failed)
      console.error("[StagedPhotoCleanup] Operator attention required", counts);
    return apiResponse(counts, failed ? 503 : 200);
  } catch {
    console.error("[StagedPhotoCleanup] Worker failed");
    return apiError("Photo cleanup failed", 503);
  }
}
