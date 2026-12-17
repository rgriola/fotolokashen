import type { Prisma } from "@prisma/client";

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
