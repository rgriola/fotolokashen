import { withAuth, apiResponse } from "@/lib/api-middleware";
import prisma from "@/lib/prisma";
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION } from "@/lib/legal";

export const POST = withAuth(async (request, user) => {
  const now = new Date();

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: {
      termsAcceptedAt: now,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyAcceptedAt: now,
      privacyVersion: CURRENT_PRIVACY_VERSION,
    },
  });

  // Log to SecurityLog for audit trail
  await prisma.securityLog.create({
    data: {
      userId: user.id,
      eventType: "TERMS_ACCEPTED",
      ipAddress:
        request.headers.get("x-forwarded-for") ||
        request.headers.get("x-real-ip") ||
        "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      metadata: {
        version: CURRENT_TERMS_VERSION,
        privacyVersion: CURRENT_PRIVACY_VERSION,
      },
    },
  });

  return apiResponse({
    success: true,
    termsAcceptedAt: updatedUser.termsAcceptedAt,
  });
});
