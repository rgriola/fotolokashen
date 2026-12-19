import { metric } from "@vercel/functions";
import { NextRequest } from "next/server";
import { apiError, apiResponse } from "@/lib/api-middleware";
import { getPublicSiteAssessment } from "@/lib/public-site-assessment";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { siteAssessmentReadsEnabled } from "@/lib/site-assessment-read";
import { getSignedPhotoVariants } from "@/lib/storage";

function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.PUBLIC_READ,
      keyPrefix: "public-assessment-access",
    });
    if (limited) {
      outcome = "limited";
      return noStore(limited);
    }
    const idText = (await params).id;
    const id = Number(idText);
    if (!siteAssessmentReadsEnabled() || !/^[1-9]\d*$/.test(idText) ||
        !Number.isSafeInteger(id) || id > 2147483647) {
      outcome = "unavailable";
      return noStore(apiError("Assessment unavailable", 404));
    }
    const save = await getPublicSiteAssessment(id);
    if (!save) {
      outcome = "unavailable";
      return noStore(apiError("Assessment unavailable", 404));
    }
    const { location } = save;
    const photo = location.photos[0];
    outcome = "success";
    return noStore(apiResponse({
      name: location.name,
      address: location.address,
      siteAssessment: location.siteAssessment,
      photoUrl: photo ? getSignedPhotoVariants(photo.imagekitFilePath)?.gallery ?? null : null,
    }));
  } catch (error) {
    console.error("Could not verify public assessment access:", error);
    return noStore(apiError("Could not verify assessment access", 500));
  } finally {
    metric("site_assessment.access_checks", 1, { outcome });
    metric("site_assessment.access_check_duration_ms", performance.now() - startedAt, { outcome });
  }
}
