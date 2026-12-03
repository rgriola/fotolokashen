import { createHash, randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import {
  getSignedPhotoUrl,
  PHOTO_URL_TTL_SECONDS,
} from "@/lib/storage/imagekit-adapter";

export const SHARE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SHARE_PHOTO_TTL_SECONDS = PHOTO_URL_TTL_SECONDS;

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export interface ShareLinkPayload {
  expiresAt: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  type: string | null;
  photos: {
    id: number;
    url: string;
    expiresAt: string;
    isPrimary: boolean;
  }[];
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
    where: {
      tokenHash: hashShareToken(token),
      revokedAt: null,
      expiresAt: { gt: now },
      createdBy: { isActive: true, deletedAt: null },
    },
    select: {
      expiresAt: true,
      userSave: {
        select: {
          location: {
            select: {
              name: true,
              address: true,
              lat: true,
              lng: true,
              type: true,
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
    address: link.userSave.location.address,
    lat: link.userSave.location.lat,
    lng: link.userSave.location.lng,
    type: link.userSave.location.type,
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
