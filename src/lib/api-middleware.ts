import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "./auth";
import prisma from "./prisma";
import type { PublicUser } from "@/types/user";
import { hasAcceptedLegalDocuments } from "@/lib/legal";

/**
 * Prisma select object for fetching public user fields.
 * Use this anywhere you need to select user data without exposing sensitive fields.
 */
export const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  emailVerified: true,
  isActive: true,
  isAdmin: true,
  role: true,
  avatar: true,
  bannerImage: true,
  city: true,
  state: true,
  country: true,
  dateOfBirth: true,
  language: true,
  timezone: true,
  emailNotifications: true,
  gpsPermission: true,
  gpsPermissionUpdated: true,
  homeLocationName: true,
  homeLocationLat: true,
  homeLocationLng: true,
  homeLocationUpdated: true,
  createdAt: true,
  termsAcceptedAt: true,
  termsVersion: true,
  privacyAcceptedAt: true,
  privacyVersion: true,
} as const;

/**
 * Minimal user select for related entities (e.g., location creator, photo uploader).
 * Use when you only need display fields, not the full profile.
 */
export const USER_SUMMARY_SELECT = {
  id: true,
  username: true,
  firstName: true,
  lastName: true,
  avatar: true,
} as const;

/**
 * Standardized API response format
 */
export function apiResponse(data: unknown, status: number = 200) {
  return NextResponse.json(data, { status });
}

/**
 * Serialize user object by converting Date objects to ISO strings.
 * Accepts a raw Prisma user record (dates as Date objects) and returns
 * a PublicUser (dates as ISO strings).
 */
export function serializeUser(user: Record<string, unknown>): PublicUser {
  return {
    ...user,
    dateOfBirth: user.dateOfBirth
      ? user.dateOfBirth instanceof Date
        ? user.dateOfBirth.toISOString().split("T")[0]
        : user.dateOfBirth
      : null,
    gpsPermissionUpdated:
      (user.gpsPermissionUpdated as Date | null)?.toISOString() || null,
    homeLocationUpdated:
      (user.homeLocationUpdated as Date | null)?.toISOString() || null,
    createdAt: (user.createdAt as Date).toISOString(),
    termsAcceptedAt: user.termsAcceptedAt instanceof Date
      ? user.termsAcceptedAt.toISOString()
      : user.termsAcceptedAt ?? null,
    privacyAcceptedAt: user.privacyAcceptedAt instanceof Date
      ? user.privacyAcceptedAt.toISOString()
      : user.privacyAcceptedAt ?? null,
  } as PublicUser;
}

/**
 * Standardized API error response
 */
export function apiError(
  message: string,
  status: number = 500,
  code?: string,
  options?: { retryAfterSeconds?: number },
) {
  const headers =
    options?.retryAfterSeconds === undefined
      ? undefined
      : {
          "Retry-After": Math.max(
            0,
            Math.ceil(options.retryAfterSeconds),
          ).toString(),
        };

  return NextResponse.json(
    {
      error: message,
      code: code || `ERROR_${status}`,
    },
    { status, headers },
  );
}

/**
 * Build the error response for a failed auth check, preserving the distinction
 * between "rejected" (401, client should re-authenticate) and "could not verify"
 * (503, client should retry with the same credentials).
 */
export function authErrorResponse(result: {
  error?: string;
  status?: number;
  code?: string;
}): NextResponse {
  const status = result.status ?? 401;
  return apiError(
    result.error || "Authentication required",
    status,
    result.code || (status === 503 ? "SERVICE_UNAVAILABLE" : status === 403 ? "FORBIDDEN" : "UNAUTHORIZED"),
  );
}

/**
 * Extract JWT token from request cookies or Authorization header
 */
function extractToken(request: NextRequest): string | null {
  // Try to get from Authorization header
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7);
  }

  // Try to get from cookies
  const token = request.cookies.get("auth_token")?.value;
  return token || null;
}

/**
 * Result of an authentication check.
 */
export type AuthResult = {
  authorized: boolean;
  user?: PublicUser;
  error?: string;
  /**
   * HTTP status to return when `authorized` is false. 503 means the credentials
   * could not be verified (infrastructure failure) — not that they were rejected.
   * Clients must retry rather than discard the session. Defaults to 401.
   */
  status?: number;
  code?: string;
};

