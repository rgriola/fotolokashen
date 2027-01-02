import { Resend } from "resend";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import {
  EMAIL_SUBJECTS,
  verificationEmailTemplate,
  passwordResetEmailTemplate,
  passwordChangedEmailTemplate,
  accountDeletionEmailTemplate,
  welcomeToEmailTemplate,
} from "./email-content";
import { prisma } from "./prisma";
import { env } from "./env";
import {
  getSuppression,
  isBlocked,
  normalizeEmail,
  type EmailCategory,
  type SuppressionReason,
} from "./email-suppression";

// Environment variables — using validated env to prevent silent defaults
const APP_URL = env.NEXT_PUBLIC_APP_URL;
const EMAIL_MODE = env.EMAIL_MODE;
const EMAIL_API_KEY = env.EMAIL_API_KEY;
// Production safety guard: catch misconfigured EMAIL_MODE before any emails are attempted
if (process.env.NODE_ENV === "production" && EMAIL_MODE !== "production") {
  console.error(
    '\n🚨🚨🚨 CRITICAL: EMAIL_MODE is set to "' +
      EMAIL_MODE +
      '" in a production environment!\n' +
      "   All emails will be silently logged to console instead of sent.\n" +
      '   Set EMAIL_MODE="production" in Vercel environment variables to fix.\n',
  );
}

// Initialize Resend client (lazy initialization)
let resendClient: Resend | null = null;

function getResendClient(): Resend {
  if (!resendClient && EMAIL_API_KEY) {
    resendClient = new Resend(EMAIL_API_KEY);
  }
  if (!resendClient) {
    throw new Error(
      "Resend API key is not configured. Set EMAIL_API_KEY in environment variables.",
    );
  }
  return resendClient;
}

/**
 * Send email using Resend API
 * @param to - Recipient email address
 * @param subject - Email subject
 * @param html - Email HTML content
 * @param options - Optional send options (templateId, text, previewText, replyTo)
 * @returns Promise<boolean> - Success status
 */
interface SendEmailOptions {
  templateId?: number;
  text?: string;
  previewText?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  category?: EmailCategory; // defaults to "notification" — the most restrictive class
  idempotencyKey?: string;
}

/** Best-effort EmailLog write; a logging failure must never fail the send itself. */
async function logEmailEvent(
  status: "sent" | "failed" | "suppressed",
  to: string,
  subject: string,
  templateId: number | undefined,
  errorMessage: string | undefined,
  providerEmailId?: string,
): Promise<void> {
  try {
    await prisma.emailLog.create({
      data: {
        ...(templateId !== undefined ? { templateId } : {}),
        to,
        subject,
        status,
        providerEmailId,
        sentAt: new Date(),
        errorMessage,
      },
    });
  } catch (logError) {
    console.error(`Failed to log email (${status}) to database:`, logError);
  }
}

