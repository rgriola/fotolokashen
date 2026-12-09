/**
 * Rate Limiting Utility
 *
 * Uses Upstash Redis (@upstash/ratelimit) for production — survives serverless
 * cold starts and works across multiple instances.
 *
 * Falls back to in-memory Map for local development (no Redis required).
 */

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { NextResponse } from "next/server";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface RateLimitConfig {
  /**
   * Maximum number of requests allowed within the window
   * @default 5
   */
  limit?: number;

  /**
   * Time window in milliseconds
   * @default 900000 (15 minutes)
   */
  windowMs?: number;

  /**
   * Unique identifier for this rate limiter
   * Use different keys for different endpoints
   * @example 'login', 'register', 'api'
   */
  keyPrefix?: string;

  /** Optional account or normalized email identity, enforced in addition to IP. */
  identity?: string;

  /** Optional separate IP budget when an identity budget is also configured. */
  ipLimit?: number;

  /** Return 503 rather than allowing requests when distributed limiting is unavailable. */
  failClosed?: boolean;
}

export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Number of requests remaining in current window */
  remaining: number;
  /** Total limit for this endpoint */
  limit: number;
  /** Timestamp when the rate limit resets (Unix timestamp) */
  resetAt: number;
  /** Time until reset in milliseconds */
  retryAfter: number;
  /** The limiter backend is unavailable and this request was blocked. */
  unavailable?: boolean;
}

// ─── Redis setup ────────────────────────────────────────────────────────────

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const useRedis = !!(UPSTASH_URL && UPSTASH_TOKEN);

// Lazy-init Redis client (only when env vars are present)
let redis: Redis | null = null;
function getRedis(): Redis {
  if (!redis) {
    redis = new Redis({
      url: UPSTASH_URL!,
      token: UPSTASH_TOKEN!,
    });
  }
  return redis;
}

// Cache of Ratelimit instances keyed by "prefix:limit:windowMs"
const ratelimiters = new Map<string, Ratelimit>();

function getUpstashLimiter(
  prefix: string,
  limit: number,
  windowMs: number,
): Ratelimit {
  const key = `${prefix}:${limit}:${windowMs}`;
  let rl = ratelimiters.get(key);
  if (!rl) {
    // Convert ms window to the closest Upstash duration string
    const windowSec = Math.max(1, Math.round(windowMs / 1000));
    rl = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.slidingWindow(limit, `${windowSec} s`),
      prefix: `ratelimit:${prefix}`,
      analytics: false,
    });
    ratelimiters.set(key, rl);
  }
  return rl;
}

// ─── In-memory fallback (local dev) ─────────────────────────────────────────

interface InMemoryRecord {
  count: number;
  resetAt: number;
}

const memoryStore = new Map<string, InMemoryRecord>();

// Cleanup stale records every 5 minutes (dev only)
if (!useRedis) {
  setInterval(
    () => {
      const now = Date.now();
      for (const [key, record] of memoryStore.entries()) {
        if (record.resetAt < now) {
          memoryStore.delete(key);
        }
      }
    },
    5 * 60 * 1000,
  );
}

function rateLimitInMemory(
  identifier: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const record = memoryStore.get(identifier);

  if (!record || record.resetAt < now) {
    memoryStore.set(identifier, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: limit - 1,
      limit,
      resetAt: now + windowMs,
      retryAfter: 0,
    };
  }

  record.count++;

  if (record.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      limit,
      resetAt: record.resetAt,
      retryAfter: record.resetAt - now,
    };
  }

  return {
    allowed: true,
    remaining: limit - record.count,
    limit,
    resetAt: record.resetAt,
    retryAfter: 0,
  };
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Rate limit a request based on IP address.
 *
 * - **Production (Upstash):** Distributed, survives cold starts, sliding window.
 * - **Development (in-memory):** Fixed window, per-process. No setup required.
 *
 * @example
 * ```typescript
 * const result = await rateLimit(request, {
 *   limit: 5,
 *   windowMs: 15 * 60 * 1000,
 *   keyPrefix: 'login'
 * });
 * if (!result.allowed) {
 *   return apiError(`Too many attempts. Try again in ${Math.ceil(result.retryAfter / 1000)} seconds`, 429);
 * }
 * ```
 */
