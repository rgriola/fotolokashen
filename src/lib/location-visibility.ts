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

export interface ShareVisibilityWarning {
  title: string;
  message: string;
}

/**
 * Owner-facing warning for sharing a link to a non-public save. Unknown
 * visibility warns instead of assuming public. Mirrors the iOS
 * `ShareVisibilityWarning` copy.
 */
export function getShareVisibilityWarning(
  visibility: unknown,
): ShareVisibilityWarning | null {
  if (!isLocationVisibility(visibility)) {
    return {
      title: "Visibility Unconfirmed",
      message:
        "This location's visibility couldn't be confirmed. People you share this link with may not be able to open it.",
    };
  }
  switch (visibility) {
    case "public":
      return null;
    case "private":
      return {
        title: "Private Location",
        message:
          "Only you can view this location. People you share this link with won't be able to open it.",
      };
    case "following":
      return {
        title: "People I Follow",
        message:
          "Only people you follow can view this location, and they must be signed in. Anyone else won't be able to open this link.",
      };
  }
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
