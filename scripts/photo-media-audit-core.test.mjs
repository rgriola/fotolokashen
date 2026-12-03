import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { auditPhotoReferences } from "./photo-media-audit-core.mjs";

const validPhoto = {
  id: 1,
  userId: 42,
  imagekitFileId: "file-1",
  imagekitFilePath: "/development/users/42/photos/photo.jpg",
};

function storedFile(photo, overrides = {}) {
  return {
    fileId: photo.imagekitFileId,
    filePath: photo.imagekitFilePath,
    fileType: "image",
    ...overrides,
  };
}

describe("auditPhotoReferences", () => {
  it("verifies a matching image in the uploader's photo folder", async () => {
    const report = await auditPhotoReferences([validPhoto], async (fileId) =>
      storedFile(validPhoto, { fileId }),
    );

    assert.deepEqual(report.counts, { verified: 1 });
    assert.deepEqual(report.findings, []);
  });

  it("reports missing files, non-images, path mismatches and foreign folders", async () => {
    const photos = [
      validPhoto,
      { ...validPhoto, id: 2, imagekitFileId: "missing" },
      { ...validPhoto, id: 3, imagekitFileId: "text" },
      { ...validPhoto, id: 4, imagekitFileId: "changed-path" },
      {
        ...validPhoto,
        id: 5,
        imagekitFileId: "foreign",
        imagekitFilePath: "/development/users/7/photos/photo.jpg",
      },
    ];
    const report = await auditPhotoReferences(photos, async (fileId) => {
      if (fileId === "missing") return null;
      if (fileId === "text")
        return storedFile(validPhoto, { fileId, fileType: "file" });
      if (fileId === "changed-path") {
        return storedFile(validPhoto, {
          fileId,
          filePath: "/development/users/42/photos/other.jpg",
        });
      }
      if (fileId === "foreign") {
        return storedFile(validPhoto, {
          fileId,
          filePath: "/development/users/7/photos/photo.jpg",
        });
      }
      return storedFile(validPhoto, { fileId });
    });

    assert.deepEqual(report.counts, {
      verified: 1,
      "storage-file-missing": 1,
      "not-an-image": 1,
      "path-mismatch": 1,
      "not-in-uploader-folder": 1,
    });
  });

  it("flags duplicate references and storage errors without exposing file paths", async () => {
    const photos = [
      validPhoto,
      { ...validPhoto, id: 2 },
      { ...validPhoto, id: 3, imagekitFileId: "error" },
    ];
    const report = await auditPhotoReferences(photos, async (fileId) => {
      if (fileId === "error") throw new Error("provider unavailable");
      return storedFile(validPhoto, { fileId });
    });

    assert.deepEqual(report.counts, {
      "duplicate-file-id": 2,
      "storage-error": 1,
    });
    assert.deepEqual(report.findings, [
      { photoId: 1, status: "duplicate-file-id" },
      { photoId: 2, status: "duplicate-file-id" },
      { photoId: 3, status: "storage-error" },
    ]);
  });

  it("reports storage HTTP errors by status code without exposing messages", async () => {
    const report = await auditPhotoReferences(
      [{ ...validPhoto, imagekitFileId: "rate-limited" }],
      async () => {
        throw {
          $ResponseMetadata: { statusCode: 429 },
          message: "provider response may contain sensitive details",
        };
      },
    );

    assert.deepEqual(report.counts, { "storage-error-429": 1 });
    assert.deepEqual(report.findings, [
      { photoId: validPhoto.id, status: "storage-error-429" },
    ]);
  });

  it("does not query ImageKit for incomplete, pending or ownerless records", async () => {
    const photos = [
      { ...validPhoto, id: 1, imagekitFileId: "" },
      { ...validPhoto, id: 2, userId: null },
      {
        ...validPhoto,
        id: 3,
        imagekitFileId: "missing-path",
        imagekitFilePath: "",
      },
    ];
    let lookups = 0;
    const report = await auditPhotoReferences(photos, async () => {
      lookups++;
      return null;
    });

    assert.equal(lookups, 0);
    assert.deepEqual(report.counts, {
      pending: 1,
      "missing-uploader": 1,
      "missing-database-path": 1,
    });
  });
});
