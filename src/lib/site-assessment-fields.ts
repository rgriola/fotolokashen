import type { SiteAssessment } from "@/types/location";

const ASSESSMENT_FIELDS = [
  ["lighting", "Lighting"],
  ["power", "Power"],
  ["facilities", "Facilities"],
  ["camera", "Camera Department"],
  ["parking", "Parking"],
  ["lodging", "Lodging"],
  ["access", "Access"],
  ["entryPoint", "Entry point"],
  ["operatingHours", "Hours"],
] as const satisfies readonly (readonly [keyof SiteAssessment, string])[];

export function siteAssessmentFields(
  assessment: SiteAssessment | null | undefined,
): [string, string][] {
  if (!assessment) return [];
  return ASSESSMENT_FIELDS.flatMap(([field, label]) => {
    const value = assessment[field];
    return value ? [[label, value] as [string, string]] : [];
  });
}
