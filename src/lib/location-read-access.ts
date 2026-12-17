import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import type { PublicUser } from "@/types/user";

export async function locationReadAccess(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: Pick<PublicUser, "id" | "isAdmin">,
): Promise<{ assessmentIds: Set<number>; contactIds: Set<number> }> {
  const startedAt = performance.now();
  try {
    const ownIds = locations
      .filter((location) => viewer.isAdmin || location.createdBy === viewer.id)
      .map((location) => location.id);
    const assessmentIds = new Set(ownIds);
    const contactIds = new Set(ownIds);
    const otherLocations = locations.filter(
      (location) => !assessmentIds.has(location.id),
    );

    if (otherLocations.length > 0) {
      const creatorSaves = await prisma.userSave.findMany({
        where: {
          OR: otherLocations.map((location) => ({
            locationId: location.id,
            userId: location.createdBy,
          })),
          visibility: { in: ["public", "following"] },
        },
        select: {
          locationId: true,
          visibility: true,
          user: {
            select: {
              following: {
                where: { followingId: viewer.id },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      });

      for (const save of creatorSaves) {
        const trusted = save.user.following.length > 0;
        if (save.visibility === "public" || trusted) {
          assessmentIds.add(save.locationId);
        }
        if (trusted) contactIds.add(save.locationId);
      }
    }

    metric("location.read_access_checks", 1, { outcome: "success" });
    return { assessmentIds, contactIds };
  } catch (error) {
    metric("location.read_access_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("location.read_access_duration_ms", performance.now() - startedAt);
  }
}

export function redactLocationContacts<
  T extends { contactPerson: string | null; contactPhone: string | null },
>(location: T, canViewContacts: boolean) {
  return {
    ...location,
    contactPerson: canViewContacts ? location.contactPerson : null,
    contactPhone: canViewContacts ? location.contactPhone : null,
  };
}
