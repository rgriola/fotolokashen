import { NextRequest } from "next/server";
import { metric } from "@vercel/functions";
import {
  requireAuth,
  apiError,
  apiResponse,
  authErrorResponse,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { isLocationVisibility, isLocationVisibilityPolicy, locationVisibilityPolicy } from "@/lib/location-visibility";
import {
  visibilityVersionError,
  VisibilityConflictError,
  updateVersionedVisibility,
} from "@/lib/visibility-concurrency";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const startedAt = performance.now();
  let outcome = "rejected";
  try {
    const authResult = await requireAuth(req);

    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const user = authResult.user;
    const limited = await enforceRateLimit(req, {
      ...RateLimitPresets.SOCIAL,
      keyPrefix: "location-visibility",
      identity: `user:${user.id}`,
    });
    if (limited) return limited;

    const { id } = await params;
    const body = await req.json();
    const { visibility } = body;

    // Validate visibility value
    if (!isLocationVisibility(visibility)) {
      return apiError(
        "Invalid visibility value. Must be public, private, or following",
        400,
      );
    }
    if (body.expectedVisibilityPolicy !== undefined) {
      if (!isLocationVisibilityPolicy(body.expectedVisibilityPolicy)) {
        return apiError("Invalid visibility policy", 400, "INVALID_VISIBILITY_POLICY");
      }
      if (body.expectedVisibilityPolicy !== locationVisibilityPolicy()) {
        return apiError(
          "The visibility policy changed. Close and reopen this dialog before updating visibility.",
          409,
          "VISIBILITY_POLICY_CHANGED",
        );
      }
    }
    const versionError = visibilityVersionError(body.expectedVisibilityVersion);
    if (versionError) {
      return apiError(
        versionError.message,
        versionError.status,
        versionError.code,
      );
    }

    // Get the location save
    const userSave = await prisma.userSave.findUnique({
      where: {
        id: parseInt(id),
      },
    });

    if (!userSave) {
      return apiError("Location not found", 404);
    }

    // Verify ownership
    if (userSave.userId !== user.id) {
      return apiError("Forbidden", 403);
    }

    // Update visibility
    const updatedSave = await prisma.$transaction((tx) =>
      updateVersionedVisibility(
        tx,
        userSave.id,
        user.id,
        body.expectedVisibilityVersion,
        { visibility },
      ),
    );

    outcome = "success";
    return apiResponse({
      success: true,
      visibility: updatedSave.visibility,
      visibilityVersion: updatedSave.visibilityVersion,
    });
  } catch (error) {
    if (error instanceof VisibilityConflictError) {
      return apiError(error.message, 409, "VISIBILITY_CONFLICT");
    }
    outcome = "error";
    console.error("Error updating visibility:", error);
    return apiError("Failed to update visibility", 500);
  } finally {
    metric("location.visibility_updates", 1, { outcome });
    metric("location.visibility_update_duration_ms", performance.now() - startedAt, { outcome });
  }
}
