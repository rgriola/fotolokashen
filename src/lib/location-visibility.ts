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
 * Owner-facing warning for creating a bearer link to a non-public save.
 * Unknown visibility warns instead of assuming public. Mirrors iOS copy.
 */
export function getShareVisibilityWarning(
  visibility: unknown,
): ShareVisibilityWarning | null {
  if (!isLocationVisibility(visibility)) {
    return {
      title: "Visibility Unconfirmed",
      message:
        "This location's visibility couldn't be confirmed. This link grants anyone who has it access to the location and its photos without signing in for 7 days, unless you revoke it sooner. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
    };
  }
  switch (visibility) {
    case "public":
      return null;
    case "private":
      return {
        title: "Private Location",
        message:
          "This link overrides Private visibility. Anyone with it can view this location and its photos without signing in until it expires in 7 days or you revoke it. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
      };
    case "following":
      return {
        title: "People I Follow",
        message:
          "This link bypasses the People I Follow audience. Anyone with it can view this location and its photos without signing in until it expires in 7 days or you revoke it. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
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
