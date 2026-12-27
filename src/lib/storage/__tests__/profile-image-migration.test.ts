import { describe, expect, it } from "vitest";
import { planProfileImageMigration } from "../../../../scripts/migrate-profile-images.mts";

describe("profile image migration planning", () => {
  it("plans only configured ImageKit URLs and leaves external and relative values untouched", () => {
    const endpoint = "https://ik.imagekit.io/example";
    const original = `${endpoint}/production/users/1/avatars/a.jpg?updatedAt=1`;
    const plan = planProfileImageMigration(
      [
        {
          id: 1,
          avatar: original,
          bannerImage: "https://other.example/banner.jpg",
        },
        {
          id: 2,
          avatar: "/development/users/2/avatars/a.jpg",
          bannerImage: null,
        },
      ],
      endpoint,
    );

    expect(plan.candidates).toEqual([
      {
        userId: 1,
        field: "avatar",
        original,
        relative: "/production/users/1/avatars/a.jpg?updatedAt=1",
      },
    ]);
    expect(plan.counts).toEqual({
      empty: 1,
      alreadyRelative: 1,
      externalOrUnrecognized: 1,
      candidates: 1,
    });

    const repeated = planProfileImageMigration(
      [
        {
          id: 1,
          avatar: plan.candidates[0].relative,
          bannerImage: "https://other.example/banner.jpg",
        },
      ],
      endpoint,
    );
    expect(repeated.candidates).toEqual([]);
  });
});
