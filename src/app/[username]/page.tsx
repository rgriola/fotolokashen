import { notFound } from "next/navigation";
import { Metadata } from "next";
import { getPageViewerId } from "@/lib/page-auth";
import prisma from "@/lib/prisma";
import { approvedFollowerLocationAccessEnabled } from "@/lib/location-visibility";
import { visiblePublicSaveCount } from "@/lib/location-read-access";
import { normalizeUsername } from "@/lib/username-utils";
// import { getImageKitUrl } from '@/lib/storage';
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Settings } from "lucide-react";
import { ProfileStats } from "@/components/profile/ProfileStats";
import PrivateProfileMessage from "@/components/profile/PrivateProfileMessage";
import { UserLocationsGrid } from "@/components/profile/UserLocationsGrid";

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

interface UserProfilePageProps {
  params: Promise<{ username: string }>;
}

async function getUserByUsername(username: string) {
  // Case-insensitive lookup
  return await prisma.user.findFirst({
    where: {
      username: {
        equals: normalizeUsername(username),
        mode: "insensitive",
      },
    },
    select: {
      id: true,
      username: true,
      firstName: true,
      lastName: true,
      avatar: true,
      bannerImage: true,
      bio: true,
      createdAt: true,
      // Privacy settings
      profileVisibility: true,
      showLocation: true,
      allowFollowRequests: true,
      city: true,
      country: true,
      _count: {
        select: {
          savedLocations: {
            where: {
              visibility: "public",
            },
          },
          followers: true,
          following: true,
        },
      },
    },
  });
}

// Check if current user can view this profile
async function canViewProfile(
  profileUserId: number,
  currentUserId: number | null,
  profileVisibility: string,
): Promise<{ canView: boolean; reason?: "private" | "followers" }> {
  // Public profiles are always visible
  if (profileVisibility === "public") {
    return { canView: true };
  }

  // Not authenticated
  if (!currentUserId) {
    return {
      canView: false,
      reason: profileVisibility === "private" ? "private" : "followers",
    };
  }

  // Viewing own profile
  if (profileUserId === currentUserId) {
    return { canView: true };
  }

  // Private profiles only visible to owner
  if (profileVisibility === "private") {
    return { canView: false, reason: "private" };
  }

  // Followers-only: check if current user follows this profile
  if (profileVisibility === "followers") {
    const isFollowing = await prisma.userFollow.findUnique({
      where: {
        followerId_followingId: {
          followerId: currentUserId,
          followingId: profileUserId,
        },
      },
    });

    if (isFollowing) {
      return { canView: true };
    }

    return { canView: false, reason: "followers" };
  }

  return { canView: true };
}

export async function generateMetadata({
  params,
}: UserProfilePageProps): Promise<Metadata> {
  const { username } = await params;
  const user = await getUserByUsername(username);

  if (!user) {
    return {
      title: "User Not Found",
    };
  }

  const displayName =
    user.firstName && user.lastName
      ? `${user.firstName} ${user.lastName}`
      : user.username;

  return {
    title: `${displayName} (@${user.username}) - fotolokashen`,
    description:
      user.bio || `View ${displayName}'s public locations on fotolokashen`,
    openGraph: {
      title: `${displayName} (@${user.username})`,
      description: user.bio || `View ${displayName}'s public locations`,
      images: user.avatar ? [user.avatar] : [],
    },
  };
}

export default async function UserProfilePage({
  params,
}: UserProfilePageProps) {
  const { username } = await params;
  const user = await getUserByUsername(username);

  if (!user) {
    notFound();
  }

  // Get current logged-in user to check if viewing own profile
  const currentUserId = await getPageViewerId();
  const isOwnProfile = currentUserId === user.id;

  // Check privacy settings
  const { canView, reason } = await canViewProfile(
    user.id,
    currentUserId,
    user.profileVisibility,
  );

  // If cannot view, show private profile message
  if (!canView && reason) {
    return (
      <PrivateProfileMessage
        user={{
          username: user.username,
          avatar: user.avatar,
          firstName: user.firstName,
          lastName: user.lastName,
        }}
        visibility={reason}
        isAuthenticated={currentUserId !== null}
      />
    );
  }

  const displayName =
    user.firstName && user.lastName
      ? `${user.firstName} ${user.lastName}`
      : user.username;

  const publicLocationCount = approvedFollowerLocationAccessEnabled()
    ? await visiblePublicSaveCount(user.id)
    : user._count.savedLocations;

  return (
    <div className="min-h-screen bg-background">
      {/* Banner Image */}
      {user.bannerImage ? (
        <div className="relative w-full h-32 md:h-40 bg-muted">
          <Image
            src={user.bannerImage}
            alt={`${displayName}'s banner`}
            fill
            className="object-cover"
            priority
          />
        </div>
      ) : (
        <div className="w-full h-32 md:h-40 bg-linear-to-r from-primary/20 to-primary/10" />
      )}

      {/* Profile Content */}
      <div className="container mx-auto px-4 -mt-12 md:-mt-14">
        <div className="max-w-4xl mx-auto">
          {/* Back to Settings Button (only for own profile) */}
          {isOwnProfile && (
            <div className="mb-2">
              <Link href="/profile">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2 h-8 text-xs"
                >
                  <Settings className="w-3 h-3" />
                  Back to Settings
                </Button>
              </Link>
            </div>
          )}

          {/* Avatar & Basic Info */}
          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-3 mb-4">
            {/* Avatar */}
            <div className="relative">
              {user.avatar ? (
                <Image
                  src={user.avatar}
                  alt={displayName}
                  width={96}
                  height={96}
                  className="rounded-full border-4 border-background shadow-lg md:w-28 md:h-28"
                />
              ) : (
                <div className="w-24 h-24 md:w-28 md:h-28 rounded-full border-4 border-background shadow-lg bg-muted flex items-center justify-center text-3xl md:text-4xl font-bold text-muted-foreground">
                  {user.username.charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            {/* Name & Username */}
            <div className="flex-1">
              <h1 className="text-xl md:text-2xl font-bold">{displayName}</h1>
              <p className="text-sm text-muted-foreground">@{user.username}</p>
            </div>
          </div>

          {/* Bio */}
          {user.bio && (
            <div className="mb-4 p-3 bg-card rounded-lg border">
              <p className="text-sm text-foreground whitespace-pre-wrap">
                {user.bio}
              </p>
            </div>
          )}

          {/* Stats & Follow Button */}
          <ProfileStats
            username={user.username}
            isOwnProfile={isOwnProfile}
            allowFollowRequests={user.allowFollowRequests}
            stats={{
              publicLocations: publicLocationCount,
              followers: user._count.followers,
              following: user._count.following,
            }}
          />

          <div className="mb-6 space-y-1">
            {/* Location (with privacy check) */}
            {user.showLocation && user.city && user.country && (
              <p className="text-sm text-muted-foreground">
                📍 {user.city}, {user.country}
              </p>
            )}

            <p className="text-sm text-muted-foreground">
              Joined{" "}
              {new Date(user.createdAt).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
              })}
            </p>
          </div>

          {/* Locations Grid (client-side, with Load More) */}
          <UserLocationsGrid
            username={user.username}
            displayName={displayName}
            googleMapsApiKey={GOOGLE_MAPS_API_KEY}
          />
        </div>
      </div>
    </div>
  );
}
