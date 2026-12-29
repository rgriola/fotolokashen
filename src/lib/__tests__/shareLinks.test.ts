import prisma from "@/lib/prisma";
import {
  getSignedPhotoUrl,
  getSignedPhotoVariantUrl,
} from "@/lib/storage/imagekit-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { locationReadAccess } from "@/lib/location-read-access";

vi.mock("@/lib/prisma", () => ({
  default: {
    shareLink: { findFirst: vi.fn() },
    userSave: { findUnique: vi.fn() },
    userFollow: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/location-read-access", () => ({
  locationReadAccess: vi.fn(async () => ({
    assessmentIds: new Set<number>(),
    contactIds: new Set<number>(),
  })),
}));
vi.mock("@/lib/storage/imagekit-adapter", () => ({
  getSignedPhotoUrl: vi.fn(() => "https://images.test/signed-photo"),
  getSignedPhotoVariantUrl: vi.fn(() => "https://images.test/signed-og-photo"),
  PHOTO_URL_TTL_SECONDS: 60 * 60,
}));

import {
  createShareToken,
  hashShareToken,
  isShareTokenFormat,
  resolveShareLink,
  SHARE_LINK_TTL_MS,
  SHARE_PHOTO_TTL_SECONDS,
} from "../share-links";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
  vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
  vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
  vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
  vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
    id: 1,
    visibility: "public",
  } as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("share link tokens", () => {
  it("creates distinct 128-bit URL-safe bearer tokens", () => {
    const first = createShareToken();
    const second = createShareToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(first, "base64url")).toHaveLength(16);
    expect(second).not.toBe(first);
    expect(isShareTokenFormat(first)).toBe(true);
    expect(isShareTokenFormat("not-a-token")).toBe(false);
  });

  it("stores only a deterministic SHA-256 digest and uses planned expiries", () => {
    const token = createShareToken();
    const digest = hashShareToken(token);

    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(token);
    expect(hashShareToken(token)).toBe(digest);
    expect(SHARE_LINK_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(SHARE_PHOTO_TTL_SECONDS).toBe(60 * 60);
  });

  it("resolves only the approved anonymous preview", async () => {
    const token = createShareToken();
    const expiresAt = new Date("2026-12-10T12:00:00.000Z");
    const productionDate = new Date("2026-12-01T00:00:00.000Z");
    vi.mocked(prisma.shareLink.findFirst).mockImplementation(
      () =>
        Promise.resolve({
          expiresAt,
          userSave: {
            caption: "Shared note",
            visibility: "public",
            userId: 1,
            location: {
              id: 1,
              createdBy: 1,
              name: "Riverside Stage",
              details: "Open field beside the river.",
              productionNotes: "Use the south entrance.",
              productionDate,
              address: "100 River Road",
              lat: 41.5,
              lng: -72.4,
              type: "Outdoor",
              access: "Call on arrival",
              entryPoint: "South gate",
              parking: "Lot B",
              bestTimeOfDay: "Golden hour",
              indoorOutdoor: "Outdoor",
              operatingHours: "6am to 10pm",
              permitRequired: true,
              permitCost: 125,
              restrictions: "No amplified sound",
              photos: [
                {
                  id: 8,
                  imagekitFilePath: "/locations/stage.jpg",
                  isPrimary: true,
                },
              ],
            },
          },
        } as never) as never,
    );

    const result = await resolveShareLink(token);

    expect(result).toMatchObject({
      name: "Riverside Stage",
      view: "preview",
      productionNotes: "Use the south entrance.",
      photos: [
        {
          id: 8,
          url: "https://images.test/signed-photo",
          isPrimary: true,
        },
      ],
    });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("contactPerson");
    expect(result).not.toHaveProperty("contactPhone");
    expect(result).not.toHaveProperty("contacts");
    expect(result).not.toHaveProperty("lat");
    expect(result).not.toHaveProperty("details");
    expect(result).not.toHaveProperty("parking");
    expect(result?.photos[0]).not.toHaveProperty("ogUrl");
    expect(getSignedPhotoUrl).toHaveBeenCalledWith(
      "/locations/stage.jpg",
      SHARE_PHOTO_TTL_SECONDS,
    );
    expect(getSignedPhotoVariantUrl).not.toHaveBeenCalled();
  });

  it.each(["true", "false"])(
    "opens full public shares in the panel with contact access preserved when ceilings are %s",
    async (flag) => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", flag);
      const token = createShareToken();
      const date = new Date("2026-12-01T00:00:00.000Z");
      vi.mocked(prisma.shareLink.findFirst).mockResolvedValue({
        expiresAt: date,
        userSaveId: 1,
        createdById: 1,
        userSave: {
          visibility: "public",
          userId: 1,
          caption: null,
          location: {
            id: 1,
            createdBy: 1,
            creator: { profileVisibility: "public" },
            createdAt: date,
            updatedAt: date,
            photos: [],
            contactPerson: "Manager",
            contactPhone: "555-0100",
            contacts: [{ name: "Manager" }],
          },
        },
      } as never);

      vi.mocked(locationReadAccess).mockResolvedValueOnce({
        assessmentIds: new Set([1]),
        contactIds: new Set(),
      });
      vi.mocked(prisma.userFollow.findUnique).mockResolvedValueOnce(null);
      const stranger = await resolveShareLink(token, date, { id: 2, isAdmin: false });
      expect(stranger).toMatchObject({
        view: "full",
        contactPerson: null,
        contactPhone: null,
        contacts: [],
        panel: { id: 1, contactPerson: null, contactPhone: null },
      });
      expect(stranger).not.toHaveProperty("ownerSaveId");

      vi.mocked(locationReadAccess).mockResolvedValueOnce({
        assessmentIds: new Set([1]),
        contactIds: new Set(),
      });
      vi.mocked(prisma.userFollow.findUnique).mockResolvedValueOnce({ id: 1 } as never);
      const trusted = await resolveShareLink(token, date, { id: 3, isAdmin: false });
      expect(trusted).toMatchObject({
        view: "full",
        contacts: [{ name: "Manager" }],
        panel: { id: 1, contactPerson: "Manager", contactPhone: "555-0100" },
      });
      expect(trusted).not.toHaveProperty("ownerSaveId");

      const preview = await resolveShareLink(token, date);
      expect(preview?.view).toBe("preview");
      expect(preview).not.toHaveProperty("panel");
    },
  );

  it.each(["true", "false"])("enforces account privacy on all link reads when ceilings are %s", async (flag) => {
    vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", flag);
    const token = createShareToken();
    vi.mocked(prisma.shareLink.findFirst).mockResolvedValue(null);
    const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } = await import("../share-links");
    await resolveShareLink(token);
    await resolveShareLinkMetadata(token);
    await resolveShareOpenGraphImageUrl(token);
    expect(prisma.shareLink.findFirst).toHaveBeenCalledTimes(3);
    for (const [query] of vi.mocked(prisma.shareLink.findFirst).mock.calls) {
      expect(query?.where).toMatchObject({
        userSave: {
          user: { profileVisibility: { in: ["public", "followers"] } },
          location: { creator: { profileVisibility: { in: ["public", "followers"] } } },
        },
      });
    }
  });

  it("resolves the signed Open Graph photo only on the server", async () => {
    const token = createShareToken();
    vi.mocked(prisma.shareLink.findFirst).mockImplementation(
      () =>
        Promise.resolve({
          userSave: {
            visibility: "public",
            location: {
              id: 1,
              createdBy: 1,
              photos: [{ imagekitFilePath: "/locations/stage.jpg" }],
            },
          },
        } as never) as never,
    );

    const { resolveShareOpenGraphImageUrl } = await import("../share-links");
    const result = await resolveShareOpenGraphImageUrl(token);

    expect(result).toBe("https://images.test/signed-og-photo");
    expect(getSignedPhotoVariantUrl).toHaveBeenCalledWith(
      "/locations/stage.jpg",
      "og",
      SHARE_PHOTO_TTL_SECONDS,
    );
  });

  it("denies anonymous and non-mutual viewers for People I Follow links", async () => {
    const token = createShareToken();
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
      id: 1,
      visibility: "following",
    } as never);
    vi.mocked(prisma.shareLink.findFirst).mockResolvedValue({
      userSave: {
        visibility: "following",
        userId: 1,
        location: { id: 1, createdBy: 1 },
      },
    } as never);
    expect(await resolveShareLink(token)).toBeNull();
    vi.mocked(prisma.userFollow.findUnique)
      .mockResolvedValueOnce({ id: 1 } as never)
      .mockResolvedValueOnce(null);
    expect(await resolveShareLink(token, new Date(), { id: 2, isAdmin: false })).toBeNull();
  });

  it("previews the name and photo for following-restricted links", async () => {
    const token = createShareToken();
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
      id: 1,
      visibility: "following",
    } as never);
    vi.mocked(prisma.shareLink.findFirst).mockResolvedValue({
      userSave: {
        visibility: "following",
        location: {
          id: 1,
          createdBy: 1,
          name: "Restricted",
          photos: [{ imagekitFilePath: "/locations/stage.jpg" }],
        },
      },
    } as never);
    const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } = await import("../share-links");
    expect(await resolveShareLinkMetadata(token)).toEqual({ name: "Restricted", hasPrimaryPhoto: true });
    expect(await resolveShareOpenGraphImageUrl(token)).toBe("https://images.test/signed-og-photo");
  });

  it.each([
    ["a private creator save", "private", "false"],
    ["account ceilings", "following", "true"],
  ])("exposes no preview with %s", async (_case, visibility, ceilings) => {
    vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", ceilings);
    const token = createShareToken();
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({ id: 1, visibility } as never);
    vi.mocked(prisma.shareLink.findFirst).mockResolvedValue({
      userSaveId: 1,
      createdById: 1,
      userSave: {
        visibility: "following",
        user: { profileVisibility: "followers" },
        location: {
          id: 1,
          createdBy: 1,
          creator: { profileVisibility: "followers" },
          photos: [{ imagekitFilePath: "/locations/stage.jpg" }],
        },
      },
    } as never);
    const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } = await import("../share-links");
    expect(await resolveShareLinkMetadata(token)).toBeNull();
    expect(await resolveShareOpenGraphImageUrl(token)).toBeNull();
  });

  it("allows an approved follower and denies a stranger", async () => {
    vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
    vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
    const token = createShareToken();
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
      id: 1,
      visibility: "following",
    } as never);
    vi.mocked(prisma.shareLink.findFirst).mockResolvedValue({
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      userSave: {
        visibility: "following",
        userId: 1,
        location: {
          id: 1, createdBy: 1, photos: [], creator: {},
          createdAt: new Date(), updatedAt: new Date(),
        },
      },
    } as never);
    vi.mocked(prisma.userFollow.findUnique).mockResolvedValueOnce(null);
    expect(await resolveShareLink(token, new Date(), { id: 3, isAdmin: false })).toBeNull();
    vi.mocked(prisma.userFollow.findUnique).mockResolvedValueOnce({ id: 1 } as never);
    vi.mocked(locationReadAccess).mockResolvedValueOnce({
      assessmentIds: new Set([1]),
      contactIds: new Set(),
    });
    expect(await resolveShareLink(token, new Date(), { id: 2, isAdmin: false })).toMatchObject({ view: "full" });
  });
});
