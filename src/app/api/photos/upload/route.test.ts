/** Verifies that the server upload pipeline removes embedded location metadata. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import exifr from "exifr";
import sharp from "sharp";
import { POST } from "./route";

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));

vi.mock("@/lib/storage", () => ({
  uploadToImageKit: vi.fn(),
  getPhotoVariants: vi.fn().mockReturnValue(null),
  getSignedOriginalUrl: vi.fn().mockReturnValue("https://example.test/signed"),
  getSignedPhotoVariants: vi.fn().mockReturnValue({
    thumbnail: "https://example.test/thumbnail",
    card: "https://example.test/card",
    gallery: "https://example.test/gallery",
    full: "https://example.test/full",
    og: "https://example.test/og",
  }),
  getSignedPhotoUrlExpiresAt: vi
    .fn()
    .mockReturnValue("2026-01-01T01:00:00.000Z"),
}));

vi.mock("@/lib/virus-scan", () => ({
  scanFile: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { UPLOAD: {} },
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    securityLog: { create: vi.fn() },
    stagedPhotoUpload: {
      create: vi.fn().mockResolvedValue({ id: "intent-1" }),
      update: vi.fn().mockResolvedValue({}),
    },
  },
}));

import { requireAuth } from "@/lib/api-middleware";
import { uploadToImageKit } from "@/lib/storage";
import { scanFile } from "@/lib/virus-scan";
import prisma from "@/lib/prisma";

function requestWithImage(
  image: Uint8Array<ArrayBuffer>,
  uploadType: "location" | "avatar" | "banner",
  metadata: object | null = { hasGPS: true, lat: 37, lng: -122 },
) {
  const form = new FormData();
  form.set("photo", new Blob([image], { type: "image/jpeg" }), "photo.jpg");
  form.set("uploadType", uploadType);
  if (metadata) form.set("metadata", JSON.stringify(metadata));
  return new NextRequest("https://example.test/api/photos/upload", {
    method: "POST",
    body: form,
  });
}

describe("server-mediated photo upload metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 4 },
    } as never);
    vi.mocked(scanFile).mockResolvedValue({
      isInfected: false,
      scannerAvailable: true,
    });
    vi.mocked(uploadToImageKit).mockResolvedValue({
      success: true,
      fileId: "test-file",
      filePath: "/development/users/4/photos/test.jpg",
      url: "https://example.test/test.jpg",
    });
    vi.mocked(prisma.stagedPhotoUpload.create).mockResolvedValue({ id: "intent-1" } as never);
    vi.mocked(prisma.stagedPhotoUpload.update).mockResolvedValue({} as never);
  });

  it("fails closed before contacting storage if staging cannot be persisted", async () => {
    const source = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).jpeg().toBuffer();
    vi.mocked(prisma.stagedPhotoUpload.create).mockRejectedValueOnce(new Error("Database unavailable"));
    expect((await POST(requestWithImage(source, "location"))).status).toBe(500);
    expect(uploadToImageKit).not.toHaveBeenCalled();
  });

  it("does not return an upload reference if completion cannot be persisted", async () => {
    const source = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).jpeg().toBuffer();
    vi.mocked(prisma.stagedPhotoUpload.update).mockRejectedValueOnce(new Error("Database unavailable"));
    expect((await POST(requestWithImage(source, "location"))).status).toBe(500);
    expect(uploadToImageKit).toHaveBeenCalledOnce();
    expect(vi.mocked(prisma.stagedPhotoUpload.create).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(uploadToImageKit).mock.invocationCallOrder[0],
    );
  });

  it.each(["location", "avatar", "banner"] as const)(
    "strips GPS and applies orientation for a small %s JPEG",
    async (uploadType) => {
      const source = await sharp({
        create: {
          width: 8,
          height: 4,
          channels: 3,
          background: "red",
        },
      })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .withExifMerge({
          IFD3: {
            GPSLatitudeRef: "N",
            GPSLatitude: "37/1 46/1 0/1",
            GPSLongitudeRef: "W",
            GPSLongitude: "122/1 25/1 0/1",
          },
        })
        .withXmp(
          '<x:xmpmeta xmlns:x="adobe:ns:meta/"><gps>synthetic</gps></x:xmpmeta>',
        )
        .toBuffer();

      expect(await exifr.gps(source)).toBeDefined();
      const sourceMetadata = await sharp(source).metadata();
      expect(sourceMetadata.orientation).toBe(6);
      expect(sourceMetadata.xmp).toBeDefined();

      const response = await POST(
        requestWithImage(new Uint8Array(source), uploadType),
      );

      expect(response.status).toBe(201);
      const uploaded = vi.mocked(uploadToImageKit).mock.calls[0]?.[0].file;
      expect(Buffer.isBuffer(uploaded)).toBe(true);
      if (!Buffer.isBuffer(uploaded)) throw new Error("Missing uploaded image");
      const metadata = await sharp(uploaded).metadata();
      expect(metadata.exif).toBeUndefined();
      expect(metadata.xmp).toBeUndefined();
      expect(await exifr.gps(uploaded)).toBeUndefined();
      expect([metadata.width, metadata.height]).toEqual([4, 8]);
      const uploadResponse = await response.json();
      if (uploadType === "location") {
        expect(prisma.stagedPhotoUpload.update).toHaveBeenCalledWith({
          where: { id: "intent-1" },
          data: {
            fileId: "test-file",
            filePath: "/development/users/4/photos/test.jpg",
          },
        });
        expect(uploadResponse.metadata).toMatchObject({
          hasGPS: true,
          gpsLatitude: 37,
          gpsLongitude: -122,
        });
        expect(uploadResponse.upload.url).toBe("https://example.test/signed");
        expect(uploadResponse.signedUrlExpiresAt).not.toBeNull();
      } else {
        expect(prisma.stagedPhotoUpload.create).not.toHaveBeenCalled();
        expect(uploadResponse.upload.url).toBe("https://example.test/test.jpg");
        expect(uploadResponse.signedUrlExpiresAt).toBeNull();
      }
    },
  );

  it("preserves embedded EXIF in the response before stripping the file", async () => {
    const source = await sharp({
      create: { width: 8, height: 4, channels: 3, background: "green" },
    })
      .jpeg()
      .withExifMerge({
        IFD0: { Make: "Apple", Model: "iPhone 15 Pro" },
        IFD2: {
          DateTimeOriginal: "2024:05:06 07:08:09",
          LensModel: "iPhone 15 Pro back camera",
          ISOSpeedRatings: "125",
        },
        IFD3: {
          GPSLatitudeRef: "N",
          GPSLatitude: "40/1 45/1 0/1",
          GPSLongitudeRef: "W",
          GPSLongitude: "73/1 59/1 0/1",
        },
      })
      .toBuffer();

    const response = await POST(
      requestWithImage(new Uint8Array(source), "location", {
        hasGPS: false,
        lat: 0,
        lng: 0,
        camera: { make: "Client make" },
      }),
    );

    expect(response.status).toBe(201);
    const { metadata } = await response.json();
    expect(metadata).toMatchObject({
      hasGPS: true,
      cameraMake: "Client make",
      cameraModel: "iPhone 15 Pro",
      lensModel: "iPhone 15 Pro back camera",
      iso: 125,
    });
    expect(metadata.gpsLatitude).toBeCloseTo(40.75);
    expect(metadata.dateTaken).toEqual(expect.any(String));
    const uploaded = vi.mocked(uploadToImageKit).mock.calls[0]?.[0].file;
    if (!Buffer.isBuffer(uploaded)) throw new Error("Missing uploaded image");
    expect((await sharp(uploaded).metadata()).exif).toBeUndefined();
  });

  it("does not return metadata for profile images", async () => {
    const source = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "red" },
    })
      .jpeg()
      .withExifMerge({ IFD0: { Make: "Apple" } })
      .toBuffer();
    const response = await POST(
      requestWithImage(new Uint8Array(source), "avatar", null),
    );
    expect((await response.json()).metadata).toBeNull();
  });

  it("rejects oversized location photos with a JSON 413 before scanning", async () => {
    const tooLarge = new Uint8Array(4 * 1024 * 1024 + 1);
    const response = await POST(requestWithImage(tooLarge, "location"));

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(scanFile).not.toHaveBeenCalled();
    expect(uploadToImageKit).not.toHaveBeenCalled();
  });

  it("does not upload a file that cannot be decoded as an image", async () => {
    const response = await POST(
      requestWithImage(new TextEncoder().encode("not an image"), "location"),
    );

    expect(response.status).toBe(500);
    expect(uploadToImageKit).not.toHaveBeenCalled();
  });
});
