import type { Prisma } from "@prisma/client";
import { PHOTO_LIMITS } from "@/lib/constants/upload";

export class LocationPhotoLimitError extends Error {
  constructor() {
    super(
      `A location can have at most ${PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION} photos.`,
    );
    this.name = "LocationPhotoLimitError";
  }
}

export class LocationDeletionPendingError extends Error {
  constructor() {
    super("Location deletion is pending. Retry deletion before adding photos.");
    this.name = "LocationDeletionPendingError";
  }
}

export async function lockLocationForPhotoWrite(
  tx: Prisma.TransactionClient,
  locationId: number,
) {
  const rows = await tx.$queryRaw<{ mediaDeletionPending: boolean }[]>`
    SELECT "mediaDeletionPending" FROM locations WHERE id = ${locationId} FOR UPDATE
  `;
  if (!rows[0] || rows[0].mediaDeletionPending) {
    throw new LocationDeletionPendingError();
  }
}

export async function assertLocationPhotoCapacity(
  tx: Prisma.TransactionClient,
  locationId: number,
  additionalPhotos: number,
): Promise<void> {
  if (additionalPhotos === 0) return;

  // Serialize all photo additions for a location before counting.
  await lockLocationForPhotoWrite(tx, locationId);
  const count = await tx.photo.count({ where: { locationId } });
  if (count + additionalPhotos > PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION) {
    throw new LocationPhotoLimitError();
  }
}
