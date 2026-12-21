import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import { siteAssessmentSelect } from "@/lib/site-assessment-read";
import { locationPrivacyCeilingsEnabled } from "@/lib/location-visibility";

export async function getPublicSiteAssessment(locationId: number) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const save = await prisma.userSave.findFirst({
      where: {
        locationId,
        visibility: "public",
        user: {
          isActive: true,
          deletedAt: null,
          ...(locationPrivacyCeilingsEnabled() && { profileVisibility: "public" }),
          createdLocations: { some: { id: locationId } },
        },
      },
      select: {
        location: {
          select: {
            name: true,
            address: true,
            siteAssessment: { select: siteAssessmentSelect },
            photos: {
              where: { isPrimary: true },
              take: 1,
              orderBy: { uploadedAt: "asc" },
              select: { imagekitFilePath: true },
            },
          },
        },
      },
    });
    outcome = save ? "success" : "unavailable";
    return save;
  } finally {
    metric("site_assessment.public_page_reads", 1, { outcome });
    metric("site_assessment.public_page_read_duration_ms", performance.now() - startedAt, { outcome });
  }
}
