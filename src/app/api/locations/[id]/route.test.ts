import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH } from "./route";

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn(),
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: {
    PUBLIC_READ: {},
    PHOTO_ASSOCIATION: {},
    SOCIAL: {},
  },
}));

vi.mock("@/lib/site-assessment-read", () => ({
  siteAssessmentReadsEnabled: () => false,
  siteAssessmentSelect: {},
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    location: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    userSave: { findFirst: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
    photo: {
      findMany: vi.fn(),
      count: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ mediaDeletionPending: false }]),
    $transaction: vi.fn(),
    stagedPhotoUpload: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

vi.mock("@/lib/photo-upload-ownership", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/photo-upload-ownership")>()),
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
  attachSignedPhotoUrls: vi.fn((photo) => photo),
  deleteFromImageKit: vi.fn(),
}));

import { requireAuth } from "@/lib/api-middleware";
import { canDeleteUserSave, canEditLocation } from "@/lib/permissions";
import { deleteFromImageKit } from "@/lib/storage";
import { photoUploadsBelongToUser } from "@/lib/photo-upload-ownership";
import prisma from "@/lib/prisma";

function makeRequest(body: object) {
  return new Request("https://example.com/api/locations/1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as import("next/server").NextRequest;
}

describe("GET /api/locations/[id] photo order", () => {
  it("returns the primary photo first", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    } as never);
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue(null);

    await GET(new Request("https://example.com/api/locations/1") as never, {
      params: Promise.resolve({ id: "1" }),
    });

    expect(prisma.userSave.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          location: {
            include: expect.objectContaining({
              photos: expect.objectContaining({
                orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
              }),
            }),
          },
        },
      }),
    );
  });
});

