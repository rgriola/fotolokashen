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
});