/**
 * Middleware to require authentication for API routes
 * Verifies JWT token and attaches user data to request
 */
export async function requireAuth(request: NextRequest): Promise<AuthResult> {
  const result = await authenticateToken(extractToken(request));
  if (!result.authorized || !result.user) return result;

  const path = request.nextUrl.pathname;
  const legalExemption =
    (request.method === "GET" &&
      (path === "/api/auth/me" || path === "/api/v1/users/me")) ||
    (request.method === "POST" && path === "/api/onboarding/accept-terms") ||
    (request.method === "DELETE" && path === "/api/auth/delete-account") ||
    path === "/api/auth/oauth/authorize";

  if (!legalExemption && !hasAcceptedLegalDocuments(result.user)) {
    return {
      authorized: false,
      status: 403,
      code: "TERMS_ACCEPTANCE_REQUIRED",
      error: "Accept the current Terms of Service and Privacy Policy to continue.",
    };
  }
  return result;
}

export async function authenticateToken(
  token: string | null,
): Promise<AuthResult> {
  if (!token) {
    return {
      authorized: false,
      error: "No token provided",
    };
  }

  const decoded = verifyToken(token);
  if (!decoded) {
    return {
      authorized: false,
      error: "Invalid or expired token",
    };
  }

  // CRITICAL SECURITY: Validate that session exists in database
  try {
    const session = await prisma.session.findFirst({
      where: {
        token: token,
        userId: decoded.userId,
        isActive: true,
        expiresAt: { gte: new Date() }, // Session not expired
      },
    });

    if (!session) {
      return {
        authorized: false,
        error: "Session expired or invalid",
      };
    }
  } catch (error) {
    console.error("[requireAuth] Session validation error:", error);
    return {
      authorized: false,
      error: "Could not verify session",
      status: 503,
    };
  }

  // Fetch user from database — also confirms they exist, are active, and not deleted
  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId, deletedAt: null },
      select: USER_PUBLIC_SELECT,
    });

    if (!user) {
      return {
        authorized: false,
        error: "User not found",
      };
    }

    if (!user.isActive) {
      return {
        authorized: false,
        error: "Account is deactivated",
      };
    }

    return {
      authorized: true,
      user: serializeUser(user),
    };
  } catch (error) {
    console.error("Error fetching user in requireAuth:", error);
    return {
      authorized: false,
      error: "Could not verify user",
      status: 503,
    };
  }
}

/**
 * Get authenticated user from request
 * Returns user data if authenticated, null otherwise
 */
export async function getAuthUser(
  request: NextRequest,
): Promise<PublicUser | null> {
  const result = await requireAuth(request);
  return result.authorized && result.user ? result.user : null;
}

/**
 * Require admin access
 */
export async function requireAdmin(request: NextRequest): Promise<AuthResult> {
  const authResult = await requireAuth(request);

  if (!authResult.authorized) {
    return authResult;
  }

  if (!authResult.user?.isAdmin) {
    return {
      authorized: false,
      error: "Admin access required",
    };
  }

  return authResult;
}

/**
 * Set authentication cookie
 */
export function setAuthCookie(
  response: NextResponse,
  token: string,
  maxAge?: number,
) {
  response.cookies.set({
    name: "auth_token",
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: maxAge || 60 * 60 * 24 * 7, // 7 days default
    path: "/",
  });
  return response;
}

/**
 * Clear authentication cookie
 */
