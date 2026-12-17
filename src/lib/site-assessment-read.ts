import type { Prisma } from "@prisma/client";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import { locationReadAccess } from "@/lib/location-read-access";
import type { PublicUser } from "@/types/user";

export const siteAssessmentSelect = {
  lighting: true,
  power: true,
  facilities: true,
  camera: true,
  parking: true,
  lodging: true,
  access: true,
  entryPoint: true,
  operatingHours: true,
} satisfies Prisma.SiteAssessmentSelect;

export function siteAssessmentReadsEnabled() {
  return process.env.FEATURE_SITE_ASSESSMENT_READS === "true";
}

export async function visibleSiteAssessments(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: Pick<PublicUser, "id" | "isAdmin">,
) {
  const startedAt = performance.now();
  try {
    const { assessmentIds } = await locationReadAccess(locations, viewer);
    const assessments = assessmentIds.size
      ? await prisma.siteAssessment.findMany({
          where: { locationId: { in: [...assessmentIds] } },
          select: { locationId: true, ...siteAssessmentSelect },
        })
      : [];
    metric("site_assessment.social_reads", 1, { outcome: "success" });
    return new Map(
      assessments.map(({ locationId, ...assessment }) => [
        locationId,
        assessment,
      ]),
    );
  } catch (error) {
    metric("site_assessment.social_reads", 1, { outcome: "error" });
    throw error;
  } finally {
    metric(
      "site_assessment.social_read_duration_ms",
      performance.now() - startedAt,
    );
  }
}
