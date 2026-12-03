import { createHash, randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import {
  getSignedPhotoUrl,
  getSignedPhotoVariantUrl,
  PHOTO_URL_TTL_SECONDS,
} from "@/lib/storage/imagekit-adapter";

export const SHARE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SHARE_PHOTO_TTL_SECONDS = PHOTO_URL_TTL_SECONDS;

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export interface ShareLinkPayload {
  expiresAt: string;
  name: string;
  details: string | null;
  caption: string | null;
  productionNotes: string | null;
  productionDate: string | null;
  address: string | null;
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
  photos: {
    id: number;
    url: string;
    expiresAt: string;
    isPrimary: boolean;
  }[];
}

export interface ShareLinkMetadata {
  name: string;
  type: string | null;
  hasPrimaryPhoto: boolean;
}

function shareLinkConditions(token: string, now: Date) {
  return {
    tokenHash: hashShareToken(token),
    revokedAt: null,
    expiresAt: { gt: now },
    createdBy: { isActive: true, deletedAt: null },
  };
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
 * Resolve a bearer link without returning private location fields.
 * The token is only used to look up its hash; it is never persisted.
 */
export async function resolveShareLink(
  token: string,
  now: Date = new Date(),
): Promise<ShareLinkPayload | null> {
  if (!isShareTokenFormat(token)) return null;

  const link = await prisma.shareLink.findFirst({
    where: shareLinkConditions(token, now),
    select: {
      expiresAt: true,
      userSave: {
        select: {
          caption: true,
          location: {
            select: {
              name: true,
              details: true,
              productionNotes: true,
              productionDate: true,
              address: true,
              lat: true,
              lng: true,
              type: true,
              access: true,
              entryPoint: true,
              parking: true,
              bestTimeOfDay: true,
              indoorOutdoor: true,
              operatingHours: true,
              permitRequired: true,
              permitCost: true,
              restrictions: true,
              photos: {
                orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
                take: 10,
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

  if (!link) return null;

  return {
    expiresAt: link.expiresAt.toISOString(),
    name: link.userSave.location.name,
    details: link.userSave.location.details,
    caption: link.userSave.caption,
    productionNotes: link.userSave.location.productionNotes,
    productionDate:
      link.userSave.location.productionDate?.toISOString() ?? null,
    address: link.userSave.location.address,
    lat: link.userSave.location.lat,
    lng: link.userSave.location.lng,
    type: link.userSave.location.type,
    access: link.userSave.location.access,
    entryPoint: link.userSave.location.entryPoint,
    parking: link.userSave.location.parking,
    bestTimeOfDay: link.userSave.location.bestTimeOfDay,
    indoorOutdoor: link.userSave.location.indoorOutdoor,
    operatingHours: link.userSave.location.operatingHours,
    permitRequired: link.userSave.location.permitRequired,
    permitCost: link.userSave.location.permitCost,
    restrictions: link.userSave.location.restrictions,
    photos: link.userSave.location.photos.map((photo) => ({
      id: photo.id,
      url: getSignedPhotoUrl(photo.imagekitFilePath, SHARE_PHOTO_TTL_SECONDS),
      expiresAt: new Date(
        now.getTime() + SHARE_PHOTO_TTL_SECONDS * 1000,
      ).toISOString(),
      isPrimary: photo.isPrimary,
    })),
  };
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
      userSave: {
        select: {
          location: {
            select: {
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

  const photo = link?.userSave.location.photos[0];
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
      userSave: {
        select: {
          location: {
            select: {
              name: true,
              type: true,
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
  return location
    ? {
        name: location.name,
        type: location.type,
        hasPrimaryPhoto: location.photos.length > 0,
      }
    : null;
}
