/**
 * Current User API
 *
 * GET /api/v1/users/me - Get current user profile
 * PATCH /api/v1/users/me - Update current user profile
 */

import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import { requireAuth, apiError, authErrorResponse } from "@/lib/api-middleware";
import { sanitizeUserInput } from "@/lib/sanitize";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { locationPrivacyCeilingsEnabled } from "@/lib/location-visibility";

export async function GET(request: NextRequest) {
  try {
    const authResult = await requireAuth(request);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const userId = authResult.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        isAdmin: true,
        role: true,
        firstName: true,
        lastName: true,
        avatar: true,
        bannerImage: true,
        bio: true,
        city: true,
        state: true,
        country: true,
        dateOfBirth: true,
        language: true,
        timezone: true,
        emailNotifications: true,
        // Privacy settings
        profileVisibility: true,
        showInSearch: true,
        showLocation: true,
        allowFollowRequests: true,
        // Onboarding fields
        onboardingCompleted: true,
        onboardingSkipped: true,
        onboardingStep: true,
        onboardingStartedAt: true,
        onboardingCompletedAt: true,
        onboardingVersion: true,
        termsAcceptedAt: true,
        termsVersion: true,
        privacyAcceptedAt: true,
        privacyVersion: true,
        locationsOnboardingCompleted: true,
        peopleOnboardingCompleted: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const response = NextResponse.json({ user });
    if (locationPrivacyCeilingsEnabled()) {
      response.headers.set("X-Location-Privacy-Ceilings", "enabled");
    }
    return response;
  } catch (error) {
    console.error("Get current user error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const authResult = await requireAuth(request);
    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const limited = await enforceRateLimit(request, {
      ...RateLimitPresets.LENIENT,
      keyPrefix: "users-me-patch",
      identity: `user:${authResult.user.id}`,
    });
    if (limited) return limited;

    const userId = authResult.user.id;

    const body = await request.json();

    if ("showSavedLocations" in body) {
      return apiError(
        "Saved location visibility is now set per location. Update your app to change it.",
        400,
        "SETTING_REMOVED",
      );
    }

    // Define allowed fields for update
    const allowedFields = [
      "firstName",
      "lastName",
      "bio",
      "city",
      "state",
      "country",
      "dateOfBirth",
      "language",
      "timezone",
      "emailNotifications",
      // Privacy settings
      "profileVisibility",
      "showInSearch",
      "showLocation",
      "allowFollowRequests",
    ];

    // Filter out any fields not in allowedFields
    const updateData: Record<string, unknown> = {};
    const textFields = [
      "firstName",
      "lastName",
      "bio",
      "city",
      "state",
      "country",
      "language",
      "timezone",
    ];
    for (const field of allowedFields) {
      if (field in body) {
        if (field === "dateOfBirth") {
          // Parse ISO date string to Date object (or null)
          updateData[field] = body[field] ? new Date(body[field]) : null;
        } else if (
          textFields.includes(field) &&
          typeof body[field] === "string"
        ) {
          updateData[field] = sanitizeUserInput(body[field]);
        } else {
          updateData[field] = body[field];
        }
      }
    }

    // Validate privacy settings values
    if (
      updateData.profileVisibility &&
      !["public", "followers", "private"].includes(
        updateData.profileVisibility as string,
      )
    ) {
      return NextResponse.json(
        { error: "Invalid profileVisibility value" },
        { status: 400 },
      );
    }

    // Enforce max-length on text fields (client-side limits can be bypassed)
    const fieldMaxLengths: Record<string, number> = {
      firstName: 50,
      lastName: 50,
      bio: 500,
      city: 100,
      state: 50,
      country: 100,
      language: 10,
      timezone: 60,
    };
    for (const [field, max] of Object.entries(fieldMaxLengths)) {
      if (
        typeof updateData[field] === "string" &&
        (updateData[field] as string).length > max
      ) {
        return NextResponse.json(
          { error: `${field} must be ${max} characters or less` },
          { status: 400 },
        );
      }
    }

    // Update user
    const updateArgs = {
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        email: true,
        username: true,
        isAdmin: true,
        role: true,
        firstName: true,
        lastName: true,
        avatar: true,
        bannerImage: true,
        bio: true,
        city: true,
        state: true,
        country: true,
        dateOfBirth: true,
        language: true,
        timezone: true,
        emailNotifications: true,
        profileVisibility: true,
        showInSearch: true,
        showLocation: true,
        allowFollowRequests: true,
        updatedAt: true,
      },
    } satisfies Prisma.UserUpdateArgs;
    const updatedUser = typeof updateData.profileVisibility === "string"
      ? await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
          const previous = await tx.user.findUniqueOrThrow({
            where: { id: userId },
            select: { profileVisibility: true },
          });
          const updated = await tx.user.update(updateArgs);
          if (previous.profileVisibility === "private" || updated.profileVisibility === "private") {
            await tx.shareLink.updateMany({
              where: {
                OR: [
                  { userSave: { location: { createdBy: userId } } },
                  { userSave: { userId } },
                ],
                revokedAt: null,
              },
              data: { revokedAt: new Date() },
            });
          }
          return updated;
        })
      : await prisma.user.update(updateArgs);

    outcome = "success";
    return NextResponse.json({ user: updatedUser });
  } catch (error) {
    outcome = "error";
    console.error("Update current user error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  } finally {
    metric("user.profile_updates", 1, { outcome });
    metric("user.profile_update_duration_ms", performance.now() - startedAt, { outcome });
  }
}
