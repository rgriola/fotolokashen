import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  createPhotoDownloadUrl,
  inspectPhotoGps,
  PhotoGpsDiagnosticError,
} from "../photo-gps-diagnostic";

describe("photo GPS diagnostic", () => {
  it("serves selected file bytes as a generic download, not active content", async () => {
    const contents =
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const file = new File([contents], "photo.svg", { type: "image/svg+xml" });
    const url = createPhotoDownloadUrl(file);

    try {
      const response = await fetch(url);
      expect(response.headers.get("content-type")).toBe(
        "application/octet-stream",
      );
      expect(await response.text()).toBe(contents);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  it("reports GPS tags without exposing their values", async () => {
    const image = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "blue" },
    })
      .jpeg()
      .withExifMerge({
        IFD3: {
          GPSLatitudeRef: "N",
          GPSLatitude: "40/1 45/1 0/1",
          GPSLongitudeRef: "W",
          GPSLongitude: "73/1 59/1 0/1",
        },
      })
      .toBuffer();

    await expect(
      inspectPhotoGps(
        new File([new Uint8Array(image)], "photo.jpg", { type: "image/jpeg" }),
      ),
    ).resolves.toEqual({
      fileType: "image/jpeg",
      exifFound: true,
      latitudeFound: true,
      longitudeFound: true,
    });
  });

  it("reports missing tags in a photo without EXIF", async () => {
    const image = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "blue" },
    })
      .jpeg()
      .toBuffer();

    await expect(
      inspectPhotoGps(
        new File([new Uint8Array(image)], "photo.jpg", { type: "image/jpeg" }),
      ),
    ).resolves.toEqual({
      fileType: "image/jpeg",
      exifFound: false,
      latitudeFound: false,
      longitudeFound: false,
    });
  });

  it("surfaces unreadable files as errors", async () => {
    await expect(
      inspectPhotoGps(
        new File(["not an image"], "invalid.jpg", { type: "image/jpeg" }),
      ),
    ).rejects.toEqual(new PhotoGpsDiagnosticError("Parse metadata"));
  });

  it("distinguishes file access failures from parser failures", async () => {
    const file = new File([], "photo.jpg", { type: "image/jpeg" });
    Object.defineProperty(file, "arrayBuffer", {
      value: () => Promise.reject(new Error("private file details")),
    });

    await expect(inspectPhotoGps(file)).rejects.toEqual(
      new PhotoGpsDiagnosticError("Read file"),
    );
  });
});
