import { createHash, randomBytes } from "node:crypto";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import { locationReadAccess } from "@/lib/location-read-access";
import {
  locationPrivacyCeilingsEnabled,
  locationVisibilityPolicy,
} from "@/lib/location-visibility";
import {
  siteAssessmentReadsEnabled,
  siteAssessmentSelect,
} from "@/lib/site-assessment-read";
import { PHOTO_LIMITS } from "@/lib/constants/upload";
import type { PublicUser } from "@/types/user";
import type { Location, SiteAssessment } from "@/types/location";
import {
  getSignedPhotoUrl,
  getSignedPhotoVariantUrl,
  PHOTO_URL_TTL_SECONDS,
} from "@/lib/storage/imagekit-adapter";

export const SHARE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SHARE_PHOTO_TTL_SECONDS = PHOTO_URL_TTL_SECONDS;

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

interface SharePhoto {
  id: number;
  url: string;
  expiresAt: string;
  isPrimary: boolean;
}

interface ShareLinkBase {
  expiresAt: string;
  name: string;
  productionNotes: string | null;
  address: string | null;
  photos: SharePhoto[];
}

export interface ShareLinkPreview extends ShareLinkBase {
  view: "preview";
}

export interface ShareLinkDetails extends ShareLinkBase {
  view: "full";
  details: string | null;
  caption: string | null;
  productionDate: string | null;
  lat: number;
  lng: number;
  type: string | null;
  access: string | null;
  entryPoint: string | null;
  parking: string | null;
  bestTimeOfDay: string | null;
  indoorOutdoor: string | null;
  operatingHours: string | null;
  permitRequired: boolean;
  permitCost: number | null;
  restrictions: string | null;
  contactPerson: string | null;
  contactPhone: string | null;
  contacts: {
    name: string;
    role: string | null;
    email: string | null;
    phone: string | null;
    notes: string | null;
  }[];
  ownerSaveId?: number;
  siteAssessment?: SiteAssessment | null;
  panel?: Omit<Location, "productionDate" | "lastModifiedAt" | "createdAt" | "updatedAt" | "photos" | "userSave"> & {
    productionDate: string | null;
    lastModifiedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
}

export type ShareLinkPayload = ShareLinkPreview | ShareLinkDetails;

export interface ShareLinkMetadata {
  name: string;
  hasPrimaryPhoto: boolean;
}

function shareLinkConditions(token: string, now: Date) {
  return {
    tokenHash: hashShareToken(token),
    revokedAt: null,
    expiresAt: { gt: now },
    createdBy: { isActive: true, deletedAt: null },
    userSave: {
      visibility: { in: ["public", "following"] },
      user: { profileVisibility: { in: ["public", "followers"] } },
      location: { creator: { profileVisibility: { in: ["public", "followers"] } } },
    },
  };
}

async function creatorShareSave(
  location: { id: number; createdBy: number },
  link: { userSaveId: number; createdById: number },
) {
  if (locationPrivacyCeilingsEnabled() && link.createdById !== location.createdBy) return null;
  const save = await prisma.userSave.findUnique({
    where: {
      userId_locationId: { userId: location.createdBy, locationId: location.id },
    },
    select: { id: true, visibility: true },
  });
  if (!save || (locationPrivacyCeilingsEnabled() && save.id !== link.userSaveId)) return null;
  return save;
}

async function canViewRestrictedShare(
  viewerId: number | undefined,
  ownerIds: number[],
): Promise<boolean> {
  if (viewerId === undefined) return false;
  for (const ownerId of new Set(ownerIds)) {
    if (viewerId === ownerId) continue;
    const followsOwner = await prisma.userFollow.findUnique({
      where: { followerId_followingId: { followerId: viewerId, followingId: ownerId } },
      select: { id: true },
    });
    if (!followsOwner) return false;
    if (locationVisibilityPolicy() === "people_i_follow") {
      const ownerFollowsViewer = await prisma.userFollow.findUnique({
        where: { followerId_followingId: { followerId: ownerId, followingId: viewerId } },
        select: { id: true },
      });
      if (!ownerFollowsViewer) return false;
    }
  }
  return true;
}

export function createShareToken(): string {
  return randomBytes(16).toString("base64url");
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isShareTokenFormat(token: string): boolean {
  if (!SHARE_TOKEN_PATTERN.test(token)) return false;
  const decoded = Buffer.from(token, "base64url");
  return decoded.length === 16 && decoded.toString("base64url") === token;
}

/**
 * Resolve a bearer link using its hash and the creator's visibility rules.
 */
export async function resolveShareLink(
  token: string,
  now: Date = new Date(),
  viewer: Pick<PublicUser, "id" | "isAdmin"> | null = null,
): Promise<ShareLinkPayload | null> {
  if (!isShareTokenFormat(token)) return null;

  const startedAt = performance.now();
  try {
    const link = await prisma.shareLink.findFirst({
      where: shareLinkConditions(token, now),
      select: {
        expiresAt: true,
        userSaveId: true,
        createdById: true,
        userSave: {
          select: {
            caption: true,
            visibility: true,
            userId: true,
            location: {
              select: {
                id: true,
                createdBy: true,
                placeId: true,
                name: true,
                details: true,
                productionNotes: true,
                productionDate: true,
                address: true,
                street: true,
                number: true,
                city: true,
                state: true,
                zipcode: true,
                lat: true,
                lng: true,
                type: true,
                rating: true,
                isPermanent: true,
                lastModifiedBy: true,
                lastModifiedAt: true,
                createdAt: true,
                updatedAt: true,
                creator: { select: { profileVisibility: true } },
                access: true,
                entryPoint: true,
                parking: true,
                bestTimeOfDay: true,
                indoorOutdoor: true,
                operatingHours: true,
                permitRequired: true,
                permitCost: true,
                restrictions: true,
                contactPerson: true,
                contactPhone: true,
                contacts: {
                  select: {
                    name: true,
                    role: true,
                    email: true,
                    phone: true,
                    notes: true,
                  },
                },
                photos: {
                  orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
                  take: PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION,
                  select: {
                    id: true,
                    imagekitFilePath: true,
                    isPrimary: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!link) {
      metric("share.resolve", 1, { outcome: "unavailable" });
      return null;
    }
    const location = link.userSave.location;
    const creatorSave = await creatorShareSave(location, link);
    const creatorVisibility = creatorSave?.visibility;
    if (
      (creatorVisibility !== "public" && creatorVisibility !== "following") ||
      (link.userSave.visibility !== "public" && link.userSave.visibility !== "following")
    ) {
      metric("share.resolve", 1, { outcome: "unavailable" });
      return null;
    }
    const restrictedOwners = [
      ...(creatorVisibility === "following" ? [location.createdBy] : []),
      ...(link.userSave.visibility === "following" ? [link.userSave.userId] : []),
    ];
    if (restrictedOwners.length > 0 && !await canViewRestrictedShare(viewer?.id, restrictedOwners)) {
      metric("share.resolve", 1, { outcome: "unavailable" });
      return null;
    }
    const access = viewer ? await locationReadAccess([location], viewer) : null;
    const full = access?.assessmentIds.has(location.id) === true;
    const canViewContacts = access?.contactIds.has(location.id) === true;
    const photos = full
      ? location.photos
      : location.photos.filter((photo) => photo.isPrimary).slice(0, 1);
    const base = {
      expiresAt: link.expiresAt.toISOString(),
      name: location.name,
      productionNotes: location.productionNotes,
      address: location.address,
      photos: photos.map((photo) => ({
        id: photo.id,
        url: getSignedPhotoUrl(photo.imagekitFilePath, SHARE_PHOTO_TTL_SECONDS),
        expiresAt: new Date(
          now.getTime() + SHARE_PHOTO_TTL_SECONDS * 1000,
        ).toISOString(),
        isPrimary: photo.isPrimary,
      })),
    };
    if (!full) {
      metric("share.resolve", 1, { outcome: "preview" });
      return { ...base, view: "preview" };
    }

    const assessmentReads = siteAssessmentReadsEnabled();
    const siteAssessment = assessmentReads
      ? await prisma.siteAssessment.findUnique({
          where: { locationId: location.id },
          select: siteAssessmentSelect,
        })
      : undefined;
    const showPanel =
      locationPrivacyCeilingsEnabled() &&
      viewer !== null &&
      (location.createdBy === viewer.id ||
        (canViewContacts && (creatorVisibility === "following" ||
          link.userSave.visibility === "following" ||
          location.creator.profileVisibility === "followers")));
    metric("share.resolve", 1, { outcome: "full" });
    return {
      ...base,
      view: "full",
      details: location.details,
      caption: link.userSave.caption,
      productionDate: location.productionDate?.toISOString() ?? null,
      lat: location.lat,
      lng: location.lng,
      type: location.type,
      access: location.access,
      entryPoint: location.entryPoint,
      parking: location.parking,
      bestTimeOfDay: location.bestTimeOfDay,
      indoorOutdoor: location.indoorOutdoor,
      operatingHours: location.operatingHours,
      permitRequired: location.permitRequired,
      permitCost: location.permitCost,
      restrictions: location.restrictions,
      contactPerson: canViewContacts ? location.contactPerson : null,
      contactPhone: canViewContacts ? location.contactPhone : null,
      contacts: canViewContacts ? location.contacts : [],
      ...(showPanel && viewer?.id === location.createdBy && creatorSave && {
        ownerSaveId: creatorSave.id,
      }),
      ...(assessmentReads ? { siteAssessment } : {}),
      ...(showPanel && {
        panel: {
          id: location.id,
          placeId: location.placeId,
          createdBy: location.createdBy,
          name: location.name,
          address: location.address,
          street: location.street,
          number: location.number,
          city: location.city,
          state: location.state,
          zipcode: location.zipcode,
          lat: location.lat,
          lng: location.lng,
          type: location.type,
          productionNotes: location.productionNotes,
          details: location.details,
          entryPoint: location.entryPoint,
          parking: location.parking,
          access: location.access,
          photoUrls: null,
          rating: location.rating,
          isPermanent: location.isPermanent,
          permitRequired: location.permitRequired,
          permitCost: location.permitCost,
          contactPerson: canViewContacts ? location.contactPerson : null,
          contactPhone: canViewContacts ? location.contactPhone : null,
          operatingHours: location.operatingHours,
          restrictions: location.restrictions,
          indoorOutdoor: location.indoorOutdoor,
          bestTimeOfDay: location.bestTimeOfDay,
          lastModifiedBy: location.lastModifiedBy,
          lastModifiedAt: location.lastModifiedAt?.toISOString() ?? null,
          productionDate: location.productionDate?.toISOString() ?? null,
          createdAt: location.createdAt.toISOString(),
          updatedAt: location.updatedAt.toISOString(),
          ...(assessmentReads && { siteAssessment }),
        },
      }),
    };
  } catch (error) {
    metric("share.resolve", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("share.resolve_duration_ms", performance.now() - startedAt);
  }
}

/** Resolve the signed primary-photo URL only for server-side preview delivery. */
export async function resolveShareOpenGraphImageUrl(
  token: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (!isShareTokenFormat(token)) return null;

  const link = await prisma.shareLink.findFirst({
    where: shareLinkConditions(token, now),
    select: {
      userSaveId: true,
      createdById: true,
      userSave: {
        select: {
          visibility: true,
          user: { select: { profileVisibility: true } },
          location: {
            select: {
              id: true,
              createdBy: true,
              creator: { select: { profileVisibility: true } },
              photos: {
                where: { isPrimary: true },
                take: 1,
                select: { imagekitFilePath: true },
              },
            },
          },
        },
      },
    },
  });

  if (!link) return null;
  const creatorSave = await creatorShareSave(link.userSave.location, link);
  if (
    creatorSave?.visibility !== "public" ||
    link.userSave.visibility !== "public" ||
    (locationPrivacyCeilingsEnabled() && (
      link.userSave.user.profileVisibility !== "public" ||
      link.userSave.location.creator.profileVisibility !== "public"
    ))
  ) return null;
  const photo = link.userSave.location.photos[0];
  return photo
    ? getSignedPhotoVariantUrl(
        photo.imagekitFilePath,
        "og",
        SHARE_PHOTO_TTL_SECONDS,
      )
    : null;
}

export async function resolveShareLinkMetadata(
  token: string,
  now: Date = new Date(),
): Promise<ShareLinkMetadata | null> {
  if (!isShareTokenFormat(token)) return null;

  const link = await prisma.shareLink.findFirst({
    where: shareLinkConditions(token, now),
    select: {
      userSaveId: true,
      createdById: true,
      userSave: {
        select: {
          visibility: true,
          user: { select: { profileVisibility: true } },
          location: {
            select: {
              id: true,
              createdBy: true,
              creator: { select: { profileVisibility: true } },
              name: true,
              photos: {
                where: { isPrimary: true },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      },
    },
  });

  const location = link?.userSave.location;
  if (location) {
    const creatorSave = await creatorShareSave(location, link);
    if (
      creatorSave?.visibility !== "public" ||
      link.userSave.visibility !== "public" ||
      (locationPrivacyCeilingsEnabled() && (
        link.userSave.user.profileVisibility !== "public" ||
        location.creator.profileVisibility !== "public"
      ))
    ) return null;
  }
  return location
    ? {
        name: location.name,
        hasPrimaryPhoto: location.photos.length > 0,
      }
    : null;
}
