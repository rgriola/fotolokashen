import { afterEach, describe, it, expect, vi } from "vitest";
import ImageKit from "@imagekit/nodejs";
import {
  getPhotoVariants,
  attachPhotoSizes,
  getSignedPhotoUrl,
  getSignedPhotoVariants,
  getSignedPhotoUrlExpiresAt,
  attachSignedPhotoUrls,
  getSignedOriginalUrl,
  getStorageFileDetails,
  IMAGEKIT_URL_ENDPOINT,
  PHOTO_URL_TTL_SECONDS,
} from "@/lib/storage";

describe("ImageKit SDK dependency compatibility", () => {
  it("generates upload authentication with the maintained SDK", () => {
    const imagekit = new ImageKit({
      privateKey: "private_test_key",
    });

    const auth = imagekit.helper.getAuthenticationParameters();

    expect(auth.token).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(auth.expire).toBeGreaterThan(Date.now() / 1000);
    expect(auth.signature).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("getPhotoVariants", () => {
  const filePath = "/development/users/123/photos/abc.jpg";

  it("returns null for empty/missing filePath", () => {
    expect(getPhotoVariants(null)).toBeNull();
    expect(getPhotoVariants(undefined)).toBeNull();
    expect(getPhotoVariants("")).toBeNull();
  });

  it("returns all five size variants", () => {
    const sizes = getPhotoVariants(filePath);
    expect(sizes).not.toBeNull();
    expect(Object.keys(sizes!).sort()).toEqual(
      ["card", "full", "gallery", "og", "thumbnail"].sort(),
    );
  });

  it("builds URLs against the configured ImageKit endpoint", () => {
    const sizes = getPhotoVariants(filePath)!;
    expect(sizes.thumbnail.startsWith(IMAGEKIT_URL_ENDPOINT)).toBe(true);
    expect(sizes.gallery.startsWith(IMAGEKIT_URL_ENDPOINT)).toBe(true);
  });

  it("encodes the expected ImageKit transforms per variant", () => {
    const sizes = getPhotoVariants(filePath)!;
    // Each variant must include its size + auto format
    expect(sizes.thumbnail).toContain("w-200");
    expect(sizes.thumbnail).toContain("h-200");
    expect(sizes.card).toContain("w-400");
    expect(sizes.gallery).toContain("w-1200");
    expect(sizes.full).toContain("w-1600");
    expect(sizes.og).toContain("w-1200");
    expect(sizes.og).toContain("h-630");

    // All variants should request auto format for WebP/AVIF where supported
    Object.values(sizes).forEach((url) => {
      expect(url).toContain("fo-auto");
    });
  });

  it("handles paths without leading slash", () => {
    const sizes = getPhotoVariants("production/users/1/photos/x.jpg");
    expect(sizes).not.toBeNull();
    expect(sizes!.thumbnail).toContain("/production/users/1/photos/x.jpg");
  });
});

describe("attachPhotoSizes", () => {
  it("preserves existing photo fields and adds sizes", () => {
    const photo = {
      id: 42,
      imagekitFilePath: "/development/users/1/photos/abc.jpg",
      isPrimary: true,
      caption: "A photo",
    };

    const result = attachPhotoSizes(photo);

    expect(result.id).toBe(42);
    expect(result.imagekitFilePath).toBe(photo.imagekitFilePath);
    expect(result.isPrimary).toBe(true);
    expect(result.caption).toBe("A photo");
    expect(result.sizes).not.toBeNull();
    expect(result.sizes!.thumbnail).toContain("w-200");
  });

  it("returns sizes: null when imagekitFilePath is missing", () => {
    const photo = { id: 1, imagekitFilePath: "" };
    const result = attachPhotoSizes(photo);
    expect(result.sizes).toBeNull();
  });

  it("does not mutate the input photo", () => {
    const photo = {
      id: 1,
      imagekitFilePath: "/development/users/1/photos/abc.jpg",
    };
    attachPhotoSizes(photo);
    expect(Object.prototype.hasOwnProperty.call(photo, "sizes")).toBe(false);
  });
});

describe("getSignedOriginalUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("generates an expiring signature for the original file", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    const url = new URL(
      getSignedOriginalUrl("/development/users/4/photos/test.jpg", 60),
    );

    expect(url.pathname).toContain("/development/users/4/photos/test.jpg");
    expect(url.searchParams.get("ik-t")).toBe(
      String(Date.parse("2026-01-01T00:00:00.000Z") / 1000 + 60),
    );
    expect(url.searchParams.get("ik-s")).toMatch(/^[a-f0-9]{40}$/);
    expect(url.searchParams.has("tr")).toBe(false);
  });

  it("uses the one-hour photo lifetime by default", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    const url = new URL(
      getSignedOriginalUrl("/development/users/4/photos/test.jpg"),
    );

    expect(url.searchParams.get("ik-t")).toBe(
      String(Date.parse("2026-01-01T00:00:00.000Z") / 1000 + 60 * 60),
    );
  });

  it.each([0, -1, 0.5])("rejects a non-expiring lifetime (%s)", (lifetime) => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    expect(() =>
      getSignedOriginalUrl("/development/users/4/photos/test.jpg", lifetime),
    ).toThrow("Invalid file path or signed URL lifetime");
  });

  it("fails explicitly when the signing key is missing", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "");
    expect(() =>
      getSignedOriginalUrl("/development/users/4/photos/test.jpg"),
    ).toThrow("ImageKit private key is required");
  });
});

