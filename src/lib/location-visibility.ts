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

export const SHARE_BLOCK_REASONS = [
  "private_account",
  "private_location",
  "not_creator",
  "unavailable",
] as const;
export type ShareBlockReason = (typeof SHARE_BLOCK_REASONS)[number];

export function isShareBlockReason(value: unknown): value is ShareBlockReason {
  return typeof value === "string" &&
    SHARE_BLOCK_REASONS.some((reason) => reason === value);
}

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
        description: "People you approved to follow you",
      };
    case "followers":
      return {
        label: "Followers",
        description: "People who follow you. Follow requests are not required.",
      };
    case "people_i_follow":
      return {
        label: "People I Follow",
        description: "People you follow",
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
