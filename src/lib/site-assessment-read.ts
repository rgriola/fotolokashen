import type { Prisma } from "@prisma/client";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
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

export async function readableAssessmentLocationIds(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: Pick<PublicUser, "id" | "isAdmin">,
): Promise<Set<number>> {
  const startedAt = performance.now();
  try {
    const readable = new Set(
      locations
        .filter((location) => viewer.isAdmin || location.createdBy === viewer.id)
        .map((location) => location.id),
    );
    const otherLocations = locations.filter(
      (location) => !readable.has(location.id),
    );

    if (otherLocations.length > 0) {
      const creatorSaves = await prisma.userSave.findMany({
        where: {
          OR: otherLocations.map((location) => ({
            locationId: location.id,
            userId: location.createdBy,
            OR: [
              { visibility: "public" },
              {
                visibility: "following",
                user: { following: { some: { followingId: viewer.id } } },
              },
            ],
          })),
        },
        select: { locationId: true },
      });
      for (const save of creatorSaves) readable.add(save.locationId);
    }

    metric("site_assessment.access_checks", 1, { outcome: "success" });
    return readable;
  } catch (error) {
    metric("site_assessment.access_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("site_assessment.access_duration_ms", performance.now() - startedAt);
  }
}