/** Convert an HTML email to plain text, not to sanitized HTML. */
function htmlToPlainText(html: string): string {
  const output: string[] = [];
  const pending: (DefaultTreeAdapterTypes.Node | string)[] = [parse(html)];

  while (pending.length > 0) {
    const node = pending.pop()!;
    if (typeof node === "string") {
      output.push(node);
      continue;
    }
    if ("value" in node) {
      output.push(node.value);
      continue;
    }
    if ("tagName" in node) {
      const { tagName } = node;
      if (tagName === "style" || tagName === "script") continue;
      if (tagName === "br") {
        output.push("\n");
        continue;
      }
      if (tagName === "p") {
        pending.push("\n\n");
      } else if (/^(div|tr|li|h[1-6])$/.test(tagName)) {
        output.push("\n");
        pending.push("\n");
      } else if (tagName === "a") {
        const href = node.attrs.find(
          (attribute) => attribute.name === "href",
        )?.value;
        if (href) pending.push(` (${href})`);
      }
    }
    if ("childNodes" in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) {
        pending.push(node.childNodes[i]);
      }
    }
  }

  return output
    .join("")
    .replace(/\u00a0/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function injectPreviewText(html: string, previewText?: string): string {
  if (!previewText?.trim()) {
    return html;
  }

  const escapedPreview = previewText
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const hiddenPreview = `<div style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;max-height:0;max-width:0;overflow:hidden;mso-hide:all;">${escapedPreview}</div>`;

  const bodyStart = /<body/i.exec(html);
  const bodyEnd = bodyStart
    ? html.indexOf(">", bodyStart.index + bodyStart[0].length)
    : -1;
  if (bodyEnd !== -1) {
    return `${html.slice(0, bodyEnd + 1)}${hiddenPreview}${html.slice(bodyEnd + 1)}`;
  }

  return `${hiddenPreview}${html}`;
}

export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  options: SendEmailOptions = {},
): Promise<boolean> {
  const {
    templateId,
    text,
    previewText,
    replyTo,
    headers: extraHeaders,
    category = "notification",
    idempotencyKey,
  } = options;
  const normalizedTo = normalizeEmail(to);

  const suppression = await getSuppression(normalizedTo);
  if (
    suppression &&
    isBlocked(category, suppression.reason as SuppressionReason)
  ) {
    console.warn(
      `[Email] Suppressed send — to: ${to}, category: ${category}, reason: ${suppression.reason}`,
    );
    await logEmailEvent(
      "suppressed",
      to,
      subject,
      templateId,
      `suppressed; reason=${suppression.reason}; category=${category}`,
    );
    return false;
  }

  if (category === "notification") {
    const user = await prisma.user.findUnique({
      where: { email: normalizedTo },
      select: { emailNotifications: true },
    });
    if (user && !user.emailNotifications) {
      console.warn(
        `[Email] Suppressed send — to: ${to}, reason: user disabled email notifications`,
      );
      await logEmailEvent(
        "suppressed",
        to,
        subject,
        templateId,
        `suppressed; reason=user_preference; category=notification`,
      );
      return false;
    }
  }

  const fromName = env.EMAIL_FROM_NAME;
  const fromAddress = env.EMAIL_FROM_ADDRESS;
  const replyToAddress = replyTo || env.EMAIL_REPLY_TO || fromAddress;
  const htmlWithPreview = injectPreviewText(html, previewText);
  const plainText = text || htmlToPlainText(htmlWithPreview);

  // Headers that improve deliverability with corporate mail filters (Microsoft 365, Proofpoint)
  // Note: List-Unsubscribe / List-Unsubscribe-Post are intentionally omitted.
  // All mail sent by this app is transactional (security notices, receipts,
  // support replies) — there is no bulk/marketing mail and no unsubscribe
  // preference center, so advertising one-click unsubscribe here would be
  // misleading. See docs/planning/EMAIL_SUPPRESSION_IMPLEMENTATION_PLAN_2026-09-13.md §4.
  const deliverabilityHeaders: Record<string, string> = {
    Precedence: "transactional",
    "X-Auto-Response-Suppress": "OOF, AutoReply",
    ...extraHeaders,
  };

  try {
    console.log(
      `[Email] Attempting send — mode: ${EMAIL_MODE}, to: ${to}, subject: "${subject}"`,
    );
    const resend = getResendClient();
    const result = await resend.emails.send(
      {
        from: `${fromName} <${fromAddress}>`,
        to,
        subject,
        html: htmlWithPreview,
        text: plainText,
        headers: deliverabilityHeaders,
        ...(replyToAddress ? { replyTo: replyToAddress } : {}),
      },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
    // The Resend SDK reports API failures via `error` rather than throwing.
    if (result.error) {
      throw new Error(`Resend API error: ${result.error.message}`);
    }
    const resendId = result?.data?.id || "unknown";

    console.log(
      `✅ Email sent to ${to}: ${subject} (Resend ID: ${resendId}, Reply-To: ${replyToAddress})`,
    );

    // Log all sends so webhook lifecycle events can map back to provider message IDs.
    await logEmailEvent(
      "sent",
      to,
      subject,
      templateId,
      resendId !== "unknown"
        ? `provider=resend; messageId=${resendId}`
        : undefined,
      resendId !== "unknown" ? resendId : undefined,
    );

    return true;
  } catch (error) {
    console.error(
      `❌ Email send FAILED — mode: ${EMAIL_MODE}, to: ${to}, subject: "${subject}"`,
    );
    console.error("   Error details:", error);

    // Log all failures for traceability and delivery debugging.
    await logEmailEvent(
      "failed",
      to,
      subject,
      templateId,
      error instanceof Error ? error.message : "Unknown error",
    );

    return false;
  }
}

/**
 * Send email verification email
 * @param email - User's email address
 * @param token - Verification token
 * @param username - User's username
 * @param platform - Optional platform identifier (e.g. 'ios') — appended to verification URL
 *                   so the verify-email page can redirect back to the native app
 */
export async function sendVerificationEmail(
  email: string,
  token: string,
  username: string,
  platform?: string,
): Promise<boolean> {
  const platformParam = platform ? `&platform=${platform}` : "";
  const verificationUrl = `${APP_URL}/verify-email?token=${token}${platformParam}`;

  // In development mode, just log the URL to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("📧 VERIFICATION EMAIL (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: Verify your email address for Fotolokashen`);
    console.log(`\nHi ${username},\n`);
    console.log(`Click the link below to verify your email:\n`);
    console.log(`🔗 ${verificationUrl}\n`);
    console.log("=".repeat(80) + "\n");
    return true;
  }

  const verificationSubject = EMAIL_SUBJECTS.verification;
  const verificationText = [
    `Hi ${username},`,
    "",
    "A new Fotolokashen account was created with this email address.",
    "Verify your email to activate the account:",
    verificationUrl,
    "",
    "This link expires in 30 minutes.",
    "If you did not create this account, you can ignore this email.",
  ].join("\n");

  return sendEmail(
    email,
    verificationSubject,
    verificationEmailTemplate(username, verificationUrl, email),
    {
      text: verificationText,
      previewText: "Verify your email address to activate your account.",
      category: "security",
    },
  );
}

