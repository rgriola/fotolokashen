import type { Prisma } from "@prisma/client";
import {
  isLocationVisibilityPolicy,
  locationPrivacyCeilingsEnabled,
  locationVisibilityPolicy,
} from "@/lib/location-visibility";

export function visibilityPolicyError(value: unknown) {
  if (value === undefined) return null;
  if (!isLocationVisibilityPolicy(value)) {
    return {
      message: "Invalid visibility policy",
      status: 400,
      code: "INVALID_VISIBILITY_POLICY",
    };
  }
  if (value !== locationVisibilityPolicy()) {
    return {
      message: "The visibility policy changed. Close and reopen this dialog before updating visibility.",
      status: 409,
      code: "VISIBILITY_POLICY_CHANGED",
    };
  }
  return null;
}

export function visibilityVersionError(value: unknown) {
  if (value === undefined) {
    return {
      message: "Refresh this location before changing its visibility.",
      status: 428,
      code: "VISIBILITY_VERSION_REQUIRED",
    };
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return {
      message: "expectedVisibilityVersion must be a nonnegative safe integer.",
      status: 400,
      code: "INVALID_VISIBILITY_VERSION",
    };
  }
  return null;
}

export function visibilitySaveIdError(value: unknown) {
  if (value === undefined) {
    return {
      message: "Refresh this saved location before changing its visibility.",
      status: 428,
      code: "USER_SAVE_ID_REQUIRED",
    };
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return {
      message: "expectedUserSaveId must be a positive safe integer.",
      status: 400,
      code: "INVALID_USER_SAVE_ID",
    };
  }
  return null;
}

export class VisibilityConflictError extends Error {
  constructor() {
    super(
      "Visibility changed since you loaded this location. Refresh and retry your change.",
    );
  }
}

// Keep the conditional write and returned version in the caller's transaction.
export async function updateVersionedVisibility(
  tx: Prisma.TransactionClient,
  id: number,
  userId: number,
  expectedVisibilityVersion: number,
  data: Prisma.UserSaveUpdateManyMutationInput,
) {
  // An exhausted Int version cannot be incremented, and larger versions cannot match.
  if (expectedVisibilityVersion >= 2_147_483_647) {
    throw new VisibilityConflictError();
  }
  if (locationPrivacyCeilingsEnabled() && data.visibility === "private") {
    const save = await tx.userSave.findFirst({
      where: { id, userId },
      select: { location: { select: { createdBy: true } } },
    });
    if (save) {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${save.location.createdBy} FOR UPDATE`;
    }
  }
  const updated = await tx.userSave.updateMany({
    where: { id, userId, visibilityVersion: expectedVisibilityVersion },
    data: { ...data, visibilityVersion: { increment: 1 } },
  });
  if (updated.count !== 1) throw new VisibilityConflictError();
  if (!locationPrivacyCeilingsEnabled()) {
    return tx.userSave.findUniqueOrThrow({ where: { id } });
  }
  const save = await tx.userSave.findUniqueOrThrow({
    where: { id },
    include: { location: { select: { createdBy: true } } },
  });
  if (locationPrivacyCeilingsEnabled() && data.visibility === "private") {
    await tx.shareLink.updateMany({
      where: save.location.createdBy === userId
        ? { userSave: { locationId: save.locationId }, revokedAt: null }
        : { userSaveId: save.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return save;
}
