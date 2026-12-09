import { describe, expect, it, vi } from "vitest";
import { uploadCachedPhotos } from "@/lib/resumable-photo-upload";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

function photo(id: string, isPrimary = false): CachedPhoto {
  return {
    id,
    file: new File(["photo"], `${id}.jpg`, { type: "image/jpeg" }),
    preview: `blob:${id}`,
    originalFilename: `${id}.jpg`,
    fileSize: 5,
    mimeType: "image/jpeg",
    isPrimary,
    uploading: false,
    uploadProgress: 0,
  };
}

function uploaded(source: CachedPhoto): UploadedPhotoData {
  return {
    imagekitFileId: source.id,
    imagekitFilePath: `/photos/${source.id}.jpg`,
    originalFilename: source.originalFilename,
    fileSize: 5,
    mimeType: "image/jpeg",
    width: 3000,
    height: 2000,
    url: `https://example.com/${source.id}`,
    isPrimary: source.isPrimary,
    caption: source.caption,
    cameraMake: "Camera",
    gpsLatitude: 42,
  };
}

describe("uploadCachedPhotos", () => {
  it("reuses completed uploads after failure and honors changed captions and primary photo", async () => {
    const first = photo("first", true);
    const second = photo("second");
    const third = photo("third");
    const completed = new Map<string, UploadedPhotoData>();
    const callbacks = {
      started: vi.fn(),
      succeeded: vi.fn(),
      failed: vi.fn(),
    };
    const upload = vi.fn(async (source: CachedPhoto) => {
      if (source.id === "second" && upload.mock.calls.length === 2) {
        throw new Error("Too many requests");
      }
      return uploaded(source);
    });

    await expect(
      uploadCachedPhotos([first, second, third], completed, upload, callbacks),
    ).rejects.toThrow("Too many requests");
    expect(upload.mock.calls.map(([source]) => source.id)).toEqual([
      "first",
      "second",
    ]);
    expect(callbacks.failed).toHaveBeenCalledOnce();

    const retry = [
      { ...first, isPrimary: false, caption: "Updated caption" },
      { ...second, isPrimary: true },
      third,
    ];
    const results = await uploadCachedPhotos(
      retry,
      completed,
      upload,
      callbacks,
    );
    expect(upload.mock.calls.map(([source]) => source.id)).toEqual([
      "first",
      "second",
      "second",
      "third",
    ]);
    expect(results.map((result) => result.imagekitFileId)).toEqual([
      "first",
      "second",
      "third",
    ]);
    expect(results[0]).toMatchObject({
      caption: "Updated caption",
      isPrimary: false,
      width: 3000,
      height: 2000,
      cameraMake: "Camera",
      gpsLatitude: 42,
    });
    expect(results[1].isPrimary).toBe(true);

    await uploadCachedPhotos(retry.slice(1), completed, upload, callbacks);
    expect(upload).toHaveBeenCalledTimes(4);
  });
});
