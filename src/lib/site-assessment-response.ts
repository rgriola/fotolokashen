import { z } from "zod";

export const siteAssessmentResponseSchema = z.object({
  lighting: z.string().nullable(),
  power: z.string().nullable(),
  facilities: z.string().nullable(),
  camera: z.string().nullable(),
  parking: z.string().nullable(),
  lodging: z.string().nullable(),
  access: z.string().nullable(),
  entryPoint: z.string().nullable(),
  operatingHours: z.string().nullable(),
});
