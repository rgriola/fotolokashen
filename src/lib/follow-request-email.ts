import { metric } from "@vercel/functions";
import { sendEmail } from "@/lib/email";
import {
  EMAIL_SUBJECTS,
  followNotificationTemplate,
} from "@/lib/email-content";
import { env } from "@/lib/env";
import prisma from "@/lib/prisma";

/** Email failure must not change the outcome of a committed follow action. */
export async function notifyFollowEvent(
  event: "request" | "approved",
  requestId: number,
  requesterId: number,
  recipientId: number,
): Promise<void> {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const destinationId = event === "request" ? recipientId : requesterId;
    const actorId = event === "request" ? requesterId : recipientId;
    const [destination, actor] = await Promise.all([
      prisma.user.findUnique({
        where: { id: destinationId },
        select: {
          email: true,
          username: true,
          emailVerified: true,
          emailNotifications: true,
        },
      }),
      prisma.user.findUnique({
        where: { id: actorId },
        select: { username: true },
      }),
    ]);
    if (
      !destination ||
      !actor ||
      !destination.emailVerified ||
      !destination.emailNotifications
    ) {
      outcome = "ineligible";
      return;
    }
    if (event === "request") {
      const pending = await prisma.followRequest.findUnique({
        where: { id: requestId },
        select: { id: true },
      });
      if (!pending) {
        outcome = "obsolete";
        return;
      }
    }
    const actionUrl =
      event === "request"
        ? `${env.NEXT_PUBLIC_APP_URL}/${encodeURIComponent(destination.username)}/followers`
        : `${env.NEXT_PUBLIC_APP_URL}/${encodeURIComponent(actor.username)}`;
    if (env.EMAIL_MODE === "development") {
      console.info("Follow notification (development mode)", {
        event,
        requestId,
        actionUrl,
      });
      outcome = "development";
      return;
    }
    const sent = await sendEmail(
      destination.email,
      event === "request"
        ? EMAIL_SUBJECTS.follow_request
        : EMAIL_SUBJECTS.follow_approved,
      followNotificationTemplate(event, actor.username, actionUrl),
      {
        category: "notification",
        idempotencyKey: `follow-${event}/${requestId}`,
      },
    );
    outcome = sent ? "sent" : "not_sent";
    if (!sent)
      console.warn("Follow notification was not sent", { event, requestId });
  } catch (error) {
    console.error("Follow notification failed after committed action", {
      event,
      requestId,
      error,
    });
  } finally {
    metric("follow_requests.email", 1, { event, outcome });
    metric("follow_requests.email_duration_ms", performance.now() - startedAt, {
      event,
    });
  }
}
