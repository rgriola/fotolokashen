import type { Prisma } from "@prisma/client";

export const LOCATION_VISIBILITIES = [
  "public",
  "private",
  "following",
] as const;
export type LocationVisibility = (typeof LOCATION_VISIBILITIES)[number];

export function isLocationVisibility(
  value: unknown,
): value is LocationVisibility {
  return (
    typeof value === "string" &&
    LOCATION_VISIBILITIES.some((visibility) => visibility === value)
  );
}

/**
 * "following" is visible to users followed by the owner of the save.
 */
export function visibleLocationSaves(
  viewerId: number | null,
): Prisma.UserSaveWhereInput {
  if (viewerId === null) return { visibility: "public" };

  return {
    OR: [
      { visibility: "public" },
      { userId: viewerId },
      {
        visibility: "following",
        user: { following: { some: { followingId: viewerId } } },
      },
    ],
  };
}