/**
 * Send welcome email (after verification)
 * @param email - User's email address
 * @param username - User's username
 */
export async function sendWelcomeEmail(
  email: string,
  username: string,
): Promise<boolean> {
  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("🎉 WELCOME EMAIL (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: Email Confirmed - Welcome to Fotolokashen!`);
    console.log(`\nHi ${username},\n`);
    console.log(`Your email has been confirmed! Welcome to Fotolokashen.`);
    console.log(
      `\nStart adding locations, photos, and building your projects!`,
    );
    console.log("=".repeat(80) + "\n");
    return true;
  }

  return sendEmail(
    email,
    EMAIL_SUBJECTS.welcome,
    welcomeToEmailTemplate(username),
    { category: "transactional" },
  );
}

/**
 * Send password reset email
 * @param email - User's email address
 * @param token - Reset token
 * @param username - User's username
 */
export async function sendPasswordResetEmail(
  email: string,
  token: string,
  username: string,
  platform?: string,
): Promise<boolean> {
  const platformParam = platform ? `&platform=${platform}` : "";
  const resetUrl = `${APP_URL}/reset-password?token=${token}${platformParam}`;

  // In development mode, just log the URL to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("🔐 PASSWORD RESET EMAIL (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: Reset your password`);
    console.log(`\nHi ${username},\n`);
    console.log(`Click the link below to reset your password:\n`);
    console.log(`🔗 ${resetUrl}\n`);
    console.log("=".repeat(80) + "\n");
    return true;
  }

  return sendEmail(
    email,
    EMAIL_SUBJECTS.password_reset,
    passwordResetEmailTemplate(username, resetUrl),
    { category: "security" },
  );
}

