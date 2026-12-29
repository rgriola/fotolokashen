import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/share-links", () => ({
  resolveShareLink: vi.fn(),
  resolveShareLinkMetadata: vi.fn(),
}));

import { resolveShareLinkMetadata } from "@/lib/share-links";
import { generateMetadata } from "./page";

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://fotolokashen.com"));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("share page metadata", () => {
  it("uses the location name and authenticated preview image route", async () => {
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue({
      name: "Riverside Stage",
      hasPrimaryPhoto: true,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "test-token" }),
    });

    expect(metadata.title).toBe("Riverside Stage | fotolokashen");
    expect(metadata.openGraph?.images).toEqual([
      {
        url: "https://fotolokashen.com/s/test-token/og-image",
        width: 1200,
        height: 630,
      },
    ]);
  });

  it("uses the generic preview for an unavailable share", async () => {
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue(null);

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "expired-token" }),
    });

    expect(metadata.title).toBe("Shared Location | fotolokashen");
    expect(metadata.openGraph?.images).toEqual([
      {
        url: "https://fotolokashen.com/og-image.png",
        width: 1200,
        height: 630,
      },
    ]);
  });

  it("uses the configured local origin for development previews", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_SHARE_PREVIEW_ORIGIN", "http://scouting-mac.local:3000");
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue({
      name: "Riverside Stage",
      hasPrimaryPhoto: true,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "test-token" }),
    });

    expect(metadata.openGraph?.images).toEqual([
      {
        url: "http://scouting-mac.local:3000/s/test-token/og-image",
        width: 1200,
        height: 630,
      },
    ]);
  });

  it("keeps unavailable or restricted previews generic on the local origin", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_SHARE_PREVIEW_ORIGIN", "http://scouting-mac.local:3000");
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue(null);

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "restricted-token" }),
    });

    expect(metadata.title).toBe("Shared Location | fotolokashen");
    expect(metadata.openGraph?.images).toEqual([
      { url: "http://scouting-mac.local:3000/og-image.png", width: 1200, height: 630 },
    ]);
  });

  it("ignores the local override outside development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_SHARE_PREVIEW_ORIGIN", "http://scouting-mac.local:3000");
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue({
      name: "Riverside Stage",
      hasPrimaryPhoto: true,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "test-token" }),
    });

    expect(metadata.openGraph?.images).toEqual([
      { url: "https://fotolokashen.com/s/test-token/og-image", width: 1200, height: 630 },
    ]);
  });

  it.each([
    "https://example.com",
    "http://scouting-mac.local:3000/path",
    "http://user:pass@scouting-mac.local:3000",
  ])("rejects unsafe development preview origin %s", async (origin) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_SHARE_PREVIEW_ORIGIN", origin);
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue(null);

    await expect(generateMetadata({
      params: Promise.resolve({ token: "test-token" }),
    })).rejects.toThrow("LOCAL_SHARE_PREVIEW_ORIGIN");
  });
});
