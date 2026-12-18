import { describe, expect, it } from "vitest";
import { followingVisibilityCopy, getShareVisibilityWarning } from "../location-visibility";

describe("getShareVisibilityWarning", () => {
  it("does not warn for public locations", () => {
    expect(getShareVisibilityWarning("public", null)).toBeNull();
  });

  it("warns about the limited preview for private locations", () => {
    const warning = getShareVisibilityWarning("private", null);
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
    const warning = getShareVisibilityWarning("following", "people_i_follow");
    expect(warning?.title).toBe("People I Follow");
    expect(warning?.message).toContain("even if your saved copy is limited");
    expect(warning?.message).toContain("without signing in");
    expect(warning?.message).toContain("7 days");
    expect(warning?.message).toContain("accessible indefinitely");
  });

  it("uses the approved-follower audience when the policy is enabled", () => {
    const warning = getShareVisibilityWarning("following", "approved_followers");
    expect(warning?.title).toBe("Approved Followers");
    expect(warning?.message).toContain("your approved followers");
    expect(followingVisibilityCopy("approved_followers").description).toContain(
      "approved to follow you",
    );
    expect(followingVisibilityCopy("people_i_follow").description).toContain(
      "People you follow",
    );
  });

  it("does not claim a follow direction if the policy is unknown", () => {
    const warning = getShareVisibilityWarning("following", null);
    expect(warning?.title).toBe("Visibility Unconfirmed");
    expect(warning?.message).toContain("a restricted audience");
    expect(followingVisibilityCopy(null).label).toBe("Restricted");
  });

  it("does not claim followers were approved when approval is disabled", () => {
    expect(followingVisibilityCopy("followers").description).toContain(
      "Follow requests are not required",
    );
    const warning = getShareVisibilityWarning("following", "followers");
    expect(warning?.title).toBe("Followers");
    expect(warning?.message).toContain("your followers");
    expect(warning?.message).not.toContain("approved");
  });

  it.each([undefined, null, "unlisted", "followers", ""])(
    "warns instead of assuming public for unknown visibility %s",
    (visibility) => {
      expect(getShareVisibilityWarning(visibility, null)?.title).toBe(
        "Visibility Unconfirmed",
      );
      expect(getShareVisibilityWarning(visibility, null)?.message).toContain(
        "Anyone with the link can see",
      );
    },
  );
});
