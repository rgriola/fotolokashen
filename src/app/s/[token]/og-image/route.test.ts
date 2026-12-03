import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/share-links", () => ({
  resolveShareOpenGraphImageUrl: vi.fn(),
}));

import { resolveShareOpenGraphImageUrl } from "@/lib/share-links";
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("share link Open Graph image", () => {
  it("checks the share and streams its primary image without exposing the signed URL", async () => {
    vi.mocked(resolveShareOpenGraphImageUrl).mockResolvedValue(
      "https://images.test/signed-og",
    );
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("image-bytes", {
        headers: { "Content-Type": "image/webp" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      new NextRequest("https://fotolokashen.com/s/test-token/og-image"),
      { params: Promise.resolve({ token: "test-token" }) },
    );

    expect(resolveShareOpenGraphImageUrl).toHaveBeenCalledWith("test-token");
    expect(fetchMock).toHaveBeenCalledWith("https://images.test/signed-og", {
      cache: "no-store",
      redirect: "error",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toBe("image-bytes");
  });

  it("uses the generic image when the share is expired or revoked", async () => {
    vi.mocked(resolveShareOpenGraphImageUrl).mockResolvedValue(null);

    const response = await GET(
      new NextRequest("https://fotolokashen.com/s/test-token/og-image"),
      { params: Promise.resolve({ token: "test-token" }) },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://fotolokashen.com/og-image.png",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
