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

export async function assertLocationPhotoCapacity(
  tx: Prisma.TransactionClient,
  locationId: number,
  additionalPhotos: number,
): Promise<void> {
  if (additionalPhotos === 0) return;

  // Serialize all photo additions for a location before counting.
  await tx.$queryRaw`SELECT id FROM locations WHERE id = ${locationId} FOR UPDATE`;
  const count = await tx.photo.count({ where: { locationId } });
  if (count + additionalPhotos > PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION) {
    throw new LocationPhotoLimitError();
  }
}
