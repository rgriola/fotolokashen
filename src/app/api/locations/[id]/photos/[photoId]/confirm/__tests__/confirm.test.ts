/** Tests verified, signed scanning of in-flight legacy uploads. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "../route";

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    photo: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    stagedPhotoUpload: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    securityLog: { create: vi.fn() },
  },
}));

vi.mock("@/lib/storage", () => ({
  deleteFromImageKit: vi.fn(),
  getSignedOriginalUrl: vi.fn(),
  getStorageFileDetails: vi.fn(),
}));

vi.mock("@/lib/virus-scan", () => ({ scanFile: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(),
  RateLimitPresets: { UPLOAD: {} },
}));

import { requireAuth } from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import {
  deleteFromImageKit,
  getSignedOriginalUrl,
  getStorageFileDetails,
} from "@/lib/storage";
import { scanFile } from "@/lib/virus-scan";

const LOCATION_ID = 10;
const PHOTO_ID = 99;
const FILE_ID = "test-file";
const FILE_PATH =
  "/development/users/4/photos/photo_11111111-1111-4111-8111-111111111111_abc123.jpg";
const SIGNED_URL = "https://cdn.example.test/test.jpg?ik-t=123&ik-s=signature";
const SUBMITTED_URL = "https://untrusted.example.test/test.jpg";

const pendingPhoto = {
  id: PHOTO_ID,
  locationId: LOCATION_ID,
  userId: 4,
  imagekitFileId: "",
  imagekitFilePath: "",
  uploadedAt: new Date("2026-01-01T00:00:00.000Z"),
};

function makeRequest(
  body: object = { imagekitFileId: FILE_ID, imagekitUrl: SUBMITTED_URL },
) {
  return new NextRequest("https://example.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeParams() {
  return {
    params: Promise.resolve({
      id: String(LOCATION_ID),
      photoId: String(PHOTO_ID),
    }),
  };
}

describe("direct-upload confirmation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ mediaDeletionPending: false }]);
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.photo.findFirst).mockResolvedValue(null);
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 4 },
    } as never);
    vi.mocked(prisma.photo.findUnique).mockResolvedValue(pendingPhoto as never);
    vi.mocked(prisma.photo.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.photo.deleteMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.securityLog.create).mockResolvedValue({} as never);
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: FILE_ID,
      filePath: FILE_PATH,
      fileType: "image",
      size: 8,
    });
    vi.mocked(getSignedOriginalUrl).mockReturnValue(SIGNED_URL);
    vi.mocked(deleteFromImageKit).mockResolvedValue({ success: true });
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: false,
      scannerAvailable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(new Uint8Array(8))),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("scans the signed canonical file and never fetches the submitted URL", async () => {
    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(200);
    expect(getStorageFileDetails).toHaveBeenCalledWith(FILE_ID);
    expect(getSignedOriginalUrl).toHaveBeenCalledWith(FILE_PATH);
    expect(fetch).toHaveBeenCalledWith(
      SIGNED_URL,
      expect.objectContaining({ redirect: "error", cache: "no-store" }),
    );
    expect(scanFile).toHaveBeenCalledOnce();
    expect(prisma.photo.updateMany).toHaveBeenCalledWith({
      where: {
        id: PHOTO_ID,
        imagekitFileId: "",
        userId: 4,
        locationId: LOCATION_ID,
      },
      data: { imagekitFileId: FILE_ID, imagekitFilePath: FILE_PATH },
    });
    expect((await response.json()).photo).toMatchObject({
      id: PHOTO_ID,
      imagekitFilePath: FILE_PATH,
      url: SIGNED_URL,
    });
  });

  it.each([
    "/development/users/5/photos/photo_11111111-1111-4111-8111-111111111111_abc123.jpg",
    "/development/users/4/photos/../5/another-photo.jpg",
  ])(
    "rejects a file outside the uploader's photo folder: %s",
    async (filePath) => {
      vi.mocked(getStorageFileDetails).mockResolvedValue({
        fileId: FILE_ID,
        filePath,
        fileType: "image",
        size: 8,
      });

      const response = await POST(makeRequest(), makeParams());

      expect(response.status).toBe(400);
      expect(fetch).not.toHaveBeenCalled();
      expect(deleteFromImageKit).not.toHaveBeenCalled();
      expect(prisma.photo.updateMany).not.toHaveBeenCalled();
    },
  );

  it("rejects an oversized stored upload before fetching it", async () => {
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: FILE_ID,
      filePath: FILE_PATH,
      fileType: "image",
      size: 15 * 1024 * 1024 + 1,
    });

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("stops a response that exceeds the scan size limit while streaming", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(new Uint8Array(15 * 1024 * 1024 + 1)),
    );

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(500);
    expect(scanFile).not.toHaveBeenCalled();
    expect(prisma.photo.updateMany).not.toHaveBeenCalled();
  });

  it("keeps a pending upload retryable when fetching the scan fails", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("network error"));

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(500);
    expect(prisma.photo.deleteMany).not.toHaveBeenCalled();
    expect(deleteFromImageKit).not.toHaveBeenCalled();
    expect(prisma.photo.updateMany).not.toHaveBeenCalled();
  });

  it("deletes an infected file only after removing its still-pending record", async () => {
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: true,
      viruses: ["Eicar-Test-Signature"],
      scannerAvailable: true,
    });

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("SECURITY_VIOLATION");
    expect(prisma.photo.deleteMany).toHaveBeenCalledWith({
      where: {
        id: PHOTO_ID,
        imagekitFileId: "",
        userId: 4,
        locationId: LOCATION_ID,
      },
    });
    expect(deleteFromImageKit).toHaveBeenCalledWith(FILE_ID);
    expect(prisma.securityLog.create).toHaveBeenCalled();
    expect(prisma.photo.updateMany).not.toHaveBeenCalled();
  });

  it("does not delete a file if another request has already confirmed it", async () => {
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: true,
      scannerAvailable: true,
    });

    vi.mocked(prisma.photo.deleteMany).mockResolvedValue({ count: 0 });

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(409);
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("never deletes a blocked upload already referenced by another photo", async () => {
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: true,
      scannerAvailable: true,
    });
    vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 123 } as never);
    const response = await POST(makeRequest(), makeParams());
    expect(response.status).toBe(409);
    expect(prisma.photo.deleteMany).not.toHaveBeenCalled();
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("reports a storage cleanup failure instead of treating it as success", async () => {
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: true,
      scannerAvailable: true,
    });
    vi.mocked(deleteFromImageKit).mockResolvedValue({
      success: false,
      error: "storage unavailable",
    });

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(500);
    expect((await response.json()).code).toBe("CLEANUP_ERROR");
    expect(prisma.securityLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({ storageDeleted: false }),
        }),
      }),
    );
  });

  it("does not confirm a photo that was changed during scanning", async () => {
    vi.mocked(prisma.photo.updateMany).mockResolvedValue({ count: 0 });

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(409);
    expect(deleteFromImageKit).not.toHaveBeenCalled();
  });

  it("returns 401 before accessing storage when unauthenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: false,
      error: "Authentication required",
    } as never);

    const response = await POST(makeRequest(), makeParams());

    expect(response.status).toBe(401);
    expect(prisma.photo.findUnique).not.toHaveBeenCalled();
    expect(getStorageFileDetails).not.toHaveBeenCalled();
  });
});
