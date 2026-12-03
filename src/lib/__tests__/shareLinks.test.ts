import prisma from "@/lib/prisma";
import {
  getSignedPhotoUrl,
  getSignedPhotoVariantUrl,
} from "@/lib/storage/imagekit-adapter";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: { shareLink: { findFirst: vi.fn() } },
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

beforeEach(() => vi.clearAllMocks());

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

  it("resolves only the selected share details and keeps contact data private", async () => {
    const token = createShareToken();
    const expiresAt = new Date("2026-12-10T12:00:00.000Z");
    const productionDate = new Date("2026-12-01T00:00:00.000Z");
    vi.mocked(prisma.shareLink.findFirst).mockImplementation(
      () =>
        Promise.resolve({
          expiresAt,
          userSave: {
            caption: "Shared note",
            location: {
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
      details: "Open field beside the river.",
      caption: "Shared note",
      productionNotes: "Use the south entrance.",
      productionDate: productionDate.toISOString(),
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
          url: "https://images.test/signed-photo",
          isPrimary: true,
        },
      ],
    });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("contactPerson");
    expect(result).not.toHaveProperty("contactPhone");
    expect(result).not.toHaveProperty("contacts");
    expect(result?.photos[0]).not.toHaveProperty("ogUrl");
    expect(getSignedPhotoUrl).toHaveBeenCalledWith(
      "/locations/stage.jpg",
      SHARE_PHOTO_TTL_SECONDS,
    );
    expect(getSignedPhotoVariantUrl).not.toHaveBeenCalled();
  });

  it("resolves the signed Open Graph photo only on the server", async () => {
    const token = createShareToken();
    vi.mocked(prisma.shareLink.findFirst).mockImplementation(
      () =>
        Promise.resolve({
          userSave: {
            location: {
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
});
