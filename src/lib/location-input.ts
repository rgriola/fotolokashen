/**
 * Shared JSON create/edit validation. Omitted fields stay omitted; nullable
 * fields accept empty text or null to clear without truncating submitted text.
 */
import { z } from "zod";
import { sanitizeUserInput, sanitizeArray } from "@/lib/sanitize";
import { VALIDATION_CONFIG } from "@/lib/validation-config";

const limits = VALIDATION_CONFIG.location;
const text = (max?: number) => {
  const value = max === undefined ? z.string() : z.string().max(max);
  return value
    .nullable()
    .transform((input) =>
      input === null ? null : sanitizeUserInput(input) || null,
    )
    .optional();
};
const requiredText = (max: number) =>
  z
    .string()
    .max(max)
    .transform(sanitizeUserInput)
    .pipe(z.string().min(1))
    .optional();
// Production dates are calendar days; legacy datetime inputs keep their written day.
const date = z
  .union([z.iso.date(), z.iso.datetime({ offset: true, local: true })])
  .transform((value) => new Date(`${value.slice(0, 10)}T00:00:00.000Z`));

export const locationInputSchema = z.object({
  name: requiredText(limits.name.max),
  address: requiredText(limits.address.max),
  type: text(),
  rating: z.number().min(0).max(5).nullable().optional(),
  productionDate: z
    .union([date, z.literal("").transform(() => null), z.null()])
    .optional(),
  productionNotes: text(limits.notes.max),
  details: text(limits.details.max),
  entryPoint: text(),
  parking: text(),
  access: text(),
  indoorOutdoor: z
    .union([
      z.enum(["indoor", "outdoor", "both"]),
      z.literal("").transform(() => null),
      z.null(),
    ])
    .optional(),
  operatingHours: text(limits.operatingHours.max),
  contactPerson: text(limits.contactPerson.max),
  contactPhone: text(limits.contactPhone.max),
  permitRequired: z.boolean().optional(),
  permitCost: z.number().nonnegative().nullable().optional(),
  restrictions: text(limits.restrictions.max),
  bestTimeOfDay: text(limits.bestTimeOfDay.max),
});

export const siteAssessmentInputSchema = z
  .object({
    lighting: text(2000),
    power: text(2000),
    facilities: text(2000),
    camera: text(2000),
    parking: text(200),
    lodging: text(2000),
    access: text(200),
    entryPoint: text(200),
    operatingHours: text(limits.operatingHours.max),
  })
  .strict()
  .optional();

export const overlappingAssessmentFields = [
  "parking",
  "access",
  "entryPoint",
  "operatingHours",
] as const;

export function mergeAssessmentInput(
  location: z.output<typeof locationInputSchema>,
  assessment: z.output<typeof siteAssessmentInputSchema>,
) {
  const legacy = { ...location };
  const changes = { ...assessment };
  for (const field of overlappingAssessmentFields) {
    const oldValue = location[field];
    const newValue = assessment?.[field];
    if (
      oldValue !== undefined &&
      newValue !== undefined &&
      oldValue !== newValue
    ) {
      return { success: false, error: `Conflicting ${field} values` } as const;
    }
    const value = newValue !== undefined ? newValue : oldValue;
    if (value !== undefined) {
      legacy[field] = value;
      changes[field] = value;
    }
  }
  return { success: true, location: legacy, assessment: changes } as const;
}

export const locationTagsSchema = z
  .array(
    z
      .string()
      .min(VALIDATION_CONFIG.tags.minLength)
      .max(VALIDATION_CONFIG.tags.maxLength),
  )
  .max(VALIDATION_CONFIG.tags.maxCount)
  .nullable()
  .transform((tags) => sanitizeArray(tags))
  .optional();

export function isJsonObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
