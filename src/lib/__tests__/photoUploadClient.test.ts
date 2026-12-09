/** Verifies browser photo upload helpers shared by the web upload forms. */
import { describe, expect, it, vi } from "vitest";
import { PHOTO_UPLOAD } from "@/lib/constants/upload";
import { TOAST } from "@/lib/constants/messages";
import { normalizeUploadMetadata } from "@/lib/photo-exif";
import {
  buildUploadMetadata,
  encodeWithinTarget,
  fitWithin,
  photoUploadErrorFromResponse,
} from "@/lib/photo-upload-client";

describe("photoUploadErrorFromResponse", () => {
  it("maps Vercel's plain-text 413 to a readable message", async () => {
    const error = await photoUploadErrorFromResponse(
      new Response("Request Entity Too Large", { status: 413 }),
    );
    expect(error.message).toBe(TOAST.PHOTO.TOO_LARGE_TO_UPLOAD);
    expect(error.status).toBe(413);
  });

  it("uses the server's JSON error message", async () => {
    const error = await photoUploadErrorFromResponse(
      Response.json({ error: "File failed security scan" }, { status: 400 }),
    );
    expect(error.message).toBe("File failed security scan");
  });

  it("falls back to a generic message for non-JSON errors", async () => {
    const error = await photoUploadErrorFromResponse(
      new Response("<html>Bad Gateway</html>", { status: 502 }),
    );
    expect(error.message).toBe(TOAST.PHOTO.UPLOAD_SERVER_ERROR(502));
  });

  it("uses Retry-After to explain when a throttled upload can be retried", async () => {
    const error = await photoUploadErrorFromResponse(
      new Response("Too many requests", {
        status: 429,
        headers: { "Retry-After": "61" },
      }),
    );
    expect(error.status).toBe(429);
    expect(error.message).toBe(TOAST.PHOTO.RATE_LIMIT_RETRY(2));
  });

  it("handles date and invalid Retry-After headers", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const dateError = await photoUploadErrorFromResponse(
        new Response(null, {
          status: 429,
          headers: { "Retry-After": "Thu, 01 Jan 2026 00:01:00 GMT" },
        }),
      );
      expect(dateError.message).toBe(TOAST.PHOTO.RATE_LIMIT_RETRY(1));
      const invalid = await photoUploadErrorFromResponse(
        new Response(null, { status: 429, headers: { "Retry-After": "bad" } }),
      );
      expect(invalid.message).toBe(TOAST.PHOTO.RATE_LIMITED);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fitWithin", () => {
  it("scales the longest side down to the shared maximum", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 3000, height: 2250 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 2250, height: 3000 });
  });

  it("keeps images that already fit", () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
  });
});

describe("encodeWithinTarget", () => {
  const blobOf = (bytes: number) => new Blob([new Uint8Array(bytes)]);

  it("stops at the first quality that meets the size target", async () => {
    const qualities: number[] = [];
    const blob = await encodeWithinTarget(async (quality) => {
      qualities.push(quality);
      return blobOf(quality > 0.7 ? 3_000_000 : 1_000_000);
    });
    expect(qualities).toEqual([0.9, 0.8, 0.7]);
    expect(blob.size).toBeLessThanOrEqual(PHOTO_UPLOAD.TARGET_BYTES);
  });

  it("stops at the quality floor when the target cannot be met", async () => {
    const qualities: number[] = [];
    await encodeWithinTarget(async (quality) => {
      qualities.push(quality);
      return blobOf(3_000_000);
    });
    expect(qualities).toEqual([0.9, 0.8, 0.7, 0.6, 0.5, 0.4]);
  });
});

describe("buildUploadMetadata", () => {
  it("round-trips browser EXIF through the server's metadata normalizer", () => {
    const fields = normalizeUploadMetadata(
      JSON.parse(
        JSON.stringify(
          buildUploadMetadata({
            hasGPS: true,
            lat: 40.75,
            lng: -73.98,
            altitude: 12,
            dateTaken: new Date("2024-05-06T07:08:09Z"),
            camera: { make: "Apple", model: "iPhone 15 Pro" },
            lens: { make: "Apple", model: "Back camera" },
            iso: 125,
            focalLength: "6.8mm",
            aperture: "f/1.8",
            exposureTime: "1/120s",
            exposureMode: "Auto exposure",
            whiteBalance: "Auto white balance",
            flash: "Flash did not fire",
            orientation: 6,
          }),
        ),
      ),
    );

    expect(fields).toMatchObject({
      hasGpsData: true,
      gpsLatitude: 40.75,
      gpsLongitude: -73.98,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lensModel: "Back camera",
      iso: 125,
      shutterSpeed: "1/120s",
      exposureMode: "Auto exposure",
      whiteBalance: "Auto white balance",
      flash: "Flash did not fire",
      orientation: 6,
    });
    expect(fields.dateTaken?.toISOString()).toBe("2024-05-06T07:08:09.000Z");
  });
});
