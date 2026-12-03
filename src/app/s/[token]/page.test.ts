import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/share-links", () => ({
  resolveShareLink: vi.fn(),
  resolveShareLinkMetadata: vi.fn(),
}));

import { resolveShareLinkMetadata } from "@/lib/share-links";
import { generateMetadata } from "./page";

afterEach(() => vi.restoreAllMocks());

describe("share page metadata", () => {
  it("uses the location name and authenticated preview image route", async () => {
    vi.mocked(resolveShareLinkMetadata).mockResolvedValue({
      name: "Riverside Stage",
      type: "Outdoor",
      hasPrimaryPhoto: true,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ token: "test-token" }),
    });

    expect(metadata.title).toBe("Riverside Stage (Outdoor) | fotolokashen");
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
