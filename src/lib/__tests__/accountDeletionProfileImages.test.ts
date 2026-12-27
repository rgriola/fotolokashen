import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  findPhotos: vi.fn(),
  createCleanup: vi.fn(),
  deleteUser: vi.fn(),
  createLog: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({
        user: { findUnique: mocks.findUser, delete: mocks.deleteUser },
        photo: { findMany: mocks.findPhotos },
        accountMediaCleanup: { create: mocks.createCleanup },
        securityLog: { create: mocks.createLog },
      }),
  },
}));
vi.mock("@/lib/storage", () => ({
  getImageKitUrl: (path: string) => `https://ik.imagekit.io/example${path}`,
}));

import { deleteAccountAndQueueMedia } from "@/lib/account-deletion";

describe("account deletion profile image paths", () => {
  it("includes relative profile images in cleanup while ignoring external URLs", async () => {
    mocks.findUser.mockResolvedValue({
      avatar: "/legacy/avatar.jpg?updatedAt=1",
      bannerImage: "https://external.example/banner.jpg",
      avatarFileId: "avatar-file",
      bannerFileId: null,
    });
    mocks.findPhotos.mockResolvedValue([]);
    mocks.createCleanup.mockResolvedValue({ id: "cleanup-1" });
    mocks.deleteUser.mockResolvedValue({});
    mocks.createLog.mockResolvedValue({});

    await expect(deleteAccountAndQueueMedia(1)).resolves.toBe("cleanup-1");
    const data = mocks.createCleanup.mock.calls[0][0].data;
    expect(data.purgeUrls).toContain(
      "https://ik.imagekit.io/example/legacy/avatar.jpg*",
    );
    expect(data.purgeUrls).not.toContain(
      "https://external.example/banner.jpg*",
    );
    expect(data.fileIds).toEqual(["avatar-file"]);
  });
});