/**
 * Send password changed notification email
 * @param email - User's email address
 * @param username - User's username
 * @param ipAddress - IP address where change occurred
 * @param timestamp - When the change occurred
 * @param userTimezone - User's timezone preference (optional)
 */
export async function sendPasswordChangedEmail(
  email: string,
  username: string,
  ipAddress: string | null,
  timestamp: Date,
  userTimezone?: string | null,
): Promise<boolean> {
  // Format timestamp in user's timezone if available, otherwise UTC
  const timezone = userTimezone || "UTC";

  const formattedTime = timestamp.toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  });

  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("✅ PASSWORD CHANGED NOTIFICATION (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: Your password was changed`);
    console.log(`\nHi ${username},\n`);
    console.log(`Your password was successfully changed on ${formattedTime}`);
    if (ipAddress) {
      console.log(`IP Address: ${ipAddress}`);
    }
    console.log(
      `\nIf you didn't make this change, contact: support@fotolokashen.com`,
    );
    console.log("=".repeat(80) + "\n");
    return true;
  }

  return sendEmail(
    email,
    EMAIL_SUBJECTS.password_changed,
    passwordChangedEmailTemplate(username, formattedTime, ipAddress),
    { category: "security" },
  );
}

/**
 * Send account deletion notification email
 * @param email - User's email address
 * @param username - User's username or full name
 */
export async function sendAccountDeletionEmail(
  email: string,
  username: string,
): Promise<boolean> {
  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("🗑️  ACCOUNT DELETION NOTIFICATION (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: We deleted your fotolokashen account `);
    console.log(`\nHi ${username},\n`);
    console.log(`Your account (${email}) has been deleted.`);
    console.log(
      `All account sessions have ended and credentials were revoked.`,
    );
    console.log(`Photos and assets are queued for automatic removal.`);
    console.log(`\nAt any time you may register again.`);
    console.log(`\n- MV Team`);
    console.log("=".repeat(80) + "\n");
    return true;
  }

  return sendEmail(
    email,
    EMAIL_SUBJECTS.account_deletion,
    accountDeletionEmailTemplate(username, email),
    {
      category: "security",
      text: [
        `Hi ${username},`,
        "",
        `Your Fotolokashen account (${email}) has been deleted.`,
        "All account sessions have ended and credentials were revoked.",
        "Photos and assets are queued for automatic removal, with retries if storage is unavailable.",
        "",
        "You are welcome to create a new account anytime.",
      ].join("\n"),
    },
  );
}

/**
 * Send email change verification to NEW email
 * @param newEmail - New email address
 * @param username - User's username
 * @param token - Verification token
 * @param oldEmail - Old email address (for reference)
 */
export async function sendEmailChangeVerification(
  newEmail: string,
  username: string,
  token: string,
  oldEmail: string,
): Promise<boolean> {
  const verifyUrl = `${APP_URL}/verify-email-change?token=${token}`;

  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("📧 EMAIL CHANGE VERIFICATION (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${newEmail}`);
    console.log(`Subject: Verify Your New Email Address`);
    console.log(`\nHi ${username},\n`);
    console.log(
      `You requested to change your email from ${oldEmail} to ${newEmail}.`,
    );
    console.log(`\nVerify URL: ${verifyUrl}`);
    console.log(`\nThis link expires in 30 minutes.`);
    console.log("=".repeat(80) + "\n");
    return true;
  }

  // Send actual email
  const html = `
    <h2>Verify Your New Email Address</h2>
    <p>Hi ${username},</p>
    <p>You requested to change your email address from <strong>${oldEmail}</strong> to <strong>${newEmail}</strong>.</p>
    <p>Click the button below to confirm this change:</p>
    <a href="${verifyUrl}" style="display: inline-block; padding: 12px 24px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 6px; margin: 16px 0;">Verify New Email</a>
    <p>This link expires in 30 minutes.</p>
    <p>If you didn't request this change, please ignore this email.</p>
  `;

  return sendEmail(newEmail, "Verify Your New Email Address", html, {
    category: "security",
  });
}

