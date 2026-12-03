import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage", () => ({
  getStorageFileDetails: vi.fn(),
}));

import { getStorageFileDetails } from "@/lib/storage";
import { photoUploadsBelongToUser } from "../photo-upload-ownership";

const FILE_ID = "file-123";
const FILE_PATH = "/development/users/42/photos/photo.jpg";

describe("photoUploadsBelongToUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accepts files whose authoritative ID and path belong to the uploader", async () => {
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: FILE_ID,
      filePath: FILE_PATH,
      fileType: "image",
      size: 1024,
    });

    await expect(
      photoUploadsBelongToUser([{ fileId: FILE_ID, filePath: FILE_PATH }], 42),
    ).resolves.toBe(true);
  });

  it.each([
    ["another user's folder", "/development/users/7/photos/photo.jpg"],
    ["a mismatched supplied path", "/development/users/42/photos/other.jpg"],
    ["a nested path", "/development/users/42/photos/nested/photo.jpg"],
  ])("rejects %s", async (_reason, filePath) => {
    vi.mocked(getStorageFileDetails).mockResolvedValue({
      fileId: FILE_ID,
      filePath,
      fileType: "image",
      size: 1024,
    });

    await expect(
      photoUploadsBelongToUser([{ fileId: FILE_ID, filePath: FILE_PATH }], 42),
    ).resolves.toBe(false);
  });

  it("rejects missing storage records and non-image files", async () => {
    vi.mocked(getStorageFileDetails)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        fileId: FILE_ID,
        filePath: FILE_PATH,
        fileType: "non-image",
        size: 1024,
      });

    await expect(
      photoUploadsBelongToUser(
        [
          { fileId: FILE_ID, filePath: FILE_PATH },
          { fileId: FILE_ID, filePath: FILE_PATH },
        ],
        42,
      ),
    ).resolves.toBe(false);
  });

  it("rejects malformed references without querying storage", async () => {
    await expect(
      photoUploadsBelongToUser([{ fileId: FILE_ID, filePath: null }], 42),
    ).resolves.toBe(false);

    expect(getStorageFileDetails).not.toHaveBeenCalled();
  });
});
