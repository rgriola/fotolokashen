import { NextRequest } from "next/server";
import {
  apiResponse,
  apiError,
  authErrorResponse,
  requireAuth,
} from "@/lib/api-middleware";
import prisma from "@/lib/prisma";

/**
 * POST /api/locations/[id]/share
 * Generate a link subject to the location's current visibility.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authResult = await requireAuth(request);
    if (!authResult.authorized || !authResult.user) {
      return authErrorResponse(authResult);
    }

    const { id } = await params;
    const locationId = Number(id);
    if (!Number.isSafeInteger(locationId) || locationId < 1) {
      return apiError("Invalid location ID", 400, "VALIDATION_ERROR");
    }
    const save = await prisma.userSave.findFirst({
      where: { userId: authResult.user.id, locationId },
      select: { id: true },
    });
    if (!save) {
      return apiError("Location not found", 404, "NOT_FOUND");
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const shareUrl = `${appUrl}/shared/${locationId}`;

    const response = apiResponse({
      shareUrl,
      message: "Access depends on the location's visibility.",
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error: any) {
    if (error.message === "UNAUTHORIZED") {
      return apiError("Authentication required", 401, "UNAUTHORIZED");
    }
    console.error("Error generating share link:", error);
    return apiError("Failed to generate share link", 500, "SHARE_ERROR");
  }
}
