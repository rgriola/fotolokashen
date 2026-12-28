import * as z from "zod";
import {
  DEFAULT_INDOOR_OUTDOOR,
  indoorOutdoorSchema,
} from "@/lib/form-constants";
import { sanitizeUserInput } from "@/lib/sanitize";
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import type { Location, UserSave } from "@/types/location";
import { TYPE_COLOR_MAP } from "@/lib/map-icon-colors";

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
    .string()
    .regex(/^[0-9]+(?:[.,][0-9]{1,2})?$/, "Enter a permit cost with up to 2 decimal places")
    .refine((value) => Number(value.replace(",", ".")) <= 99999.99, "Permit cost cannot exceed 99999.99"),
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

export function parsePermitCost(value: string): number {
  const valid = locationAdditionalFieldsSchema.shape.permitCost.parse(value);
  return Number(valid.replace(",", "."));
}

export function locationAdditionalFieldDefaults(
  location?: Location,
): LocationAdditionalFields {
  const environment = location?.indoorOutdoor;
  const cost = String(location?.permitCost ?? 0);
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
    permitCost: /^[0-9]+(?:\.[0-9]{1,2})?$/.test(cost)
      ? Number(cost).toFixed(2)
      : cost,
    restrictions: location?.restrictions ?? "",
    bestTimeOfDay: location?.bestTimeOfDay ?? "",
  };
}

export const siteAssessmentFormSchema = z.object({
  lighting: locationNotesSchema("Lighting"),
  power: locationNotesSchema("Power"),
  facilities: locationNotesSchema("Facilities"),
  camera: locationNotesSchema("Camera"),
  lodging: locationNotesSchema("Lodging"),
});
export type SiteAssessmentFormValues = z.infer<typeof siteAssessmentFormSchema>;

export function siteAssessmentChanges(
  values: SiteAssessmentFormValues,
  dirty: Partial<Record<keyof SiteAssessmentFormValues, boolean>>,
): SiteAssessmentFormValues {
  const result: SiteAssessmentFormValues = {};
  for (const field of [
    "lighting",
    "power",
    "facilities",
    "camera",
    "lodging",
  ] as const) {
    if (dirty[field]) result[field] = values[field] ?? "";
  }
  return result;
}

// Shared editable values; identifiers and coordinates belong to each workflow.
export const locationFormSchema = z.object({
  name: z
    .string()
    .min(1, "Location name is required")
    .max(
      VALIDATION_CONFIG.location.name.max,
      "Name must be 50 characters or less",
    )
    .transform(sanitizeUserInput),
  address: z.string().max(500).optional(),
  type: z.string().min(1, "Type is required"),
  ...locationAdditionalFieldsSchema.shape,
  productionDate: z.string().optional(),
  productionNotes: locationNotesSchema("Production notes"),
  entryPoint: optionalText(200, "Entry point"),
  parking: optionalText(200, "Parking info"),
  access: optionalText(200, "Access info"),
  siteAssessment: siteAssessmentFormSchema,
  isFavorite: z.boolean().optional(),
  personalRating: z.number().min(0).max(5).optional(),
  color: z.string().max(20).optional(),
});

export const createLocationFormSchema = locationFormSchema.extend({
  placeId: z.string().min(1, "Place ID is required").max(255),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  street: z.string().max(200).optional(),
  number: z.string().max(50).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  zipcode: z.string().max(20).optional(),
});

export const editLocationFormSchema = locationFormSchema
  .omit({
    details: true,
    bestTimeOfDay: true,
    personalRating: true,
    color: true,
  })
  .extend({ id: z.number() });

export function editLocationFormSchemaFor(location: Location) {
  const legacyText = (max: number, label: string, original: string | null) =>
    z
      .string()
      .refine((value) => value.length <= max || value === (original ?? ""), {
        message: `${label} must be ${max} characters or less`,
      })
      .transform(sanitizeUserInput)
      .optional();
  return editLocationFormSchema.extend({
    parking: legacyText(200, "Parking info", location.parking),
    access: legacyText(200, "Access info", location.access),
    entryPoint: legacyText(200, "Entry point", location.entryPoint),
    operatingHours: legacyText(
      VALIDATION_CONFIG.location.operatingHours.max,
      "Operating hours",
      location.operatingHours,
    ),
  });
}

export type LocationFormValues = z.infer<typeof locationFormSchema>;
export type CreateLocationFormValues = z.infer<typeof createLocationFormSchema>;
export type EditLocationFormValues = z.infer<typeof editLocationFormSchema>;

export function locationFormDefaults(
  location?: Location,
  userSave?: UserSave,
): LocationFormValues {
  return {
    name: location?.name ?? "",
    address: location?.address ?? "",
    type: location?.type ?? "",
    ...locationAdditionalFieldDefaults(location),
    productionDate: location?.productionDate
      ? new Date(location.productionDate).toISOString().slice(0, 10)
      : "",
    productionNotes: location?.productionNotes ?? "",
    parking: location?.parking ?? "",
    entryPoint: location?.entryPoint ?? "",
    access: location?.access ?? "",
    siteAssessment: {
      lighting: location?.siteAssessment?.lighting ?? "",
      power: location?.siteAssessment?.power ?? "",
      facilities: location?.siteAssessment?.facilities ?? "",
      camera: location?.siteAssessment?.camera ?? "",
      lodging: location?.siteAssessment?.lodging ?? "",
    },
    isFavorite: userSave?.isFavorite ?? false,
    personalRating: userSave?.personalRating ?? 0,
    color: userSave?.color ?? TYPE_COLOR_MAP[location?.type ?? ""] ?? "",
  };
}

export function createLocationFormDefaults(
  initialData?: Partial<CreateLocationFormValues>,
): CreateLocationFormValues {
  return {
    ...locationFormDefaults(),
    placeId: "",
    lat: 0,
    lng: 0,
    street: "",
    number: "",
    city: "",
    state: "",
    zipcode: "",
    ...initialData,
  };
}

export function editLocationFormDefaults(
  id: number,
  location: Location,
  userSave: UserSave,
): EditLocationFormValues {
  return {
    ...locationFormDefaults(location, userSave),
    id,
  };
}
