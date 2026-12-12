import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { apiResponse, apiError } from "@/lib/api-middleware";
import { generateVerificationToken, hashToken } from "@/lib/auth";
import { sendVerificationEmail } from "@/lib/email";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * POST /api/auth/resend-verification
 * Resend email verification link
 * Body: { email: string }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, platform } = body;

    if (!email) {
      return apiError("Email is required", 400, "VALIDATION_ERROR");
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const limited = await enforceRateLimit(request, {
      limit: 3,
      ipLimit: 20,
      windowMs: 60 * 60 * 1000,
      keyPrefix: "resend-verification",
      identity: `email:${normalizedEmail}`,
      failClosed: true,
    });
    if (limited) return limited;

    // Find user
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    // Security: Always return success even if user doesn't exist
    // This prevents email enumeration attacks
    if (!user) {
      return apiResponse({
        message: "If that email exists, a verification link has been sent.",
      });
    }

    // Check if already verified
    if (user.emailVerified) {
      return apiResponse({ message: "Email is already verified." });
    }

    // Generate new verification token with 30-minute expiry
    const verificationToken = generateVerificationToken();
    const verificationTokenExpiry = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    // Update user with new hashed token
    await prisma.user.update({
      where: { id: user.id },
      data: {
        verificationToken: hashToken(verificationToken),
        verificationTokenExpiry,
      },
    });

    // Send verification email
    const emailSent = await sendVerificationEmail(
      user.email,
      verificationToken,
      user.username,
      platform === "ios" ? "ios" : undefined,
    );
    if (!emailSent) {
      return apiError(
        "Failed to send verification email. Please try again shortly.",
        503,
        "EMAIL_SEND_FAILED",
      );
    }

    return apiResponse({
      message: "Verification email sent successfully. Please check your inbox.",
    });
  } catch (error) {
    console.error("Error resending verification email:", error);
    return apiError("Failed to resend verification email", 500, "RESEND_ERROR");
  }
}
