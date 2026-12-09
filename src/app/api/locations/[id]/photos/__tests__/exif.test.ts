/** Verifies iOS photo association saves the full EXIF field set. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: {
    location: { findUnique: vi.fn(), findFirst: vi.fn() },
    photo: { create: vi.fn(), count: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([{ mediaDeletionPending: false }]),
    $transaction: vi.fn(),
    stagedPhotoUpload: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  authErrorResponse: vi.fn(),
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500) =>
    new Response(JSON.stringify({ error: message }), { status }),
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { UPLOAD: {} },
}));

vi.mock("@/lib/storage", () => ({
  getImageKitUrl: vi.fn(),
  getPhotoVariants: vi.fn().mockReturnValue(null),
  attachSignedPhotoUrls: vi.fn((photo: Record<string, unknown>) => ({
    ...photo,
    url: "https://example.test/signed.jpg",
    thumbnailUrl: "https://example.test/signed-thumbnail.jpg",
    sizes: null,
    signedUrlExpiresAt: null,
  })),
  getStorageFileDetails: vi.fn(),
}));

import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { getStorageFileDetails } from "@/lib/storage";
import { GET, POST } from "../route";

const params = { params: Promise.resolve({ id: "9" }) };

function associate(body: object) {
  return POST(
    new NextRequest("https://example.test/api/locations/9/photos", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    params,
  );
}

const base = {
  fileId: "file-1",
  filePath: "/development/users/4/photos/a.jpg",
  url: "https://example.test/a.jpg",
  width: 100,
  height: 50,
};

describe("POST /api/locations/[id]/photos EXIF", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.photo.count).mockResolvedValue(0);
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 4 },
    } as never);
    vi.mocked(prisma.location.findUnique).mockResolvedValue({
      id: 9,
      createdBy: 4,
      placeId: "place-9",
    } as never);
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: base.fileId,
      filePath: base.filePath,
      fileType: "image",
      size: 1024,
    });
    vi.mocked(prisma.photo.create).mockImplementation((async ({
      data,
    }: {
      data: Record<string, unknown>;
    }) => ({
      id: 1,
      uploadedAt: new Date(),
      isPrimary: false,
      ...data,
    })) as never);
  });

  it("rejects association into another user's location", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({
      id: 9, placeId: "place-9", createdBy: 8,
    } as never);
    expect((await associate(base)).status).toBe(403);
    expect(prisma.photo.create).not.toHaveBeenCalled();
  });

  it("rejects a photo after cleanup has claimed its staged upload", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValueOnce({
      userId: 4, fileId: base.fileId, filePath: base.filePath, status: "deleting",
    } as never);
    expect((await associate(base)).status).toBe(409);
    expect(prisma.photo.create).not.toHaveBeenCalled();
  });

  it("saves every EXIF field sent by iOS", async () => {
    const response = await associate({
      ...base,
      gpsLatitude: 40.75,
      gpsLongitude: -73.98,
      gpsAltitude: 10,
      dateTaken: "2024-05-06T07:08:09Z",
      cameraMake: "Apple",
      cameraModel: "iPhone 16",
      lensMake: "Apple",
      lensModel: "iPhone 16 back camera",
      iso: 64,
      focalLength: "6.8mm",
      aperture: "f/1.6",
      shutterSpeed: "1/500",
      exposureMode: "Auto",
      whiteBalance: "Auto",
      flash: "Off",
      orientation: 6,
      colorSpace: "sRGB",
    });

    expect(response.status).toBe(201);
    const data = vi.mocked(prisma.photo.create).mock.calls[0][0].data;
    expect(data).toMatchObject({
      gpsLatitude: 40.75,
      gpsLongitude: -73.98,
      gpsAltitude: 10,
      hasGpsData: true,
      cameraMake: "Apple",
      cameraModel: "iPhone 16",
      lensMake: "Apple",
      lensModel: "iPhone 16 back camera",
      iso: 64,
      focalLength: "6.8mm",
      aperture: "f/1.6",
      shutterSpeed: "1/500",
      exposureMode: "Auto",
      whiteBalance: "Auto",
      flash: "Off",
      orientation: 6,
      colorSpace: "sRGB",
    });
    expect(data.dateTaken).toEqual(new Date("2024-05-06T07:08:09Z"));
  });

  it("still accepts GPS-only requests from older iOS builds", async () => {
    const response = await associate({
      ...base,
      gpsLatitude: 1,
      gpsLongitude: 2,
    });

    expect(response.status).toBe(201);
    expect(vi.mocked(prisma.photo.create).mock.calls[0][0].data).toMatchObject({
      gpsLatitude: 1,
      gpsLongitude: 2,
      hasGpsData: true,
      cameraMake: null,
    });
  });

  it("rejects a photo whose authoritative storage path differs", async () => {
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: base.fileId,
      filePath: "/development/users/7/photos/a.jpg",
      fileType: "image",
      size: 1024,
    });

    const response = await associate(base);

    expect(response.status).toBe(400);
    expect(prisma.photo.create).not.toHaveBeenCalled();
  });

  it("allows the 25th photo but rejects the 26th", async () => {
    vi.mocked(prisma.photo.count).mockResolvedValue(24);
    expect((await associate(base)).status).toBe(201);

    vi.mocked(prisma.photo.count).mockResolvedValue(25);
    const response = await associate(base);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "A location can have at most 25 photos.",
    });
    expect(prisma.photo.create).toHaveBeenCalledTimes(1);
  });

  it("returns up to 25 photos by default", async () => {
    vi.mocked(prisma.location.findFirst).mockResolvedValue({ id: 9 } as never);
    vi.mocked(prisma.photo.count).mockResolvedValue(25);
    vi.mocked(prisma.photo.findMany).mockResolvedValue([]);

    const response = await GET(
      new NextRequest("https://example.test/api/locations/9/photos"),
      params,
    );

    expect(response.status).toBe(200);
    expect(prisma.photo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 25 }),
    );
    expect((await response.json()).pagination).toMatchObject({
      limit: 25,
      total: 25,
      totalPages: 1,
    });
  });
});
