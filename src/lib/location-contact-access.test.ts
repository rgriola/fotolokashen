import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findFollow: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: { userFollow: { findUnique: mocks.findFollow } },
}));

import { canViewSharedLocationContacts } from "./location-contact-access";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("shared location contact access", () => {
  it("allows the creator and rejects anonymous viewers", async () => {
    expect(await canViewSharedLocationContacts(1, { id: 1, isAdmin: false })).toBe(true);
    expect(await canViewSharedLocationContacts(1, null)).toBe(false);
    expect(mocks.findFollow).not.toHaveBeenCalled();
  });

  it("checks whether the creator follows the viewer, not the reverse", async () => {
    mocks.findFollow.mockResolvedValue({ id: 9 });
    expect(await canViewSharedLocationContacts(1, { id: 2, isAdmin: false })).toBe(true);
    expect(mocks.findFollow).toHaveBeenCalledWith({
      where: { followerId_followingId: { followerId: 1, followingId: 2 } },
      select: { id: true },
    });
    mocks.findFollow.mockResolvedValue(null);
    expect(await canViewSharedLocationContacts(1, { id: 2, isAdmin: false })).toBe(false);
  });

  it("preserves the existing admin exception only when privacy ceilings are off", async () => {
    mocks.findFollow.mockResolvedValue(null);
    expect(await canViewSharedLocationContacts(1, { id: 2, isAdmin: true })).toBe(false);
    vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
    expect(await canViewSharedLocationContacts(1, { id: 2, isAdmin: true })).toBe(true);
  });
});
