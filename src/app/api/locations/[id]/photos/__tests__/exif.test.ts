/** Verifies iOS photo association saves the full EXIF field set. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: {
    location: { findUnique: vi.fn() },
    photo: { create: vi.fn() },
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
import { POST } from "../route";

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
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 4 },
    } as never);
    vi.mocked(prisma.location.findUnique).mockResolvedValue({
      id: 9,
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
});
