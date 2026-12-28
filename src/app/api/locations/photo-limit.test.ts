import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    location: { create: vi.fn() },
    userSave: { create: vi.fn() },
    photo: { createMany: vi.fn() },
    $queryRaw: vi.fn(),
    stagedPhotoUpload: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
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
vi.mock("@/lib/site-assessment-read", () => ({
  siteAssessmentReadsEnabled: () => false,
  siteAssessmentSelect: {},
}));

import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { POST } from "./route";

function requestWithPhotos(count: number, primaryIndex?: number, isPermanent?: unknown) {
  return new NextRequest("https://example.test/api/locations", {
    method: "POST",
    body: JSON.stringify({
      placeId: "place-1",
      name: "Location",
      address: "Address",
      latitude: 1,
      longitude: 2,
      ...(isPermanent === undefined ? {} : { isPermanent }),
      photos: Array.from({ length: count }, (_, index) => ({
        fileId: `file-${index}`,
        filePath: `/photo-${index}.jpg`,
        isPrimary: primaryIndex === index,
        caption: `Caption ${index}`,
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

  it.each([undefined, 2])("preserves primary selection %s with first-photo fallback", async (primaryIndex) => {
    expect((await POST(requestWithPhotos(3, primaryIndex))).status).toBe(201);
    const data = vi.mocked(prisma.photo.createMany).mock.calls[0][0]?.data as unknown as { isPrimary: boolean }[];
    expect(data.map((photo) => photo.isPrimary)).toEqual(
      primaryIndex === 2 ? [false, false, true] : [true, false, false],
    );
  });

  it("persists each uploaded photo's caption when creating a location", async () => {
    expect((await POST(requestWithPhotos(3))).status).toBe(201);
    expect(prisma.photo.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ imagekitFileId: "file-0", caption: "Caption 0" }),
        expect.objectContaining({ imagekitFileId: "file-2", caption: "Caption 2" }),
      ]),
    });
  });

  it("rejects an atomic location save when cleanup has fenced an upload", async () => {
    vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValueOnce({
      userId: 1, filePath: "/photo-0.jpg", status: "deleting",
    } as never);
    const response = await POST(requestWithPhotos(1));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PHOTO_UPLOAD_UNAVAILABLE" });
    expect(prisma.photo.createMany).not.toHaveBeenCalled();
  });

  it("allows non-admin false but rejects permanent creation and invalid values", async () => {
    expect((await POST(requestWithPhotos(0, undefined, false))).status).toBe(201);
    const forbidden = await POST(requestWithPhotos(0, undefined, true));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: "FORBIDDEN" });
    expect((await POST(requestWithPhotos(0, undefined, "true"))).status).toBe(400);
    expect(prisma.location.create).toHaveBeenCalledTimes(1);
  });

  it("allows an admin to create a permanent location", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true, user: { id: 1, isAdmin: true },
    } as never);
    expect((await POST(requestWithPhotos(0, undefined, true))).status).toBe(201);
    expect(prisma.location.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isPermanent: true }) }),
    );
  });
});
