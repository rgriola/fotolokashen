import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    location: { create: vi.fn() },
    userSave: { create: vi.fn() },
    photo: { createMany: vi.fn() },
  },
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  withAuth: (handler: unknown) => handler,
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { LENIENT: {} },
}));
vi.mock("@/lib/photo-upload-ownership", () => ({
  photoUploadsBelongToUser: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/storage", () => ({ attachSignedPhotoUrls: vi.fn() }));

import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { POST } from "./route";

function requestWithPhotos(count: number) {
  return new NextRequest("https://example.test/api/locations", {
    method: "POST",
    body: JSON.stringify({
      placeId: "place-1",
      name: "Location",
      address: "Address",
      latitude: 1,
      longitude: 2,
      photos: Array.from({ length: count }, (_, index) => ({
        fileId: `file-${index}`,
        filePath: `/photo-${index}.jpg`,
      })),
    }),
  });
}

describe("POST /api/locations photo limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    } as never);
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.location.create).mockResolvedValue({ id: 1 } as never);
    vi.mocked(prisma.userSave.create).mockResolvedValue({ id: 1 } as never);
  });

  it("accepts 25 photos and rejects 26 before creating the location", async () => {
    expect((await POST(requestWithPhotos(25))).status).toBe(201);
    expect(prisma.photo.createMany).toHaveBeenCalledTimes(1);

    const response = await POST(requestWithPhotos(26));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "PHOTO_LIMIT_EXCEEDED",
    });
    expect(prisma.location.create).toHaveBeenCalledTimes(1);
  });
});
