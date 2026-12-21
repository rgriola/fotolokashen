import type { Prisma } from "@prisma/client";

export const LOCATION_VISIBILITIES = [
  "public",
  "private",
  "following",
] as const;
export type LocationVisibility = (typeof LOCATION_VISIBILITIES)[number];
export type LocationVisibilityPolicy =
  | "people_i_follow"
  | "followers"
  | "approved_followers";

export function approvedFollowerLocationAccessEnabled(): boolean {
  return locationPrivacyCeilingsEnabled() ||
    process.env.FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS === "true";
}

export function locationPrivacyCeilingsEnabled(): boolean {
  return process.env.FEATURE_LOCATION_PRIVACY_CEILINGS === "true";
}

export function locationVisibilityPolicy(): LocationVisibilityPolicy {
  if (!approvedFollowerLocationAccessEnabled()) return "people_i_follow";
  return process.env.FEATURE_FOLLOW_APPROVAL === "true"
    ? "approved_followers"
    : "followers";
}

export function isLocationVisibilityPolicy(
  value: unknown,
): value is LocationVisibilityPolicy {
  return value === "approved_followers" || value === "followers" || value === "people_i_follow";
}

export function followingVisibilityCopy(policy: LocationVisibilityPolicy | null) {
  switch (policy) {
    case "approved_followers":
      return {
        label: "Approved Followers",
        description: "People you approved to follow you can see this when signed in, subject to the creator's visibility.",
      };
    case "followers":
      return {
        label: "Followers",
        description: "People who follow you can see this when signed in, subject to the creator's visibility. Follow requests are not required.",
      };
    case "people_i_follow":
      return {
        label: "People I Follow",
        description: "People you follow can see this when signed in.",
      };
    case null:
      return {
        label: "Restricted",
        description: "The audience could not be confirmed.",
      };
  }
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
  policy: LocationVisibilityPolicy | null,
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
        title: policy === null ? "Visibility Unconfirmed" : followingVisibilityCopy(policy).label,
        message: `Anyone with this link can see the location's title, address, production notes and main photo without signing in, even if your saved copy is limited to ${
          policy === "approved_followers"
            ? "your approved followers"
            : policy === "followers"
              ? "your followers"
            : policy === "people_i_follow"
              ? "people you follow"
              : "a restricted audience"
        }. The creator controls access to additional details. The link expires in 7 days unless revoked sooner. ImageKit's unsigned image access is still enabled, so removing a photo URL's signature may leave that image accessible indefinitely until the restriction is enabled.`,
      };
  }
}

/**
 * The "following" direction changes only when the new policy is enabled.
 */
export function visibleLocationSaves(
  viewerId: number | null,
): Prisma.UserSaveWhereInput {
  if (locationPrivacyCeilingsEnabled()) {
    if (viewerId === null) {
      return { visibility: "public", user: { profileVisibility: "public" } };
    }
    return {
      OR: [
        { userId: viewerId },
        { visibility: "public", user: { profileVisibility: "public" } },
        {
          visibility: { in: ["public", "following"] },
          user: {
            profileVisibility: { in: ["public", "followers"] },
            followers: { some: { followerId: viewerId } },
          },
        },
      ],
    };
  }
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
