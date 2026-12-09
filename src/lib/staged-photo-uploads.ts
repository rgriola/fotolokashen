/** Durable upload ledger and the shared PostgreSQL association/cleanup lock. */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { deleteFromImageKit } from "@/lib/storage";
import type { PhotoUploadReference } from "@/lib/photo-upload-ownership";
import {
  isUploaderPhotoPath,
  photoUploadsBelongToUser,
} from "@/lib/photo-upload-ownership";

export const STAGED_PHOTO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

export class PhotoUploadUnavailableError extends Error {
  constructor() {
    super("Uploaded photo is no longer available. Please upload it again.");
    this.name = "PhotoUploadUnavailableError";
  }
}

export async function lockPhotoFile(
  tx: Prisma.TransactionClient,
  fileId: string,
  filePath?: string,
) {
  await lockPhotoKeys(tx, [
    `id:${fileId}`,
    ...(filePath ? [`path:${filePath}`] : []),
  ]);
}

async function lockPhotoKeys(tx: Prisma.TransactionClient, keys: string[]) {
  // Transaction-scoped across serverless instances. Hash collisions only serialize
  // unrelated files; they cannot weaken exclusion.
  for (const key of [...new Set(keys)].sort()) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(72601, hashtext(${key}))::text`;
  }
}

export async function associateStagedPhotos(
  tx: Prisma.TransactionClient,
  references: PhotoUploadReference[],
  userId: number,
) {
  const keys = references.flatMap(({ fileId, filePath }) => {
    if (typeof fileId !== "string" || typeof filePath !== "string") {
      throw new PhotoUploadUnavailableError();
    }
    return [`id:${fileId}`, `path:${filePath}`];
  });
  // Acquire every ID/path lock in a stable order before touching the ledger.
  await lockPhotoKeys(tx, keys);
  for (const reference of references) {
    const staged =
      (await tx.stagedPhotoUpload.findUnique({
        where: { fileId: reference.fileId as string },
      })) ??
      (await tx.stagedPhotoUpload.findUnique({
        where: { filePath: reference.filePath as string },
      }));
    // Legacy uploads retain their existing authoritative storage ownership check.
    if (!staged) continue;
    if (
      staged.userId !== userId ||
      staged.fileId !== reference.fileId ||
      staged.filePath !== reference.filePath ||
      (staged.status !== "pending" && staged.status !== "associated")
    ) {
      throw new PhotoUploadUnavailableError();
    }
    await tx.stagedPhotoUpload.update({
      where: { id: staged.id },
      data: { status: "associated", lastError: null },
    });
  }
}

export async function beginStagedPhotoUpload(
  userId: number,
  uploadName: string,
) {
  // Persist before the external upload: a crash/ambiguous provider response is
  // visible as an unresolved intent, never a guessed deletion target.
  return prisma.stagedPhotoUpload.create({
    data: {
      userId,
      uploadName,
      expiresAt: new Date(Date.now() + STAGED_PHOTO_TTL_MS),
    },
  });
}

export async function completeStagedPhotoUpload(
  id: string,
  fileId: string,
  filePath: string,
) {
  await prisma.stagedPhotoUpload.update({
    where: { id },
    data: { fileId, filePath },
  });
}

export async function fencePhotoDeletion(
  tx: Prisma.TransactionClient,
  file: { fileId: string; filePath: string; userId: number },
  excludingPhotoId?: number,
  excludingLocationId?: number,
) {
  if (!isUploaderPhotoPath(file.filePath, file.userId)) {
    throw new PhotoUploadUnavailableError();
  }
  await lockPhotoFile(tx, file.fileId, file.filePath);
  const referenced = await tx.photo.findFirst({
    where: {
      ...(excludingPhotoId === undefined
        ? {}
        : { id: { not: excludingPhotoId } }),
      ...(excludingLocationId === undefined
        ? {}
        : { locationId: { not: excludingLocationId } }),
      OR: [
        { imagekitFileId: file.fileId },
        { imagekitFilePath: file.filePath },
      ],
    },
    select: { id: true },
  });
  if (referenced) return false;
  const existing = await tx.stagedPhotoUpload.findUnique({
    where: { fileId: file.fileId },
  });
  if (
    existing &&
    (existing.userId !== file.userId || existing.filePath !== file.filePath)
  ) {
    throw new PhotoUploadUnavailableError();
  }
  await tx.stagedPhotoUpload.upsert({
    where: { fileId: file.fileId },
    create: { ...file, status: "deleting", expiresAt: new Date() },
    update: { status: "deleting", lastError: null, expiresAt: new Date() },
  });
  return true;
}

export class LocationMediaDeletionError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
  ) {
    super(message);
    this.name = "LocationMediaDeletionError";
  }
}

export async function deleteSavedLocationWithMedia(
  userSaveId: number,
  locationId: number,
  userId: number,
) {
  const plan = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM locations WHERE id = ${locationId} FOR UPDATE`;
    const saved = await tx.userSave.findUnique({ where: { id: userSaveId } });
    if (!saved || saved.userId !== userId || saved.locationId !== locationId) {
      throw new LocationMediaDeletionError(
        "Saved location not found",
        404,
        "NOT_FOUND",
      );
    }
    const location = await tx.location.findUnique({
      where: { id: locationId },
      include: { photos: true, savedBy: true },
    });
    if (!location)
      throw new LocationMediaDeletionError(
        "Location not found",
        404,
        "NOT_FOUND",
      );
    const lastCreatorSave =
      location.createdBy === userId &&
      location.savedBy.every((save) => save.id === userSaveId);
    if (!lastCreatorSave) {
      if (location.mediaDeletionPending) {
        throw new LocationMediaDeletionError(
          "Location deletion is pending",
          409,
          "LOCATION_DELETION_PENDING",
        );
      }
      await tx.userSave.delete({ where: { id: userSaveId, userId } });
      return { kind: "unsaved" } as const;
    }
    // Commit before provider operations so crashes/retries cannot reopen this
    // location to new Photo writes while some of its files are being removed.
    await tx.location.update({
      where: { id: locationId },
      data: { mediaDeletionPending: true },
    });
    return { kind: "delete", location } as const;
  });
  if (plan.kind === "unsaved")
    return { location: false, photos: 0, imagekitFiles: 0 };

  const files = new Map<
    string,
    { fileId: string; filePath: string; userId: number | null }
  >();
  for (const photo of plan.location.photos) {
    if (!photo.imagekitFileId && !photo.imagekitFilePath) continue;
    const file = {
      fileId: photo.imagekitFileId,
      filePath: photo.imagekitFilePath,
      userId: photo.userId,
    };
    const previous = files.get(file.fileId);
    if (
      previous &&
      (previous.filePath !== file.filePath || previous.userId !== file.userId)
    ) {
      throw new LocationMediaDeletionError(
        "Conflicting photo ownership records",
        409,
        "PHOTO_OWNERSHIP_UNVERIFIED",
      );
    }
    files.set(file.fileId, file);
  }
  const verified = new Set<string>();
  // Provider verification stays outside the database transaction/row locks.
  for (const file of files.values()) {
    const existing = file.fileId
      ? await prisma.stagedPhotoUpload.findUnique({
          where: { fileId: file.fileId },
        })
      : null;
    const verifiedRetry =
      existing &&
      ["deleting", "deleted"].includes(existing.status) &&
      existing.userId === file.userId &&
      existing.filePath === file.filePath;
    if (
      verifiedRetry ||
      (file.userId !== null &&
        (await photoUploadsBelongToUser([file], file.userId)))
    ) {
      verified.add(file.fileId);
    }
  }
  const deletions = await prisma.$transaction(async (tx) => {
    await lockPhotoKeys(
      tx,
      [...files.values()].flatMap((file) => [
        `id:${file.fileId}`,
        `path:${file.filePath}`,
      ]),
    );
    const unshared: { fileId: string; filePath: string; userId: number }[] = [];
    for (const file of files.values()) {
      const shared = await tx.photo.findFirst({
        where: {
          locationId: { not: locationId },
          OR: [
            { imagekitFileId: file.fileId },
            { imagekitFilePath: file.filePath },
          ],
        },
        select: { id: true },
      });
      if (shared) continue;
      if (file.userId === null || !verified.has(file.fileId)) {
        throw new LocationMediaDeletionError(
          "Unable to verify photo ownership",
          409,
          "PHOTO_OWNERSHIP_UNVERIFIED",
        );
      }
      const owned = { ...file, userId: file.userId };
      if (await fencePhotoDeletion(tx, owned, undefined, locationId))
        unshared.push(owned);
    }
    return unshared;
  });
  for (const file of deletions) {
    let success = false;
    try {
      success = (await deleteFromImageKit(file.fileId)).success;
    } catch {
      // Durable location/file fences survive ambiguous provider errors.
    }
    if (!success) {
      await prisma.stagedPhotoUpload.updateMany({
        where: { fileId: file.fileId, status: "deleting" },
        data: {
          lastError: "Location media deletion failed; retry location deletion",
        },
      });
      throw new LocationMediaDeletionError(
        "Storage deletion failed; retry location deletion",
        503,
        "STORAGE_DELETE_FAILED",
      );
    }
    await prisma.stagedPhotoUpload.updateMany({
      where: { fileId: file.fileId, status: "deleting" },
      data: { status: "deleted", lastError: null },
    });
  }
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM locations WHERE id = ${locationId} FOR UPDATE`;
    const current = await tx.location.findUnique({
      where: { id: locationId },
      include: { savedBy: true },
    });
    if (!current) return; // A concurrent retry already finalized the same deletion.
    if (
      !current.mediaDeletionPending ||
      current.createdBy !== userId ||
      current.savedBy.some(
        (save) => save.id !== userSaveId || save.userId !== userId,
      )
    ) {
      throw new LocationMediaDeletionError(
        "Location associations changed during deletion",
        409,
        "LOCATION_DELETION_CONFLICT",
      );
    }
    await tx.location.delete({ where: { id: locationId } });
  });
  return {
    location: true,
    photos: plan.location.photos.length,
    imagekitFiles: deletions.length,
  };
}

export async function processExpiredStagedPhotos(now = new Date()) {
  const deadline = Date.now() + 45_000;
  const processed = new Set<string>();
  const counts = {
    deleted: 0,
    protected: 0,
    failed: 0,
    unresolved: 0,
    remaining: 0,
  };
  counts.unresolved = await prisma.stagedPhotoUpload.count({
    where: { status: "pending", fileId: null, expiresAt: { lte: now } },
  });
  while (processed.size < 250 && Date.now() < deadline - 10_000) {
    const candidates = (
      await prisma.stagedPhotoUpload.findMany({
        where: {
          id: { notIn: [...processed] },
          status: { in: ["pending", "deleting"] },
          fileId: { not: null },
          expiresAt: { lte: now },
          nextAttemptAt: { lte: now },
        },
        orderBy: { nextAttemptAt: "asc" },
        take: Math.min(10, 250 - processed.size),
      })
    ).filter((candidate) => !processed.has(candidate.id));
    if (candidates.length === 0) break;
    for (const candidate of candidates) {
      if (Date.now() >= deadline - 10_000) break;
      processed.add(candidate.id);
      try {
        const claimed = await prisma.$transaction(async (tx) => {
          await lockPhotoFile(
            tx,
            candidate.fileId!,
            candidate.filePath ?? undefined,
          );
          const staged = await tx.stagedPhotoUpload.findUnique({
            where: { id: candidate.id },
          });
          if (
            !staged ||
            !["pending", "deleting"].includes(staged.status) ||
            staged.expiresAt > now ||
            staged.nextAttemptAt > now
          )
            return null;
          if (
            staged.fileId !== candidate.fileId ||
            staged.filePath !== candidate.filePath
          ) {
            throw new Error("Staged upload identity changed");
          }
          if (
            !staged.fileId ||
            !staged.filePath ||
            !isUploaderPhotoPath(staged.filePath, staged.userId)
          )
            throw new Error("Invalid staged upload ownership");
          const associated = await tx.photo.findFirst({
            where: {
              OR: [
                { imagekitFileId: staged.fileId },
                { imagekitFilePath: staged.filePath },
              ],
            },
            select: { id: true },
          });
          if (associated) {
            if (staged.status === "deleting") {
              throw new Error(
                "Deletion fence has an associated photo; operator review required",
              );
            }
            await tx.stagedPhotoUpload.update({
              where: { id: staged.id },
              data: { status: "associated", lastError: null },
            });
            counts.protected++;
            return null;
          }
          // Commit this irreversible fence BEFORE contacting ImageKit. Association
          // rejects deleting/deleted rows even when the network fails or we crash.
          return tx.stagedPhotoUpload.update({
            where: { id: staged.id },
            data: {
              status: "deleting",
              attempts: { increment: 1 },
              nextAttemptAt: new Date(now.getTime() + RETRY_MS),
            },
          });
        });
        if (!claimed) continue;
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0)
          throw new Error("Cleanup execution budget exhausted");
        const result = await deleteWithDeadline(
          claimed.fileId!,
          Math.min(10_000, remainingMs),
        );
        if (!result.success) throw new Error("Storage deletion failed");
        await prisma.stagedPhotoUpload.updateMany({
          where: { id: claimed.id, status: "deleting" },
          data: { status: "deleted", lastError: null },
        });
        counts.deleted++;
      } catch {
        counts.failed++;
        await prisma.stagedPhotoUpload.updateMany({
          where: { id: candidate.id, status: { not: "deleted" } },
          data: {
            lastError: "Cleanup failed; retry or operator review required",
            nextAttemptAt: new Date(now.getTime() + RETRY_MS),
          },
        });
      }
    }
  }
  counts.remaining = await prisma.stagedPhotoUpload.count({
    where: {
      status: { in: ["pending", "deleting"] },
      fileId: { not: null },
      expiresAt: { lte: now },
    },
  });
  return counts;
}

async function deleteWithDeadline(fileId: string, milliseconds: number) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      deleteFromImageKit(fileId),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Storage deletion timed out")),
          milliseconds,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
