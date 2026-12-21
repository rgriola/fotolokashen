import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rate-limit", () => ({
  addRateLimitHeaders: vi.fn(),
  rateLimitResponse: vi.fn(),
  rateLimit: vi.fn(),
  RateLimitPresets: { SHARE_LINK: {} },
}));

import { proxy } from "./proxy";

describe("public map location sign-in", () => {
  it("preserves the full location URL for sign-in", async () => {
    const response = await proxy(new NextRequest(
      "https://example.test/map?lat=40&lng=-74&zoom=17&locationId=42",
    ));
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.pathname).toBe("/login");
    expect(redirect.searchParams.get("returnUrl")).toBe(
      "/map?lat=40&lng=-74&zoom=17&locationId=42",
    );
    expect(redirect.searchParams.get("message")).toBe("location");
  });

  it("preserves existing redirects for ordinary protected pages", async () => {
    const response = await proxy(new NextRequest("https://example.test/map"));
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.searchParams.get("next")).toBe("/map");
    expect(redirect.searchParams.has("returnUrl")).toBe(false);
  });
});