describe("signed photo URLs", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("signs each standard variant for the configured one-hour lifetime", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    const sizes = getSignedPhotoVariants(
      "/development/users/4/photos/test.jpg",
    )!;

    expect(PHOTO_URL_TTL_SECONDS).toBe(60 * 60);
    expect(Object.keys(sizes).sort()).toEqual(
      ["card", "full", "gallery", "og", "thumbnail"].sort(),
    );
    const expectedWidths: Record<keyof typeof sizes, string> = {
      thumbnail: "w-200",
      card: "w-400",
      gallery: "w-1200",
      full: "w-1600",
      og: "w-1200",
    };
    for (const [variant, value] of Object.entries(sizes)) {
      const url = new URL(value);
      expect(url.pathname).toContain("/development/users/4/photos/test.jpg");
      expect(url.searchParams.get("ik-t")).toBe(
        String(Date.parse("2026-01-01T00:00:00.000Z") / 1000 + 60 * 60),
      );
      expect(url.searchParams.get("ik-s")).toMatch(/^[a-f0-9]{40}$/);
      expect(url.pathname).toContain(
        expectedWidths[variant as keyof typeof expectedWidths],
      );
      expect(url.pathname).toContain("fo-auto");
    }

    const galleryUrl = new URL(getSignedPhotoUrl("/test.jpg", 60));
    expect(galleryUrl.searchParams.get("ik-t")).toBe(
      String(Date.parse("2026-01-01T00:00:00.000Z") / 1000 + 60),
    );
    expect(galleryUrl.searchParams.get("ik-s")).toMatch(/^[a-f0-9]{40}$/);
  });

  it("attaches signed URLs without dropping photo fields", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    const photo = {
      id: 42,
      imagekitFilePath: "/development/users/4/photos/test.jpg",
      isPrimary: true,
    };
    const result = attachSignedPhotoUrls(photo);

    expect(result.id).toBe(42);
    expect(result.isPrimary).toBe(true);
    expect(new URL(result.url!).searchParams.has("ik-s")).toBe(true);
    expect(new URL(result.thumbnailUrl!).searchParams.has("ik-s")).toBe(true);
    expect(result.sizes?.gallery).toContain("ik-s=");
    expect(result.signedUrlExpiresAt).toBe("2026-01-01T01:00:00.000Z");
    expect(photo).not.toHaveProperty("url");
  });

  it("returns null URL fields when the photo path is missing", () => {
    const result = attachSignedPhotoUrls({ id: 1, imagekitFilePath: "" });

    expect(result.url).toBeNull();
    expect(result.thumbnailUrl).toBeNull();
    expect(result.sizes).toBeNull();
    expect(result.signedUrlExpiresAt).toBeNull();
  });

  it("fails explicitly when the signing key is missing", () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "");

    expect(() => getSignedPhotoVariants("/test.jpg")).toThrow(
      "ImageKit private key is required",
    );
  });

  it("rejects URLs without a valid signed expiry", () => {
    expect(() =>
      getSignedPhotoUrlExpiresAt("https://example.test/photo.jpg"),
    ).toThrow("Signed photo URL is missing a valid expiry");
  });
});

describe("getStorageFileDetails", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses the storage provider's canonical file details", async () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          fileId: "test-file",
          filePath: "/development/users/4/photos/test.jpg",
          fileType: "image",
          size: 8,
        }),
      ),
    );

    await expect(getStorageFileDetails("test-file")).resolves.toEqual({
      fileId: "test-file",
      filePath: "/development/users/4/photos/test.jpg",
      fileType: "image",
      size: 8,
    });
  });

  it("does not accept metadata for a different file ID", async () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          fileId: "different-file",
          filePath: "/development/users/4/photos/test.jpg",
          fileType: "image",
          size: 8,
        }),
      ),
    );

    await expect(getStorageFileDetails("test-file")).rejects.toThrow(
      "Storage returned invalid file details",
    );
  });

  it("distinguishes a missing file from a storage outage", async () => {
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test_key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "public_test_key");
    const getDetails = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", getDetails);
    getDetails.mockResolvedValueOnce(
      Response.json({ message: "Not found" }, { status: 404 }),
    );
    await expect(getStorageFileDetails("missing-file")).resolves.toBeNull();

    getDetails.mockResolvedValueOnce(
      Response.json({ message: "storage unavailable" }, { status: 503 }),
    );
    await expect(getStorageFileDetails("test-file")).rejects.toThrow(
      "storage unavailable",
    );
  });
});
