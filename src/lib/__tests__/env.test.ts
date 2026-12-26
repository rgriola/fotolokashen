import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("environment validation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5432/test");
    vi.stubEnv("JWT_SECRET", "x".repeat(32));
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "test-key");
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "test-key");
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "test-key");
    vi.stubEnv("IMAGEKIT_URL_ENDPOINT", "https://example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.com");
    vi.stubEnv("EMAIL_FROM_ADDRESS", "sender@example.com");
    vi.stubEnv("EMAIL_MODE", "development");
    vi.stubEnv("EMAIL_API_KEY", undefined);
    vi.stubEnv("SUPPORT_EMAIL", undefined);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", undefined);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
    vi.stubEnv("EMAIL_REPLY_TO", undefined);
    vi.stubEnv("RESEND_INBOUND_FORWARD_FROM", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("ignores obsolete database and email provider settings", async () => {
    vi.stubEnv("POSTGRES_PRISMA_URL", "not-a-url");
    vi.stubEnv("EMAIL_SERVICE", "obsolete-provider");

    const { env } = await import("../env");

    expect(env.DATABASE_URL).toBe("postgresql://test:test@localhost:5432/test");
    expect(env.EMAIL_MODE).toBe("development");
  });

  it("does not require or validate the former Slack webhook", async () => {
    vi.stubEnv("SLACK_WEBHOOK_URL", "");

    await expect(import("../env")).resolves.toBeDefined();
  });

  it("still requires a Resend API key for production email", async () => {
    vi.stubEnv("EMAIL_MODE", "production");
    vi.stubEnv("SUPPORT_EMAIL", "support@example.com");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(import("../env")).rejects.toThrow(
      "Environment validation failed",
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("EMAIL_API_KEY is required"),
    );
  });
});
