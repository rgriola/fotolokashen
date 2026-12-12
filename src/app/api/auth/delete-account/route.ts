import { after, NextRequest } from "next/server";
import {
  requireAuth,
  apiResponse,
  apiError,
  authErrorResponse,
  clearAuthCookie,
} from "@/lib/api-middleware";
import {
  deleteAccountAndQueueMedia,
  processAccountMediaCleanup,
} from "@/lib/account-deletion";
import { enforceRateLimit, RateLimitPresets } from "@/lib/rate-limit";
import { sendAccountDeletionEmail } from "@/lib/email";

export const runtime = "nodejs";
export const maxDuration = 60;

/** DELETE /api/auth/delete-account — authenticated self-deletion only. */
export async function DELETE(req: NextRequest) {
  const authResult = await requireAuth(req);
  if (!authResult.authorized || !authResult.user) {
    return authErrorResponse(authResult);
  }

  const limited = await enforceRateLimit(req, {
    ...RateLimitPresets.ACCOUNT_ACTION,
    identity: `user:${authResult.user.id}`,
  });
  if (limited) return limited;

  let cleanupId: string | null;
  try {
    cleanupId = await deleteAccountAndQueueMedia(authResult.user.id);
  } catch {
    console.error("[DeleteAccount] Account deletion transaction failed");
    return apiError("Failed to delete account", 500);
  }
  if (!cleanupId) return apiError("User not found", 404);

  // The committed queue survives failed/terminated post-response work.
  after(async () => {
    try {
      await processAccountMediaCleanup(cleanupId);
    } catch {
      console.error("[DeleteAccount] Queued media cleanup could not run", {
        cleanupId,
      });
    }
  });
  const user = authResult.user;
  const userName =
    [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username;
  let deletionEmailSent = false;
  try {
    deletionEmailSent = await sendAccountDeletionEmail(user.email, userName);
    if (!deletionEmailSent) {
      console.error("[DeleteAccount] Deletion notification was not accepted");
    }
  } catch (error) {
    console.error("[DeleteAccount] Deletion notification failed", error);
  }

  const response = apiResponse({
    success: true,
    message:
      "We retired your account. Media removal queued for automatic cleanup.",
    mediaCleanup: "queued",
    deletionEmailSent,
  });
  clearAuthCookie(response);
  return response;
}
