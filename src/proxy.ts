/**
 * Next.js Edge Proxy (middleware)
 * triggering deployment
 * Handles three concerns before any page renders:
 *
 * 1. @username redirect — /@johndoe → /johndoe (301, permanent, for SEO)
 * 2. Auth redirects — protects pages server-side to eliminate the
 *    client-side auth flash that occurred before React hydration.
 * 3. Capability-link rate limits — one quota for web pages and the resolver API.
 *
 * EDGE CONSTRAINT:
 *   Runs on Vercel's Edge Runtime — no Node.js APIs, no Prisma, no full
 *   crypto JWT verify. We do a lightweight decode of the JWT payload to
 *   check the `exp` field and presence of `userId`. Full cryptographic
 *   verification still happens inside every API route via requireAuth().
 *
 * COOKIE: auth_token (httpOnly, set by /api/auth/login)
 */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isProtectedPage } from "@/lib/legal";
import {
  addRateLimitHeaders,
  rateLimitResponse,
  rateLimit,
  RateLimitPresets,
} from "@/lib/rate-limit";

// ─── Route categories ────────────────────────────────────────────────────────

/**
 * Path prefixes that require authentication.
 * Unauthenticated users are redirected to /login?next=<pathname>.
 */
/**
 * Auth-only routes — redirect to /map if the user is already logged in.
 */
const AUTH_ONLY_PREFIXES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
];

/**
 * Paths that are always public (never redirected).
 */
const PUBLIC_PREFIXES = [
  "/api",
  "/_next",
  "/support",
  "/help",
  "/terms",
  "/privacy-policy",
  "/shared",
  "/cancel-email-change",
  "/verify-email",
  "/verify-email-change",
  "/logout",
  "/app",
];

// ─── Lightweight JWT decode ──────────────────────────────────────────────────

interface TokenPayload {
  userId?: number;
  exp?: number;
}

/**
 * Decode the payload segment of a JWT without signature verification.
 * Sufficient for the expiry check — full sig verification happens in requireAuth().
 */
function decodeJwtPayload(token: string): TokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64)) as TokenPayload;
  } catch {
    return null;
  }
}

/** Returns true if the token looks structurally valid and not expired. */
function isTokenValid(token: string): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || !payload.userId) return false;
  if (payload.exp && payload.exp * 1000 < Date.now()) return false;
  return true;
}

// ─── Proxy handler ───────────────────────────────────────────────────────────

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/s/") ||
    pathname.startsWith("/api/share/")
  ) {
    const limit = await rateLimit(request, RateLimitPresets.SHARE_LINK);
    if (!limit.allowed) {
      const message = "Too many requests. Try again later.";
      const response = pathname.startsWith("/api/share/")
        ? rateLimitResponse(limit, message)
        : new NextResponse(message, { status: 429 });
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      addRateLimitHeaders(response.headers, limit);
      return response;
    }
    return NextResponse.next();
  }

  // ── 1. @username redirect (existing behaviour, preserved) ──────────────
  if (pathname.startsWith("/@")) {
    const pathWithoutAt = pathname.slice(2);
    return NextResponse.redirect(new URL(`/${pathWithoutAt}`, request.url), {
      status: 301,
    });
  }

  // ── 2. Always-public paths — skip auth checks ──────────────────────────
  if (pathname === "/" || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // ── 3. Determine auth state ───────────────────────────────────────────
  const token = request.cookies.get("auth_token")?.value;
  const authenticated = token ? isTokenValid(token) : false;

  // ── 4. Protected routes ────────────────────────────────────────────────
  if (isProtectedPage(pathname) || pathname === "/accept-terms") {
    if (!authenticated) {
      const loginUrl = new URL("/login", request.url);
      if (pathname === "/map" && request.nextUrl.searchParams.has("locationId")) {
        loginUrl.searchParams.set("returnUrl", `${pathname}${request.nextUrl.search}`);
        loginUrl.searchParams.set("message", "location");
      } else {
        loginUrl.searchParams.set("next", pathname);
      }
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // ── 5. Auth-only routes ────────────────────────────────────────────────
  if (AUTH_ONLY_PREFIXES.some((p) => pathname.startsWith(p))) {
    if (authenticated) {
      return NextResponse.redirect(new URL("/map", request.url));
    }
    return NextResponse.next();
  }

  // ── 6. Everything else (public profiles, etc.) ─────────────────────────
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/share/:path*",
    "/((?!api|_next/static|_next/image|favicon.ico).*)",
  ],
};