describe("PATCH /api/locations/[id] visibility validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(photoUploadsBelongToUser).mockResolvedValue(true);
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    } as never);
  });

  describe("DELETE /api/locations/[id] last-save deletion", () => {
    const saved = { id: 7, userId: 1, locationId: 9 };
    const photo = {
      id: 8,
      userId: 1,
      imagekitFileId: "file-1",
      imagekitFilePath: "/development/users/1/photos/a.jpg",
    };
    const location = {
      id: 9,
      createdBy: 1,
      mediaDeletionPending: true,
      savedBy: [saved],
      photos: [photo],
    };
    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(requireAuth).mockResolvedValue({
        authorized: true,
        user: { id: 1 },
      } as never);
      vi.mocked(prisma.userSave.findUnique).mockResolvedValue(saved as never);
      vi.mocked(canDeleteUserSave).mockReturnValue(true);
      vi.mocked(prisma.location.findUnique).mockResolvedValue(
        location as never,
      );
      vi.mocked(prisma.photo.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.stagedPhotoUpload.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.stagedPhotoUpload.upsert).mockReset();
      vi.mocked(prisma.stagedPhotoUpload.updateMany).mockReset();
      vi.mocked(prisma.$transaction).mockImplementation(((
        fn: (tx: unknown) => unknown,
      ) => fn(prisma)) as never);
      vi.mocked(deleteFromImageKit).mockResolvedValue({ success: true });
    });

    it("deletes the last creator's location and unshared media after committing fences", async () => {
      vi.mocked(deleteFromImageKit).mockImplementationOnce(async () => {
        expect(prisma.location.update).toHaveBeenCalledWith({
          where: { id: 9 },
          data: { mediaDeletionPending: true },
        });
        expect(prisma.stagedPhotoUpload.upsert).toHaveBeenCalled();
        expect(prisma.location.delete).not.toHaveBeenCalled();
        return { success: true };
      });
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        deleted: {
          userSave: true,
          location: true,
          photos: 1,
          imagekitFiles: 1,
        },
      });
      expect(prisma.location.delete).toHaveBeenCalledWith({ where: { id: 9 } });
    });

    it("preserves storage shared with another location while deleting this location", async () => {
      vi.mocked(prisma.photo.findFirst).mockResolvedValue({ id: 123 } as never);
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        deleted: { location: true, photos: 1, imagekitFiles: 0 },
      });
      expect(deleteFromImageKit).not.toHaveBeenCalled();
      expect(prisma.stagedPhotoUpload.upsert).not.toHaveBeenCalled();
    });

    it("deletes a file once when duplicate Photo rows reference it only within this location", async () => {
      vi.mocked(prisma.location.findUnique).mockResolvedValue({
        ...location,
        photos: [photo, { ...photo, id: 11 }],
      } as never);
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        deleted: { photos: 2, imagekitFiles: 1 },
      });
      expect(deleteFromImageKit).toHaveBeenCalledOnce();
    });

    it("returns 503 without deleting the location/save after storage failure", async () => {
      vi.mocked(deleteFromImageKit).mockResolvedValue({ success: false });
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        code: "STORAGE_DELETE_FAILED",
      });
      expect(prisma.location.delete).not.toHaveBeenCalled();
      expect(prisma.userSave.delete).not.toHaveBeenCalled();
      expect(prisma.stagedPhotoUpload.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ lastError: expect.any(String) }),
        }),
      );
    });

    it("refuses unshared blob deletion when uploader ownership is unverifiable", async () => {
      vi.mocked(photoUploadsBelongToUser).mockResolvedValue(false);
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "PHOTO_OWNERSHIP_UNVERIFIED",
      });
      expect(deleteFromImageKit).not.toHaveBeenCalled();
      expect(prisma.location.delete).not.toHaveBeenCalled();
    });

    it("recovers a partial storage deletion using persisted fences on retry", async () => {
      const second = {
        ...photo,
        id: 9,
        imagekitFileId: "file-2",
        imagekitFilePath: "/development/users/1/photos/b.jpg",
      };
      vi.mocked(prisma.location.findUnique).mockResolvedValue({
        ...location,
        photos: [photo, second],
      } as never);
      const stages = new Map<string, Record<string, unknown>>();
      vi.mocked(prisma.stagedPhotoUpload.findUnique).mockImplementation(
        (async ({ where }: { where: { fileId: string } }) =>
          stages.get(where.fileId) ?? null) as never,
      );
      vi.mocked(prisma.stagedPhotoUpload.upsert).mockImplementation((async ({
        where,
        create,
      }: {
        where: { fileId: string };
        create: Record<string, unknown>;
      }) => {
        const row = { ...create, status: "deleting" };
        stages.set(where.fileId, row);
        return row;
      }) as never);
      vi.mocked(prisma.stagedPhotoUpload.updateMany).mockImplementation(
        (async ({
          where,
          data,
        }: {
          where: { fileId: string };
          data: Record<string, unknown>;
        }) => {
          Object.assign(stages.get(where.fileId)!, data);
          return { count: 1 };
        }) as never,
      );
      vi.mocked(deleteFromImageKit)
        .mockResolvedValueOnce({ success: true })
        .mockResolvedValueOnce({ success: false });
      expect(
        (
          await DELETE(makeRequest({}), {
            params: Promise.resolve({ id: "7" }),
          })
        ).status,
      ).toBe(503);
      expect(prisma.location.delete).not.toHaveBeenCalled();
      vi.mocked(photoUploadsBelongToUser).mockResolvedValue(false);
      expect(
        (
          await DELETE(makeRequest({}), {
            params: Promise.resolve({ id: "7" }),
          })
        ).status,
      ).toBe(200);
      expect(photoUploadsBelongToUser).toHaveBeenCalledTimes(2);
      expect(prisma.location.delete).toHaveBeenCalledOnce();
    });

    it("only unsaves when another user still saves the location", async () => {
      vi.mocked(prisma.location.findUnique).mockResolvedValue({
        ...location,
        mediaDeletionPending: false,
        savedBy: [saved, { id: 11, userId: 2 }],
      } as never);
      expect(
        (
          await DELETE(makeRequest({}), {
            params: Promise.resolve({ id: "7" }),
          })
        ).status,
      ).toBe(200);
      expect(prisma.userSave.delete).toHaveBeenCalledWith({
        where: { id: 7, userId: 1 },
      });

      expect(prisma.location.delete).not.toHaveBeenCalled();
      expect(deleteFromImageKit).not.toHaveBeenCalled();
    });

    it("only unsaves a non-creator's final save", async () => {
      vi.mocked(prisma.location.findUnique).mockResolvedValue({
        ...location,
        createdBy: 2,
        mediaDeletionPending: false,
      } as never);
      const response = await DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        deleted: { location: false },
      });
      expect(prisma.location.delete).not.toHaveBeenCalled();
      expect(deleteFromImageKit).not.toHaveBeenCalled();
    });
    it("rejects association into a location already fenced for deletion", async () => {
      vi.mocked(canEditLocation).mockReturnValue(true);
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { mediaDeletionPending: true },
      ]);
      const response = await PATCH(
        makeRequest({
          photos: [{ imagekitFileId: "file-2", imagekitFilePath: "/b.jpg" }],
        }),
        { params: Promise.resolve({ id: "9" }) },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "LOCATION_DELETION_PENDING",
      });
      expect(prisma.photo.createMany).not.toHaveBeenCalled();
    });

    it("blocks a concurrent association while ImageKit deletion is still in flight", async () => {
      let finishStorage!: (result: { success: boolean }) => void;
      let signalStorage!: () => void;
      const storageStarted = new Promise<void>((resolve) => {
        signalStorage = resolve;
      });
      vi.mocked(deleteFromImageKit).mockImplementationOnce(() => {
        signalStorage();
        return new Promise((resolve) => {
          finishStorage = resolve;
        });
      });
      const deletion = DELETE(makeRequest({}), {
        params: Promise.resolve({ id: "7" }),
      });
      await storageStarted;
      vi.mocked(canEditLocation).mockReturnValue(true);
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
        { mediaDeletionPending: true },
      ]);
      const association = await PATCH(
        makeRequest({
          photos: [
            { imagekitFileId: "new-file", imagekitFilePath: "/new.jpg" },
          ],
        }),
        { params: Promise.resolve({ id: "9" }) },
      );
      expect(association.status).toBe(409);
      expect(prisma.photo.createMany).not.toHaveBeenCalled();
      expect(prisma.location.delete).not.toHaveBeenCalled();
      finishStorage({ success: true });
      expect((await deletion).status).toBe(200);
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
        { mediaDeletionPending: false },
      ]);
    });

    it("does not unsave another user's record", async () => {
      vi.mocked(canDeleteUserSave).mockReturnValue(false);
      expect(
        (
          await DELETE(makeRequest({}), {
            params: Promise.resolve({ id: "7" }),
          })
        ).status,
      ).toBe(403);
      expect(prisma.userSave.delete).not.toHaveBeenCalled();
    });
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

  it.each([[false, true], [true, false]])(
    "rejects a non-admin changing permanent status from %s to %s",
    async (original, requested) => {
      vi.mocked(prisma.location.findUnique).mockResolvedValue({ id: 1, isPermanent: original } as never);
      vi.mocked(canEditLocation).mockReturnValue(true);
      const response = await PATCH(makeRequest({ isPermanent: requested }), {
        params: Promise.resolve({ id: "1" }),
      });
      expect(response.status).toBe(403);
      expect(prisma.location.update).not.toHaveBeenCalled();
    },
  );

  it("preserves unchanged permanent status submitted by an owner", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({ id: 1, isPermanent: true } as never);
    vi.mocked(canEditLocation).mockReturnValue(true);
    vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
    vi.mocked(prisma.photo.findMany).mockResolvedValue([]);
    expect((await PATCH(makeRequest({ isPermanent: true, name: "Updated" }), {
      params: Promise.resolve({ id: "1" }),
    })).status).toBe(200);
    expect(prisma.location.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ isPermanent: expect.anything() }),
    }));
  });

  it.each([[false, true], [true, false]])(
    "allows an admin to change permanent status from %s to %s",
    async (original, requested) => {
      vi.mocked(requireAuth).mockResolvedValue({
        authorized: true, user: { id: 1, isAdmin: true },
      } as never);
      vi.mocked(prisma.location.findUnique).mockResolvedValue({ id: 1, isPermanent: original } as never);
      vi.mocked(canEditLocation).mockReturnValue(true);
      vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
      vi.mocked(prisma.photo.findMany).mockResolvedValue([]);
      expect((await PATCH(makeRequest({ isPermanent: requested }), {
        params: Promise.resolve({ id: "1" }),
      })).status).toBe(200);
      expect(prisma.location.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ isPermanent: requested }),
      }));
    },
  );

  it("rejects invalid permanent status", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({ id: 1, isPermanent: false } as never);
    vi.mocked(canEditLocation).mockReturnValue(true);
    expect((await PATCH(makeRequest({ isPermanent: null }), {
      params: Promise.resolve({ id: "1" }),
    })).status).toBe(400);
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

  it("saves captions for existing and newly added photos and honors the selected primary", async () => {
    vi.mocked(prisma.location.findUnique).mockResolvedValue({
      id: 1,
      placeId: "place-1",
    } as never);
    vi.mocked(canEditLocation).mockReturnValue(true);
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.photo.findMany).mockResolvedValue([]);
    vi.mocked(prisma.photo.count).mockResolvedValue(1);

    const response = await PATCH(
      makeRequest({
        photos: [
          { id: 10, caption: "Edited caption", isPrimary: false },
          {
            imagekitFileId: "file-new",
            imagekitFilePath: "/new.jpg",
            caption: "New caption",
            isPrimary: true,
          },
        ],
      }),
      { params: Promise.resolve({ id: "1" }) },
    );

    expect(response.status).toBe(200);
    expect(prisma.photo.update).toHaveBeenCalledWith({
      where: { id: 10, locationId: 1, userId: 1 },
      data: { caption: "Edited caption", isPrimary: false },
    });
    expect(prisma.photo.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ caption: "New caption", isPrimary: true })],
    });

    expect(
      (
        await PATCH(
          makeRequest({ photos: [{ id: 10, caption: "", isPrimary: true }] }),
          { params: Promise.resolve({ id: "1" }) },
        )
      ).status,
    ).toBe(200);
    expect(prisma.photo.update).toHaveBeenLastCalledWith({
      where: { id: 10, locationId: 1, userId: 1 },
      data: { caption: null, isPrimary: true },
    });
  });

  it("returns saved photo captions when retrieving a location", async () => {
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
      id: 7,
      userId: 1,
      location: {
        id: 9,
        createdBy: 1,
        contactPerson: null,
        contactPhone: null,
        creator: { email: "creator@example.test" },
        photos: [{ id: 10, imagekitFilePath: "/photo.jpg", caption: "Saved caption" }],
      },
    } as never);

    const response = await GET(
      new Request("https://example.com/api/locations/7") as import("next/server").NextRequest,
      { params: Promise.resolve({ id: "7" }) },
    );

    expect(response.status).toBe(200);
    expect(prisma.userSave.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          location: expect.objectContaining({
            include: expect.objectContaining({
              photos: expect.objectContaining({
                select: expect.objectContaining({ caption: true }),
              }),
            }),
          }),
        }),
      }),
    );
    expect(await response.json()).toMatchObject({
      userSave: { location: { photos: [{ caption: "Saved caption" }] } },
    });
  });
});
