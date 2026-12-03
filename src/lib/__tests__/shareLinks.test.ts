import { describe, expect, it } from "vitest";
import {
  createShareToken,
  hashShareToken,
  isShareTokenFormat,
  SHARE_LINK_TTL_MS,
  SHARE_PHOTO_TTL_SECONDS,
} from "../share-links";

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
});
