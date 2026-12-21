import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhotoGallery } from "./PhotoGallery";
import type { Photo } from "@/types/photo";

describe("location photo gallery", () => {
  it("shows a saved photo caption in the details view", () => {
    const photo: Photo = {
      id: 1,
      placeId: "place-1",
      userId: 1,
      imagekitFileId: "file-1",
      imagekitFilePath: "/photo.jpg",
      originalFilename: "photo.jpg",
      fileSize: 100,
      mimeType: "image/jpeg",
      width: 10,
      height: 10,
      isPrimary: true,
      caption: "A saved caption",
      uploadedAt: new Date("2026-01-01"),
    };
    const markup = renderToStaticMarkup(
      createElement(PhotoGallery, { photos: [photo], showCaption: true }),
    );
    expect(markup).toContain("&quot;A saved caption&quot;");
  });

  it("displays a signed shared photo without requiring storage metadata", () => {
    const markup = renderToStaticMarkup(
      createElement(PhotoGallery, {
        photos: [{ id: 2, isPrimary: true, url: "https://images.example.test/shared.jpg" }],
        showCaption: false,
      }),
    );
    expect(markup).toContain("https://images.example.test/shared.jpg");
    expect(markup).not.toContain("File:");
  });
});
