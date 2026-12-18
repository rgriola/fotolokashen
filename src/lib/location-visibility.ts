import type { Prisma } from "@prisma/client";

export const LOCATION_VISIBILITIES = [
  "public",
  "private",
  "following",
] as const;
export type LocationVisibility = (typeof LOCATION_VISIBILITIES)[number];

export function approvedFollowerLocationAccessEnabled(): boolean {
  return process.env.FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS === "true";
}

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
        "Your saved copy's visibility couldn't be confirmed. Anyone with the link can see the location's title, address, production notes and main photo without signing in. The creator controls access to additional details. The link expires in 7 days unless revoked sooner. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
    };
  }
  switch (visibility) {
    case "public":
      return null;
    case "private":
      return {
        title: "Private Location",
        message:
          "Anyone with this link can see the location's title, address, production notes and main photo without signing in, even if your saved copy is private. The creator controls access to additional details. The link expires in 7 days unless revoked sooner. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
      };
    case "following":
      return {
        title: "People I Follow",
        message:
          "Anyone with this link can see the location's title, address, production notes and main photo without signing in, even if your saved copy is limited to people you follow. The creator controls access to additional details. The link expires in 7 days unless revoked sooner. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.",
      };
  }
}

/**
 * The "following" direction changes only when the new policy is enabled.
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
        user: approvedFollowerLocationAccessEnabled()
          ? { followers: { some: { followerId: viewerId } } }
          : { following: { some: { followingId: viewerId } } },
      },
    ],
  };
}