/**
 * Send email change alert to OLD email
 * @param oldEmail - Old email address
 * @param username - User's username
 * @param newEmail - New email address
 * @param cancelToken - Cancellation token
 * @param ipAddress - IP address of request
 */
export async function sendEmailChangeAlert(
  oldEmail: string,
  username: string,
  newEmail: string,
  cancelToken: string,
  ipAddress: string | null,
): Promise<boolean> {
  const cancelUrl = `${APP_URL}/cancel-email-change?token=${cancelToken}`;

  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log("⚠️  EMAIL CHANGE ALERT (Development Mode)");
    console.log("=".repeat(80));
    console.log(`To: ${oldEmail}`);
    console.log(`Subject: ⚠️ Email Change Request`);
    console.log(`\nHi ${username},\n`);
    console.log(`Someone requested to change your email to ${newEmail}.`);
    if (ipAddress) console.log(`Request from IP: ${ipAddress}`);
    console.log(`\nCancel URL: ${cancelUrl}`);
    console.log(`\nThis link expires in 30 minutes.`);
    console.log("=".repeat(80) + "\n");
    return true;
  }

  // Send actual email
  const html = `
    <h2>⚠️ Email Change Request</h2>
    <p>Hi ${username},</p>
    <p>Someone requested to change your email address to <strong>${newEmail}</strong>.</p>
    ${ipAddress ? `<p>Request from IP: ${ipAddress}</p>` : ""}
    <p><strong>If this was you:</strong> Check your new email (${newEmail}) for a verification link.</p>
    <p><strong>If this wasn't you:</strong> Click the button below to cancel this request immediately:</p>
    <a href="${cancelUrl}" style="display: inline-block; padding: 12px 24px; background-color: #DC2626; color: white; text-decoration: none; border-radius: 6px; margin: 16px 0;">Cancel Email Change</a>
    <p>This link expires in 30 minutes.</p>
    <p>If you didn't request this change, we recommend changing your password immediately.</p>
  `;

  return sendEmail(oldEmail, "⚠️ Email Change Request", html, {
    category: "security",
  });
}

/**
 * Send confirmation after email change
 * @param email - Email address (new or old)
 * @param username - User's username
 * @param emailType - 'new' or 'old'
 */
export async function sendEmailChangeConfirmation(
  email: string,
  username: string,
  emailType: "old" | "new",
): Promise<boolean> {
  // In development mode, just log to console
  if (EMAIL_MODE === "development") {
    console.log("\n" + "=".repeat(80));
    console.log(
      `✅ EMAIL CHANGE CONFIRMATION - ${emailType.toUpperCase()} (Development Mode)`,
    );
    console.log("=".repeat(80));
    console.log(`To: ${email}`);
    console.log(`Subject: Email Changed`);
    console.log(`\nHi ${username},\n`);
    if (emailType === "new") {
      console.log(
        `Your email address has been successfully changed to ${email}.`,
      );
      console.log(`You can now log in with your new email address.`);
    } else {
      console.log(`Your email address has been changed.`);
      console.log(
        `This email address is no longer associated with your account.`,
      );
    }
    console.log("=".repeat(80) + "\n");
    return true;
  }

  // Send actual email
  const html =
    emailType === "new"
      ? `
      <h2>✅ Email Changed Successfully</h2>
      <p>Hi ${username},</p>
      <p>Your email address has been successfully changed to <strong>${email}</strong>.</p>
      <p>You can now log in with your new email address.</p>
      <p>All active sessions have been logged out for security.</p>
    `
      : `
      <h2>Email Address Changed</h2>
      <p>Hi ${username},</p>
      <p>Your email address has been changed. This email address is no longer associated with your account.</p>
      <p>If you didn't make this change, please contact support immediately.</p>
    `;

  return sendEmail(email, "Email Changed", html, { category: "security" });
}