export async function rateLimit(
  request: Request,
  config: RateLimitConfig = {},
): Promise<RateLimitResult> {
  const {
    limit = 5,
    windowMs = 15 * 60 * 1000,
    keyPrefix = "default",
    identity,
    ipLimit,
    failClosed = false,
  } = config;

  const ip = getIpAddress(request);
  const identifiers = [`${keyPrefix}:ip:${ip}`];
  if (identity) {
    identifiers.push(`${keyPrefix}:identity:${await hashIdentifier(identity)}`);
  }
  const budgets = identifiers.map((identifier, index) => ({
    identifier,
    limit: index === 0 && identity && ipLimit ? ipLimit : limit,
  }));

  // ── Upstash path (production) ──
  if (useRedis) {
    try {
      const results = await Promise.all(
        budgets.map(({ identifier, limit: budgetLimit }) =>
          getUpstashLimiter(keyPrefix, budgetLimit, windowMs).limit(identifier),
        ),
      );
      return combineResults(
        results.map((result, index) => ({
          allowed: result.success,
          remaining: result.remaining,
          limit: budgets[index].limit,
          resetAt: result.reset,
          retryAfter: result.success
            ? 0
            : Math.max(0, result.reset - Date.now()),
        })),
      );
    } catch (error) {
      if (failClosed) {
        console.error("[rate-limit] Upstash unavailable — failing closed:", error);
        return unavailableResult(limit, windowMs);
      }

      console.error("[rate-limit] Upstash error — failing open:", error);
      return {
        allowed: true,
        remaining: limit,
        limit,
        resetAt: Date.now() + windowMs,
        retryAfter: 0,
      };
    }
  }

  if (failClosed && process.env.NODE_ENV === "production") {
    console.error("[rate-limit] Upstash credentials are missing — failing closed");
    return unavailableResult(limit, windowMs);
  }

  // ── In-memory path (local dev) ──
  return combineResults(
    budgets.map(({ identifier, limit: budgetLimit }) =>
      rateLimitInMemory(identifier, budgetLimit, windowMs),
    ),
  );
}

function combineResults(results: RateLimitResult[]): RateLimitResult {
  const blockedResults = results.filter((result) => !result.allowed);
  if (blockedResults.length === 0) {
    return {
      allowed: true,
      remaining: Math.min(...results.map((result) => result.remaining)),
      limit: Math.min(...results.map((result) => result.limit)),
      resetAt: Math.max(...results.map((result) => result.resetAt)),
      retryAfter: 0,
    };
  }

  return {
    allowed: false,
    remaining: 0,
    limit: Math.min(...blockedResults.map((result) => result.limit)),
    resetAt: Math.max(...blockedResults.map((result) => result.resetAt)),
    retryAfter: Math.max(...blockedResults.map((result) => result.retryAfter)),
  };
}

function unavailableResult(limit: number, windowMs: number): RateLimitResult {
  return {
    allowed: false,
    remaining: 0,
    limit,
    resetAt: Date.now() + windowMs,
    retryAfter: 30_000,
    unavailable: true,
  };
}

async function hashIdentifier(identity: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(identity.trim().toLowerCase()),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Extract IP address from request.
 * Trusts the LAST entry in x-forwarded-for (Vercel appends the real IP there).
 */
function getIpAddress(request: Request): string {
  const headers = request.headers;

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const ips = forwardedFor.split(",").map((ip) => ip.trim());
    return ips[ips.length - 1];
  }

  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp;

  const cloudflareIp = headers.get("cf-connecting-ip");
  if (cloudflareIp) return cloudflareIp;

  return "unknown";
}

// ─── Presets ────────────────────────────────────────────────────────────────

