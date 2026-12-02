import { describe, expect, it } from "vitest";
import { getShareVisibilityWarning } from "../location-visibility";

describe("getShareVisibilityWarning", () => {
  it("does not warn for public locations", () => {
    expect(getShareVisibilityWarning("public")).toBeNull();
  });

  it("warns that only the owner can view private locations", () => {
    const warning = getShareVisibilityWarning("private");
    expect(warning?.title).toBe("Private Location");
    expect(warning?.message).toMatch(/^Only you can view/);
  });

  it("warns that People I Follow requires a followed, signed-in viewer", () => {
    const warning = getShareVisibilityWarning("following");
    expect(warning?.title).toBe("People I Follow");
    expect(warning?.message).toContain("people you follow");
    expect(warning?.message).toContain("signed in");
  });

  it.each([undefined, null, "unlisted", "followers", ""])(
    "warns instead of assuming public for unknown visibility %s",
    (visibility) => {
      expect(getShareVisibilityWarning(visibility)?.title).toBe(
        "Visibility Unconfirmed",
      );
    },
  );
});
