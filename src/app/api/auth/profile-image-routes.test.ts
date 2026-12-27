import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  scan: vi.fn(),
  limit: vi.fn(),
}));

vi.mock("@vercel/functions", () => ({ metric: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: { user: { findUnique: mocks.findUnique, update: mocks.update } },
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(async () => ({ authorized: true, user: { id: 1 } })),
  apiResponse: (body: unknown, status = 200) =>
    NextResponse.json(body, { status }),
  apiError: (message: string, status = 500) =>
    NextResponse.json({ error: message }, { status }),
  authErrorResponse: () => NextResponse.json({}, { status: 401 }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: mocks.limit,
  RateLimitPresets: { UPLOAD: {} },
}));
vi.mock("@/lib/virus-scan", () => ({ scanFile: mocks.scan }));
vi.mock("@/lib/storage", () => ({
  IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/example",
  uploadToImageKit: mocks.upload,
  deleteFromImageKit: mocks.remove,
  getImageKitFolder: (path: string) => `/development/${path}`,
}));

import { POST as uploadAvatar } from "./avatar/route";
import { POST as uploadBanner } from "./banner/route";

describe.each([
  {
    type: "avatar",
    field: "avatar",
    urlField: "avatarUrl",
    upload: uploadAvatar,
  },
  {
    type: "banner",
    field: "bannerImage",
    urlField: "bannerUrl",
    upload: uploadBanner,
  },
] as const)("$type image upload", ({ type, field, urlField, upload }) => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUnique.mockResolvedValue(null);
    mocks.update.mockResolvedValue({});
    mocks.limit.mockResolvedValue(null);
    mocks.scan.mockResolvedValue({ isInfected: false });
    mocks.upload.mockResolvedValue({
      success: true,
      url: `https://ik.imagekit.io/example/development/users/1/${type}s/new.jpg`,
      filePath: `/development/users/1/${type}s/new.jpg`,
      fileId: "file-1",
    });
  });

  it.each(["test", "production"])(
    "stores the provider path and returns a complete URL in %s mode",
    async (mode) => {
      vi.stubEnv("NODE_ENV", mode);
      const form = new FormData();
      form.set(type, new File(["image"], "image.jpg", { type: "image/jpeg" }));
      const response = await upload(
        new NextRequest(`http://localhost/api/auth/${type}`, {
          method: "POST",
          body: form,
        }),
      );

      expect(response.status).toBe(200);
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            [field]: `/development/users/1/${type}s/new.jpg`,
          }),
        }),
      );
      expect((await response.json())[urlField]).toBe(
        `https://ik.imagekit.io/example/development/users/1/${type}s/new.jpg`,
      );
    },
  );

  it.each(["test", "production"])(
    "keeps the JSON upload contract and stores a relative path in %s mode",
    async (mode) => {
      vi.stubEnv("NODE_ENV", mode);
      const url = `https://ik.imagekit.io/example/development/users/1/${type}s/new.jpg?updatedAt=1`;
      const response = await upload(
        new NextRequest(`http://localhost/api/auth/${type}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ [urlField]: url, fileId: "file-1" }),
        }),
      );

      expect(response.status).toBe(200);
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            [field]: `/development/users/1/${type}s/new.jpg?updatedAt=1`,
          }),
        }),
      );
      expect((await response.json())[urlField]).toBe(url);
    },
  );
});
