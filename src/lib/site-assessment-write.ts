import type { Location } from "@prisma/client";
import type { TransactionClient } from "@/lib/prisma";
import type { z } from "zod";
import type { siteAssessmentInputSchema } from "@/lib/location-input";

type AssessmentChanges = NonNullable<
  z.output<typeof siteAssessmentInputSchema>
>;
type LegacyFields = Pick<
  Location,
  "parking" | "access" | "entryPoint" | "operatingHours"
>;

export async function writeSiteAssessment(
  tx: TransactionClient,
  location: LegacyFields & { id: number },
  changes: AssessmentChanges,
) {
  if (Object.keys(changes).length === 0) return;

  const updated = await tx.siteAssessment.updateMany({
    where: { locationId: location.id },
    data: changes,
  });
  if (updated.count !== 0) return;

  const initial = {
    parking: location.parking,
    access: location.access,
    entryPoint: location.entryPoint,
    operatingHours: location.operatingHours,
    ...changes,
  };
  if (Object.values(initial).every((value) => value == null)) return;
  await tx.siteAssessment.create({
    data: { locationId: location.id, ...initial },
  });
}
