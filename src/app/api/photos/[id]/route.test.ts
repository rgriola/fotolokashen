/** Verifies explicit deletion cannot destroy shared or unverifiable storage. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE } from "./route";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { deleteFromImageKit } from "@/lib/storage";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    photo: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    stagedPhotoUpload: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  apiResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));
vi.mock("@/lib/storage", () => ({ deleteFromImageKit: vi.fn() }));
vi.mock("@/lib/photo-upload-ownership", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/photo-upload-ownership")>()),
  photoUploadsBelongToUser: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  RateLimitPresets: { SOCIAL: {} },
  enforceRateLimit: vi.fn().mockResolvedValue(null),
}));
const photo = {
  id: 8,
  userId: 4,
  imagekitFileId: "file-1",
  imagekitFilePath: "/development/users/4/photos/a.jpg",
};
const request = () =>
  DELETE(
    new NextRequest("https://example.test/api/photos/8", { method: "DELETE" }),
    { params: Promise.resolve({ id: "8" }) },
  );

describe("explicit photo deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", undefined);
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 4 },
    } as never);
    vi.mocked(prisma.$transaction).mockImplementation(((
      callback: (tx: unknown) => unknown,
    ) => callback(prisma)) as never);
    vi.mocked(prisma.photo.findUnique).mockResolvedValue(photo as never);
    vi.mocked(prisma.photo.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue(null);
    vi.mocked(photoUploadsBelongToUser).mockResolvedValue(true);
    vi.mocked(deleteFromImageKit).mockResolvedValue({ success: true });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("blocks photo deletion during location maintenance and resumes afterward", async () => {
    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", "true");
    const response = await request();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: "LOCATION_WRITE_MAINTENANCE",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(requireAuth).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(deleteFromImageKit).not.toHaveBeenCalled();

    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", "false");
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 9 } as never);
    expect((await request()).status).toBe(200);
    expect(prisma.photo.delete).toHaveBeenCalledWith({ where: { id: 8 } });
  });

  it("rejects a non-owner before contacting storage", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 9 },
    } as never);
    expect((await request()).status).toBe(403);
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("refuses deletion when storage ownership cannot be verified", async () => {
    vi.mocked(photoUploadsBelongToUser).mockResolvedValue(false);
    expect((await request()).status).toBe(409);
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.photo.deleteMany).not.toHaveBeenCalled();
  });

  it("removes only the requesting photo record when another photo references the file", async () => {
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 9 } as never);
    expect((await request()).status).toBe(200);
    expect(prisma.photo.delete).toHaveBeenCalledWith({ where: { id: 8 } });
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.stagedPhotoUpload.upsert).not.toHaveBeenCalled();
  });

  it("does not discard the database record when ImageKit deletion fails", async () => {
    vi.mocked(deleteFromImageKit).mockResolvedValue({ success: false });
    expect((await request()).status).toBe(503);
    expect(prisma.stagedPhotoUpload.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          status: "deleting",
          lastError: null,
        }),
      }),
    );
    expect(prisma.photo.deleteMany).not.toHaveBeenCalled();
  });

  it("permits retry after storage already deleted a durably fenced file", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue({
      userId: 4,
      filePath: photo.imagekitFilePath,
      status: "deleting",
    } as never);
    vi.mocked(photoUploadsBelongToUser).mockResolvedValue(false);
    expect((await request()).status).toBe(200);
    expect(photoUploadsBelongToUser).not.toHaveBeenCalled();
    expect(prisma.photo.deleteMany).toHaveBeenCalled();
    expect(prisma.stagedPhotoUpload.updateMany).toHaveBeenCalledWith({
      where: { fileId: photo.imagekitFileId, status: "deleting" },
      data: { status: "deleted", lastError: null },
    });
  });
});
