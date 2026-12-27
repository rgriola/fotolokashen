import { beforeEach, describe, expect, it, vi } from "vitest";

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ default: { $queryRaw: queryRaw } }));
vi.mock("@/lib/storage", () => ({
  IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/example",
}));

import { searchByBio, searchByUsername } from "@/lib/search-utils";

describe("raw user search profile images", () => {
  beforeEach(() => {
    queryRaw.mockReset();
    queryRaw.mockResolvedValue([
      {
        id: 1,
        avatar: "/development/users/1/avatars/a.jpg",
        score: 1,
      },
    ]);
  });

  it.each([
    ["username", () => searchByUsername("example")],
    ["bio", () => searchByBio("example")],
  ])("returns an absolute image URL for %s search", async (_name, search) => {
    const results = await search();
    expect(results[0].avatar).toBe(
      "https://ik.imagekit.io/example/development/users/1/avatars/a.jpg",
    );
  });
});