export const RateLimitPresets = {
  /** Strict: 5 requests per 15 minutes (login, password reset) */
  STRICT: {
    limit: 5,
    windowMs: 15 * 60 * 1000,
  } as RateLimitConfig,

  /** Moderate: 10 requests per 15 minutes (registration) */
  MODERATE: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
  } as RateLimitConfig,

  /** Lenient: 100 requests per 15 minutes (general API) */
  LENIENT: {
    limit: 100,
    windowMs: 15 * 60 * 1000,
  } as RateLimitConfig,

  SHARE_LINK: {
    limit: 60,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "share-link-resolve",
  } as RateLimitConfig,

  SIGNUP: {
    limit: 5,
    ipLimit: 30,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "signup",
    failClosed: true,
  } as RateLimitConfig,

  LOGIN: {
    limit: 20,
    ipLimit: 30,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "login",
    failClosed: true,
  } as RateLimitConfig,

  TOKEN: {
    limit: 20,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "oauth-token",
    failClosed: true,
  } as RateLimitConfig,

  PASSWORD_RESET: {
    limit: 5,
    ipLimit: 30,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "password-reset",
    failClosed: true,
  } as RateLimitConfig,

  VERIFY_EMAIL: {
    limit: 30,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "verify-email",
    failClosed: true,
  } as RateLimitConfig,

  AUTO_LOGIN: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "auto-login",
    failClosed: true,
  } as RateLimitConfig,

  ACCOUNT_ACTION: {
    limit: 5,
    ipLimit: 30,
    windowMs: 60 * 60 * 1000,
    keyPrefix: "account-action",
    failClosed: true,
  } as RateLimitConfig,

  SHARE_MANAGEMENT: {
    limit: 20,
    ipLimit: 60,
    windowMs: 60 * 60 * 1000,
    keyPrefix: "share-link-management",
  } as RateLimitConfig,

  PHOTO_UPLOAD: {
    limit: 150,
    ipLimit: 300,
    windowMs: 60 * 60 * 1000,
    keyPrefix: "photos-upload",
    failClosed: true,
  } as RateLimitConfig,

  PHOTO_ASSOCIATION: {
    limit: 150,
    ipLimit: 300,
    windowMs: 60 * 60 * 1000,
    keyPrefix: "photo-record-create",
    failClosed: true,
  } as RateLimitConfig,

  UPLOAD: {
    limit: 20,
    windowMs: 60 * 60 * 1000,
    ipLimit: 60,
    keyPrefix: "upload",
  } as RateLimitConfig,

  SEARCH: {
    limit: 60,
    ipLimit: 300,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "search",
  } as RateLimitConfig,

  SOCIAL: {
    limit: 30,
    ipLimit: 100,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "social",
  } as RateLimitConfig,

  PUBLIC_READ: {
    limit: 120,
    windowMs: 15 * 60 * 1000,
    keyPrefix: "public-read",
  } as RateLimitConfig,
} as const;

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Helper to add rate limit headers to response
 */
export function addRateLimitHeaders(
  headers: Headers,
  result: RateLimitResult,
): Headers {
  headers.set("X-RateLimit-Limit", result.limit.toString());
  headers.set("X-RateLimit-Remaining", result.remaining.toString());
  headers.set("X-RateLimit-Reset", Math.ceil(result.resetAt / 1000).toString());

  if (!result.allowed) {
    headers.set("Retry-After", Math.ceil(result.retryAfter / 1000).toString());
  }

  return headers;
}

export function rateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests. Please try again later.",
): NextResponse {
  const unavailable = result.unavailable === true;
  const headers = new Headers();
  addRateLimitHeaders(headers, result);
  if (unavailable) {
    headers.set("Retry-After", "30");
  }

  return NextResponse.json(
    {
      error: unavailable
        ? "Request protection is temporarily unavailable. Please try again."
        : message,
      code: unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
    },
    {
      status: unavailable ? 503 : 429,
      headers,
    },
  );
}

export async function enforceRateLimit(
  request: Request,
  config: RateLimitConfig,
  message?: string,
): Promise<NextResponse | null> {
  const result = await rateLimit(request, config);
  return result.allowed ? null : rateLimitResponse(result, message);
}
