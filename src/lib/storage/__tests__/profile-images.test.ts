import { describe, expect, it } from "vitest";
import { relativeProfileImage, resolveProfileImage } from "../profile-images";

const endpoint = "https://ik.imagekit.io/example";

describe("profile image references", () => {
  it("resolves stored paths while retaining legacy and external URLs", () => {
    expect(
      resolveProfileImage("/development/users/1/avatars/a.jpg", endpoint),
    ).toBe(`${endpoint}/development/users/1/avatars/a.jpg`);
    expect(
      resolveProfileImage("https://external.example/a.jpg", endpoint),
    ).toBe("https://external.example/a.jpg");
    expect(resolveProfileImage(`${endpoint}/production/a.jpg`, endpoint)).toBe(
      `${endpoint}/production/a.jpg`,
    );
    expect(resolveProfileImage(null, endpoint)).toBeNull();
  });

  it("converts only URLs beneath the exact configured endpoint", () => {
    expect(
      relativeProfileImage(
        `${endpoint}/development/users/1/avatars/a.jpg?updatedAt=123`,
        endpoint,
      ),
    ).toBe("/development/users/1/avatars/a.jpg?updatedAt=123");
    expect(relativeProfileImage(`${endpoint}-other/file.jpg`, endpoint)).toBe(
      `${endpoint}-other/file.jpg`,
    );
    expect(
      relativeProfileImage("https://external.example/a.jpg", endpoint),
    ).toBe("https://external.example/a.jpg");
    expect(
      relativeProfileImage(`${endpoint}//other.example/a.jpg`, endpoint),
    ).toBe(`${endpoint}//other.example/a.jpg`);
  });
});