export function clearAuthCookie(response: NextResponse) {
  response.cookies.set({
    name: "auth_token",
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}

// ──────────────────────────────────────────────
// Route handler wrappers
// ──────────────────────────────────────────────

type RouteContext = { params: Promise<Record<string, string>> };

/**
 * Wraps a route handler with authentication + try/catch.
 * Eliminates repetitive auth check + error handling boilerplate.
 *
 * Usage:
 *   export const GET = withAuth(async (request, user) => {
 *       const data = await doSomething(user.id);
 *       return apiResponse(data);
 *   });
 */
export function withAuth<C extends RouteContext = RouteContext>(
  handler: (
    request: NextRequest,
    user: PublicUser,
    context: C,
  ) => Promise<NextResponse>,
) {
  return async (request: NextRequest, context: C): Promise<NextResponse> => {
    try {
      const authResult = await requireAuth(request);
      if (!authResult.authorized || !authResult.user) {
        return authErrorResponse(authResult);
      }
      return await handler(request, authResult.user, context);
    } catch (error) {
      console.error(
        "[withAuth] Unhandled error on %s %s:",
        request.method,
        request.nextUrl.pathname,
        error,
      );
      return apiError("Internal server error", 500);
    }
  };
}

/**
 * Wraps a route handler with optional authentication + try/catch.
 * `user` will be null if no valid token is present.
 *
 * Usage:
 *   export const GET = withOptionalAuth(async (request, user) => {
 *       if (user) { // authenticated path }
 *       return apiResponse(publicData);
 *   });
 */
export function withOptionalAuth(
  handler: (
    request: NextRequest,
    user: PublicUser | null,
    context?: RouteContext,
  ) => Promise<NextResponse>,
) {
  return async (
    request: NextRequest,
    context?: RouteContext,
  ): Promise<NextResponse> => {
    try {
      const user = await getAuthUser(request);
      return await handler(request, user, context);
    } catch (error) {
      console.error(
        "[withOptionalAuth] Unhandled error on %s %s:",
        request.method,
        request.nextUrl.pathname,
        error,
      );
      return apiError("Internal server error", 500);
    }
  };
}

/**
 * Wraps a route handler with admin authentication + try/catch.
 *
 * Usage:
 *   export const GET = withAdmin(async (request, user) => {
 *       return apiResponse(adminData);
 *   });
 */
export function withAdmin(
  handler: (
    request: NextRequest,
    user: PublicUser,
    context?: RouteContext,
  ) => Promise<NextResponse>,
) {
  return async (
    request: NextRequest,
    context?: RouteContext,
  ): Promise<NextResponse> => {
    try {
      const authResult = await requireAdmin(request);
      if (!authResult.authorized || !authResult.user) {
        if (authResult.status === 503 || authResult.code === "TERMS_ACCEPTANCE_REQUIRED") {
          return authErrorResponse(authResult);
        }
        return apiError(
          authResult.error || "Admin access required",
          403,
          "FORBIDDEN",
        );
      }
      return await handler(request, authResult.user, context);
    } catch (error) {
      console.error(
        "[withAdmin] Unhandled error on %s %s:",
        request.method,
        request.nextUrl.pathname,
        error,
      );
      return apiError("Internal server error", 500);
    }
  };
}

// ──────────────────────────────────────────────
// Shared query helpers
// ──────────────────────────────────────────────

export interface BoundsFilter {
  lat: { gte: number; lte: number };
  lng: { gte: number; lte: number };
}

/**
 * Parse viewport bounds from search params.
 *
 * Supports two formats:
 *   - JSON object: `bounds={"south":40,"north":41,"west":-74,"east":-73}`
 *   - CSV string:  `bounds=40,-74,41,-73` (lat1,lng1,lat2,lng2)
 *
 * Returns null when no bounds param is present.
 * Throws a descriptive string on malformed input (caller should return apiError).
 */
export function parseBoundsFilter(
  searchParams: URLSearchParams,
): BoundsFilter | null {
  const boundsParam = searchParams.get("bounds");
  if (!boundsParam) return null;

  // Try JSON format first
  if (boundsParam.startsWith("{")) {
    try {
      const bounds = JSON.parse(boundsParam);
      if (
        typeof bounds.south !== "number" ||
        typeof bounds.north !== "number" ||
        typeof bounds.west !== "number" ||
        typeof bounds.east !== "number"
      ) {
        throw new Error("Missing required bounds fields");
      }
      return {
        lat: { gte: bounds.south, lte: bounds.north },
        lng: { gte: bounds.west, lte: bounds.east },
      };
    } catch {
      throw 'Invalid bounds JSON — expected {"south","north","west","east"}';
    }
  }

  // CSV format: lat1,lng1,lat2,lng2
  const parts = boundsParam.split(",").map(Number);
  if (parts.length !== 4 || parts.some(isNaN)) {
    throw "Invalid bounds — expected lat1,lng1,lat2,lng2";
  }
  const [lat1, lng1, lat2, lng2] = parts;
  return {
    lat: { gte: Math.min(lat1, lat2), lte: Math.max(lat1, lat2) },
    lng: { gte: Math.min(lng1, lng2), lte: Math.max(lng1, lng2) },
  };
}
