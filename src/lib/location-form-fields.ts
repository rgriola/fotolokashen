import * as z from "zod";
import {
  DEFAULT_INDOOR_OUTDOOR,
  indoorOutdoorSchema,
} from "@/lib/form-constants";
import { sanitizeUserInput } from "@/lib/sanitize";
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import type { Location } from "@/types/location";

export const locationNotesSchema = (label: string) =>
  z
    .string()
    .max(
      VALIDATION_CONFIG.location.notes.max,
      `${label} must be ${VALIDATION_CONFIG.location.notes.max} characters or less`,
    )
    .transform(sanitizeUserInput)
    .optional();

const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max, `${label} must be ${max} characters or less`)
    .transform(sanitizeUserInput)
    .optional();

export const locationAdditionalFieldsSchema = z.object({
  indoorOutdoor: indoorOutdoorSchema,
  details: locationNotesSchema("Location details"),
  operatingHours: optionalText(
    VALIDATION_CONFIG.location.operatingHours.max,
    "Operating hours",
  ),
  contactPerson: optionalText(
    VALIDATION_CONFIG.location.contactPerson.max,
    "Contact person",
  ),
  contactPhone: optionalText(
    VALIDATION_CONFIG.location.contactPhone.max,
    "Contact phone",
  ),
  permitRequired: z.boolean().optional(),
  permitCost: z
    .number()
    .finite()
    .min(0, "Permit cost cannot be negative")
    .nullable()
    .optional(),
  restrictions: optionalText(
    VALIDATION_CONFIG.location.restrictions.max,
    "Restrictions",
  ),
  bestTimeOfDay: optionalText(
    VALIDATION_CONFIG.location.bestTimeOfDay.max,
    "Best time of day",
  ),
});

export type LocationAdditionalFields = z.infer<
  typeof locationAdditionalFieldsSchema
>;

export function parsePermitCost(value: unknown): number | null {
  return value === "" || value === null || value === undefined
    ? null
    : Number(value);
}

export function locationAdditionalFieldDefaults(
  location?: Location,
): LocationAdditionalFields {
  const environment = location?.indoorOutdoor;
  return {
    indoorOutdoor:
      environment === "indoor" ||
      environment === "outdoor" ||
      environment === "both"
        ? environment
        : DEFAULT_INDOOR_OUTDOOR,
    details: location?.details ?? "",
    operatingHours: location?.operatingHours ?? "",
    contactPerson: location?.contactPerson ?? "",
    contactPhone: location?.contactPhone ?? "",
    permitRequired: location?.permitRequired ?? false,
    permitCost: location?.permitCost ?? null,
    restrictions: location?.restrictions ?? "",
    bestTimeOfDay: location?.bestTimeOfDay ?? "",
  };
}
