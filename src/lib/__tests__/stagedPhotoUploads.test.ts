/** Verifies durable deletion fencing, legacy exclusion and retry behavior. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { deleteFromImageKit } from "@/lib/storage";
import {
  associateStagedPhotos,
  fencePhotoDeletion,
  processExpiredStagedPhotos,
} from "@/lib/staged-photo-uploads";

vi.mock("@/lib/prisma", () => ({
  default: {
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    photo: { findFirst: vi.fn() },
    stagedPhotoUpload: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));
vi.mock("@/lib/storage", () => ({ deleteFromImageKit: vi.fn() }));

const now = new Date("2026-12-09T12:00:00Z");
const staged = {
  id: "stage-1",
  userId: 4,
  fileId: "file-1",
  filePath: "/development/users/4/photos/a.jpg",
  status: "pending",
  expiresAt: new Date("2026-12-01T12:00:00Z"),
  nextAttemptAt: new Date("2026-12-01T12:00:00Z"),
};
const tx = prisma as unknown as Prisma.TransactionClient;
const reference = { fileId: staged.fileId, filePath: staged.filePath };

describe("staged photo lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(((
      callback: (client: unknown) => unknown,
    ) => callback(prisma)) as never);
    vi.mocked(prisma.stagedPhotoUpload.count).mockResolvedValue(0);
    vi.mocked(prisma.stagedPhotoUpload.findMany).mockResolvedValue([
      staged,
    ] as never);
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue(
      staged as never,
    );
    vi.mocked(prisma.stagedPhotoUpload.update).mockImplementation((async ({
      data,
    }: {
      data: object;
    }) => ({
      ...staged,
      ...data,
    })) as never);
    vi.mocked(prisma.photo.findFirst).mockResolvedValue(null);
    vi.mocked(deleteFromImageKit).mockResolvedValue({ success: true });
  });

  it("drains an abandoned 25-photo batch in one invocation when time permits", async () => {
    const uploads = Array.from({ length: 25 }, (_, index) => ({
      ...staged,
      id: `stage-${index}`,
      fileId: `file-${index}`,
      filePath: `/development/users/4/photos/photo-${index}.jpg`,
    }));
    vi.mocked(prisma.stagedPhotoUpload.findMany)
      .mockResolvedValueOnce(uploads.slice(0, 10) as never)
      .mockResolvedValueOnce(uploads.slice(10, 20) as never)
      .mockResolvedValueOnce(uploads.slice(20) as never)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockImplementation((async ({
      where,
    }: {
      where: { id: string };
    }) => uploads.find((upload) => upload.id === where.id)) as never);
    vi.mocked(prisma.stagedPhotoUpload.update).mockImplementation((async ({
      where,
      data,
    }: {
      where: { id: string };
      data: object;
    }) => ({
      ...uploads.find((upload) => upload.id === where.id),
      ...data,
    })) as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      deleted: 25,
      failed: 0,
    });
    expect(deleteFromImageKit).toHaveBeenCalledTimes(25);
  });

  it("stops scheduling files when the execution budget is consumed and reports backlog", async () => {
    let clock = now.getTime();
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    vi.mocked(deleteFromImageKit).mockImplementationOnce(async () => {
      clock += 45_000;
      return { success: true };
    });
    vi.mocked(prisma.stagedPhotoUpload.count)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(24);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      deleted: 1,
      remaining: 24,
    });
    expect(deleteFromImageKit).toHaveBeenCalledOnce();
  });

  it("bounds a stalled provider call while keeping the deletion fence for retry", async () => {
    vi.useFakeTimers();
    vi.mocked(deleteFromImageKit).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const processing = processExpiredStagedPhotos(now);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await processing).toMatchObject({ failed: 1, deleted: 0 });
    expect(prisma.stagedPhotoUpload.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "deleted" }),
      }),
    );
  });

  it("commits a deletion fence before contacting storage, then leaves a tombstone", async () => {
    vi.mocked(deleteFromImageKit).mockImplementation(async () => {
      expect(prisma.$transaction).toHaveResolved();
      expect(prisma.stagedPhotoUpload.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "deleting" }),
        }),
      );
      return { success: true };
    });
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      deleted: 1,
      failed: 0,
    });
    expect(prisma.stagedPhotoUpload.updateMany).toHaveBeenCalledWith({
      where: { id: staged.id, status: "deleting" },
      data: { status: "deleted", lastError: null },
    });
  });

  it.each(["deleting", "deleted"])(
    "rejects association after cleanup claims an upload (%s)",
    async (status) => {
      vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
        ...staged,
        status,
      } as never);
      await expect(associateStagedPhotos(tx, [reference], 4)).rejects.toThrow(
        "no longer available",
      );
      expect(prisma.stagedPhotoUpload.update).not.toHaveBeenCalled();
    },
  );

  it("rejects a different file ID using a fenced path", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...staged, status: "deleting" } as never);
    await expect(
      associateStagedPhotos(tx, [{ ...reference, fileId: "another-file" }], 4),
    ).rejects.toThrow("no longer available");
    expect(prisma.stagedPhotoUpload.update).not.toHaveBeenCalled();
  });

  it("protects a file when association wins before the cleanup lock", async () => {
    await associateStagedPhotos(tx, [reference], 4);
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
      ...staged,
      status: "associated",
    } as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({ deleted: 0 });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).toHaveBeenCalledBefore(
      vi.mocked(prisma.stagedPhotoUpload.findUnique),
    );
  });

  it("protects any matching database file ID or path before claiming deletion", async () => {
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 8 } as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      protected: 1,
      deleted: 0,
    });
    expect(prisma.photo.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { imagekitFileId: "file-1" },
          { imagekitFilePath: staged.filePath },
        ],
      },
      select: { id: true },
    });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("keeps the deletion fence and records an explicit retry on provider failure", async () => {
    vi.mocked(deleteFromImageKit).mockResolvedValue({ success: false });
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      failed: 1,
      deleted: 0,
    });
    expect(prisma.stagedPhotoUpload.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastError: expect.any(String),
          nextAttemptAt: new Date(now.getTime() + 3600000),
        }),
      }),
    );
    expect(prisma.stagedPhotoUpload.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "deleted" }),
      }),
    );
  });

  it("retries a previously fenced deletion after a crash", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
      ...staged,
      status: "deleting",
    } as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({ deleted: 1 });
    expect(deleteFromImageKit).toHaveBeenCalledWith(staged.fileId);
  });

  it("never reopens a deleting fence if a reference unexpectedly exists", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
      ...staged,
      status: "deleting",
    } as never);
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 8 } as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      failed: 1,
      deleted: 0,
    });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.stagedPhotoUpload.update).not.toHaveBeenCalled();
  });

  it("does not sweep pre-existing untracked storage or unresolved upload intents", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findMany).mockResolvedValue([]);
    vi.mocked(prisma.stagedPhotoUpload.count)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      unresolved: 1,
      deleted: 0,
    });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.stagedPhotoUpload.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fileId: { not: null },
          status: { in: ["pending", "deleting"] },
        }),
      }),
    );
  });

  it("fails closed on a staged path outside the recorded uploader's folder", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
      ...staged,
      filePath: "/development/users/9/photos/a.jpg",
    } as never);
    expect(await processExpiredStagedPhotos(now)).toMatchObject({
      failed: 1,
      deleted: 0,
    });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("keeps verified legacy association compatible without adding it to the sweep", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue(null);
    await associateStagedPhotos(tx, [reference], 4);
    expect(prisma.stagedPhotoUpload.upsert).not.toHaveBeenCalled();
    expect(prisma.stagedPhotoUpload.update).not.toHaveBeenCalled();
  });

  it("does not fence or delete a file still referenced by another photo", async () => {
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 9 } as never);
    expect(await fencePhotoDeletion(tx, { ...reference, userId: 4 }, 8)).toBe(
      false,
    );
    expect(prisma.stagedPhotoUpload.upsert).not.toHaveBeenCalled();
  });
});
