import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  pending: vi.fn(),
  send: vi.fn(),
  metric: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    user: { findUnique: mocks.user },
    followRequest: { findUnique: mocks.pending },
  },
}));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.send }));
vi.mock("@vercel/functions", () => ({ metric: mocks.metric }));
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://fotolokashen.com",
    EMAIL_MODE: "production",
  },
}));

import { notifyFollowEvent } from "@/lib/follow-request-email";
import { followNotificationTemplate } from "@/lib/email-content";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockImplementation(async ({ where }: { where: { id: number } }) =>
    where.id === 2
      ? {
          email: "recipient@example.test",
          emailVerified: true,
          emailNotifications: true,
          username: "recipient",
        }
      : {
          email: "requester@example.test",
          emailVerified: true,
          emailNotifications: true,
          username: "requester",
        },
  );
  mocks.pending.mockResolvedValue({ id: 10 });
  mocks.send.mockResolvedValue(true);
});

describe("follow notification email", () => {
  it("notifies the recipient with a stable event key and notification preferences", async () => {
    await notifyFollowEvent("request", 10, 1, 2);
    expect(mocks.send).toHaveBeenCalledWith(
      "recipient@example.test",
      expect.any(String),
      expect.stringContaining("@requester"),
      { category: "notification", idempotencyKey: "follow-request/10" },
    );
  });

  it("notifies the requester on approval with an actor profile link", async () => {
    await notifyFollowEvent("approved", 10, 1, 2);
    expect(mocks.send).toHaveBeenCalledWith(
      "requester@example.test",
      expect.any(String),
      expect.stringContaining("https://fotolokashen.com/recipient"),
      { category: "notification", idempotencyKey: "follow-approved/10" },
    );
  });

  it.each([
    { emailVerified: false, emailNotifications: true },
    { emailVerified: true, emailNotifications: false },
  ])("does not email an ineligible recipient: %o", async (preferences) => {
    mocks.user.mockResolvedValue({
      email: "recipient@example.test",
      username: "name",
      ...preferences,
    });
    await notifyFollowEvent("request", 10, 1, 2);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not email a request that has already been removed", async () => {
    mocks.pending.mockResolvedValue(null);
    await notifyFollowEvent("request", 10, 1, 2);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("records an unsuccessful send without reporting success", async () => {
    mocks.send.mockResolvedValue(false);
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await notifyFollowEvent("request", 10, 1, 2);
    expect(mocks.metric).toHaveBeenCalledWith("follow_requests.email", 1, {
      event: "request",
      outcome: "not_sent",
    });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("logs delivery errors without turning committed actions into failures", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.send.mockRejectedValue(new Error("provider unavailable"));
    await expect(
      notifyFollowEvent("request", 10, 1, 2),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    expect(mocks.metric).toHaveBeenCalledWith("follow_requests.email", 1, {
      event: "request",
      outcome: "error",
    });
    log.mockRestore();
  });

  it("escapes user-controlled values and never exposes approval actions in email", () => {
    const html = followNotificationTemplate(
      "request",
      '<img src=x onerror="bad">',
      'https://example.test/?x="bad"',
    );
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&quot;bad&quot;");
    expect(html).not.toContain("/approve");
  });
});
