import { describe, expect, it } from "vitest";
import { getShareVisibilityWarning } from "../location-visibility";

describe("getShareVisibilityWarning", () => {
  it("does not warn for public locations", () => {
    expect(getShareVisibilityWarning("public")).toBeNull();
  });

  it("warns about the limited preview for private locations", () => {
    const warning = getShareVisibilityWarning("private");
    expect(warning?.title).toBe("Private Location");
    expect(warning?.message).toContain(
      "title, address, production notes and main photo",
    );
    expect(warning?.message).toContain("creator controls access");
    expect(warning?.message).toContain("7 days");
    expect(warning?.message).toContain(
      "unsigned image access is still enabled",
    );
    expect(warning?.message).toContain("accessible indefinitely");
  });

  it("warns that the preview is visible beyond People I Follow", () => {
    const warning = getShareVisibilityWarning("following");
    expect(warning?.title).toBe("People I Follow");
    expect(warning?.message).toContain("even if your saved copy is limited");
    expect(warning?.message).toContain("without signing in");
    expect(warning?.message).toContain("7 days");
    expect(warning?.message).toContain("accessible indefinitely");
  });

  it.each([undefined, null, "unlisted", "followers", ""])(
    "warns instead of assuming public for unknown visibility %s",
    (visibility) => {
      expect(getShareVisibilityWarning(visibility)?.title).toBe(
        "Visibility Unconfirmed",
      );
      expect(getShareVisibilityWarning(visibility)?.message).toContain(
        "Anyone with the link can see",
      );
    },
  );
});
