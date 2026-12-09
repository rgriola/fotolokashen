import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { limitMock } = vi.hoisted(() => ({
  limitMock: vi.fn(),
}));

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow = vi.fn();

    limit(identifier: string) {
      return limitMock(identifier);
    }
  },
}));

vi.mock("@upstash/redis", () => ({
  Redis: class {},
}));

vi.mock("../auth", () => ({ verifyToken: vi.fn() }));
vi.mock("../prisma", () => ({ default: {} }));

const originalEnv = {
  redisUrl: process.env.UPSTASH_REDIS_REST_URL,
  redisToken: process.env.UPSTASH_REDIS_REST_TOKEN,
};

async function loadRateLimitModule(options: {
  production?: boolean;
  redis?: boolean;
}) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", options.production ? "production" : "test");
  if (options.redis) {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  } else {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
  return import("../rate-limit");
}

describe("rate limiting", () => {
  beforeEach(() => {
    limitMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalEnv.redisUrl === undefined) {
      delete process.env.UPSTASH_REDIS_REST_URL;
    } else {
      process.env.UPSTASH_REDIS_REST_URL = originalEnv.redisUrl;
    }
    if (originalEnv.redisToken === undefined) {
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    } else {
      process.env.UPSTASH_REDIS_REST_TOKEN = originalEnv.redisToken;
    }
    vi.restoreAllMocks();
  });

  it.each(["PHOTO_UPLOAD", "PHOTO_ASSOCIATION"] as const)(
    "enforces the approved hourly account and IP budgets for %s",
    async (preset) => {
      const { rateLimit, RateLimitPresets } = await loadRateLimitModule({});
      const config = RateLimitPresets[preset];
      const accountRequest = new Request("https://example.test", { headers: { "x-real-ip": "192.0.2.1" } });
      for (let index = 0; index < 150; index++) {
        expect((await rateLimit(accountRequest, { ...config, identity: "user:1" })).allowed).toBe(true);
      }
      expect((await rateLimit(accountRequest, { ...config, identity: "user:1" })).allowed).toBe(false);
      const sharedIpRequest = new Request("https://example.test", { headers: { "x-real-ip": "192.0.2.2" } });
      for (let index = 0; index < 300; index++) {
        expect((await rateLimit(sharedIpRequest, { ...config, identity: `user:${index + 2}` })).allowed).toBe(true);
      }
      expect((await rateLimit(sharedIpRequest, { ...config, identity: "user:999" })).allowed).toBe(false);
    },
  );

  it("enforces both the IP and normalized identity budgets", async () => {
    const { rateLimit } = await loadRateLimitModule({});
    const request = new Request("https://example.test", {
      headers: { "x-forwarded-for": "192.0.2.1" },
    });

    const result = await rateLimit(request, {
      keyPrefix: "identity-test",
      limit: 1,
      ipLimit: 10,
      identity: "Email:Person@Example.com ",
    });
    const repeatedIdentity = await rateLimit(request, {
      keyPrefix: "identity-test",
      limit: 1,
      ipLimit: 10,
      identity: "email:person@example.com",
    });

    expect(result.allowed).toBe(true);
    expect(repeatedIdentity.allowed).toBe(false);
  });

  it("fails closed when the distributed limiter is unavailable", async () => {
    const { rateLimit } = await loadRateLimitModule({ redis: true });
    const request = new Request("https://example.test");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    limitMock.mockRejectedValue(new Error("Redis unavailable"));

    const result = await rateLimit(request, {
      keyPrefix: "auth-test",
      failClosed: true,
    });

    expect(result.allowed).toBe(false);
    expect(result.unavailable).toBe(true);
    expect(errorLog).toHaveBeenCalled();
  });

  it("returns a 429 with a consistent body and Retry-After header", async () => {
    const { rateLimitResponse } = await loadRateLimitModule({});
    const response = rateLimitResponse({
      allowed: false,
      remaining: 0,
      limit: 5,
      resetAt: Date.now() + 60_000,
      retryAfter: 60_000,
    });

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    await expect(response.json()).resolves.toMatchObject({
      code: "RATE_LIMITED",
    });
  });

  it("adds Retry-After to API errors when a cooldown is provided", async () => {
    const { apiError } = await import("../api-middleware");
    const response = apiError(
      "Try again later",
      429,
      "RATE_LIMITED",
      { retryAfterSeconds: 900 },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("900");
  });

  it("returns a 503 for missing production Redis configuration on fail-closed routes", async () => {
    const { rateLimit } = await loadRateLimitModule({ production: true });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await rateLimit(new Request("https://example.test"), {
      keyPrefix: "auth-test",
      failClosed: true,
    });

    expect(result.allowed).toBe(false);
    expect(result.unavailable).toBe(true);
    expect(errorLog).toHaveBeenCalled();
  });
});
