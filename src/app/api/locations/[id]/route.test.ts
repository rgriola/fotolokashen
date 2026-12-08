import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    location: { findUnique: vi.fn(), update: vi.fn() },
    userSave: { findFirst: vi.fn() },
    photo: { findMany: vi.fn(), count: vi.fn(), createMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/photo-upload-ownership", () => ({
  photoUploadsBelongToUser: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/permissions", () => ({
  canEditLocation: vi.fn(),
  canDeleteUserSave: vi.fn(),
}));

vi.mock("@/lib/sanitize", () => ({
  sanitizeUserInput: vi.fn((value: string) => value),
  sanitizeArray: vi.fn((value: unknown[]) => value),
}));

vi.mock("@/lib/storage", () => ({
  attachSignedPhotoUrls: vi.fn(),
  deleteFromImageKit: vi.fn(),
}));

import { requireAuth } from "@/lib/api-middleware";
import { canEditLocation } from "@/lib/permissions";
import prisma from "@/lib/prisma";

function makeRequest(body: object) {
  return new Request("https://example.com/api/locations/1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as import("next/server").NextRequest;
}

describe("PATCH /api/locations/[id] visibility validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    } as never);
  });

  it.each(["unknown", "unlisted", "followers", null, { visibility: "public" }])(
    "rejects invalid visibility values before database access",
    async (visibility) => {
      const response = await PATCH(makeRequest({ visibility }), {
        params: Promise.resolve({ id: "1" }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "INVALID_VISIBILITY",
      });
      expect(prisma.location.findUnique).not.toHaveBeenCalled();
    },
  );

  it("does not report success or change the location when the owner's save is missing", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({ id: 1 } as never);
    vi.mocked(canEditLocation).mockReturnValue(true);
    vi.mocked(prisma.userSave.findFirst).mockResolvedValue(null);

    const response = await PATCH(
      makeRequest({
        visibility: "following",
        expectedVisibilityVersion: 0,
        expectedUserSaveId: 1,
      }),
      {
        params: Promise.resolve({ id: "1" }),
      },
    );

    expect(response.status).toBe(404);
    expect(prisma.location.update).not.toHaveBeenCalled();
  });

  it("allows a 25th photo and rejects a 26th during location edits", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({
      id: 1,
      placeId: "place-1",
    } as never);
    vi.mocked(canEditLocation).mockReturnValue(true);
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.photo.findMany).mockResolvedValue([]);
    vi.mocked(prisma.photo.count).mockResolvedValue(24);

    const body = {
      photos: [{ imagekitFileId: "file-1", imagekitFilePath: "/a.jpg" }],
    };
    const params = { params: Promise.resolve({ id: "1" }) };
    expect((await PATCH(makeRequest(body), params)).status).toBe(200);
    expect(prisma.photo.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.photo.findMany).toHaveBeenLastCalledWith({
      where: { locationId: 1 },
      orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
    });

    vi.mocked(prisma.photo.count).mockResolvedValue(25);
    const response = await PATCH(makeRequest(body), params);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "PHOTO_LIMIT_EXCEEDED",
    });
    expect(prisma.photo.createMany).toHaveBeenCalledTimes(1);
  });
});
