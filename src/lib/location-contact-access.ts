import prisma from "@/lib/prisma";
import { locationPrivacyCeilingsEnabled } from "@/lib/location-visibility";
import type { PublicUser } from "@/types/user";

export async function canViewSharedLocationContacts(
  creatorId: number,
  viewer: Pick<PublicUser, "id" | "isAdmin"> | null,
): Promise<boolean> {
  if (!viewer) return false;
  if (viewer.id === creatorId || (!locationPrivacyCeilingsEnabled() && viewer.isAdmin)) {
    return true;
  }
  return Boolean(await prisma.userFollow.findUnique({
    where: {
      followerId_followingId: {
        followerId: creatorId,
        followingId: viewer.id,
      },
    },
    select: { id: true },
  }));
}
