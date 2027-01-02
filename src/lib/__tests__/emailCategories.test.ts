import { describe, it, expect, vi, afterAll, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// ── Module mocks ──────────────────────────────────────────────────────────────

const appUrl = vi.hoisted(() => {
  const url = "https://fotolokashen.com";
  vi.stubEnv("NEXT_PUBLIC_APP_URL", url);
  vi.stubEnv("EMAIL_REPLY_TO", "support@fotolokashen.com");
  return url;
});

// Isolate this suite from real env validation / ambient .env state.
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: appUrl,
    EMAIL_MODE: "production",
    EMAIL_API_KEY: "test-key",
    EMAIL_FROM_NAME: "Test Sender",
    EMAIL_FROM_ADDRESS: "noreply@mail.fotolokashen.com",
    EMAIL_REPLY_TO: "support@fotolokashen.com",
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    emailSuppression: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    emailLog: { create: vi.fn() },
  },
}));

vi.mock("resend", () => {
  const send = vi.fn();
  return {
    Resend: vi.fn().mockImplementation(function (this: unknown) {
      return { emails: { send } };
    }),
  };
});

// ── Imports after mocks ───────────────────────────────────────────────────────

import {
  sendEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { Resend } from "resend";

const emailSuppressionFindUnique = vi.mocked(
  prisma.emailSuppression.findUnique,
);
const userFindUnique = vi.mocked(prisma.user.findUnique);
const emailLogCreate = vi.mocked(prisma.emailLog.create);
// The mocked Resend constructor always returns the same `emails.send` mock instance.
const resendSend = vi.mocked(new Resend("test-key").emails.send);

afterAll(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.clearAllMocks();
  emailSuppressionFindUnique.mockResolvedValue(null as never);
  userFindUnique.mockResolvedValue(null as never);
  emailLogCreate.mockResolvedValue({} as never);
  resendSend.mockResolvedValue({
    data: { id: "test-message-id" },
    error: null,
  } as never);
});

describe("sendEmail — suppression enforcement", () => {
  it("passes a stable notification event key to the provider", async () => {
    await sendEmail("user@example.test", "Subject", "<p>Notification</p>", {
      category: "notification",
      idempotencyKey: "follow-request/10",
    });
    expect(resendSend).toHaveBeenCalledWith(expect.any(Object), {
      idempotencyKey: "follow-request/10",
    });
  });
  it("blocks a security email when the address has a hard bounce", async () => {
    emailSuppressionFindUnique.mockResolvedValue({
      reason: "hard_bounce",
    } as never);

    const result = await sendEmail("dead@example.com", "Subject", "<p>hi</p>", {
      category: "security",
    });

    expect(result).toBe(false);
    expect(resendSend).not.toHaveBeenCalled();
    expect(emailLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "suppressed",
          errorMessage: expect.stringContaining("reason=hard_bounce"),
        }),
      }),
    );
  });

  it("does not block a security email on a complaint", async () => {
    emailSuppressionFindUnique.mockResolvedValue({
      reason: "complaint",
    } as never);

    const result = await sendEmail(
      "complainer@example.com",
      "Subject",
      "<p>hi</p>",
      {
        category: "security",
      },
    );

    expect(result).toBe(true);
    expect(resendSend).toHaveBeenCalledTimes(1);
  });

  it("blocks a transactional email on a complaint", async () => {
    emailSuppressionFindUnique.mockResolvedValue({
      reason: "complaint",
    } as never);

    const result = await sendEmail(
      "complainer@example.com",
      "Subject",
      "<p>hi</p>",
      {
        category: "transactional",
      },
    );

    expect(result).toBe(false);
    expect(resendSend).not.toHaveBeenCalled();
  });

  it("blocks notification mail when the user disabled email notifications", async () => {
    userFindUnique.mockResolvedValue({ emailNotifications: false } as never);

    const result = await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "notification",
    });

    expect(result).toBe(false);
    expect(resendSend).not.toHaveBeenCalled();
    expect(emailLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "suppressed",
          errorMessage: expect.stringContaining("reason=user_preference"),
        }),
      }),
    );
  });

  it("does not block transactional mail when the user disabled email notifications", async () => {
    userFindUnique.mockResolvedValue({ emailNotifications: false } as never);

    const result = await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "transactional",
    });

    expect(result).toBe(true);
    expect(resendSend).toHaveBeenCalledTimes(1);
  });

  it("does not block security mail when the user disabled email notifications", async () => {
    userFindUnique.mockResolvedValue({ emailNotifications: false } as never);

    const result = await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "security",
    });

    expect(result).toBe(true);
    expect(resendSend).toHaveBeenCalledTimes(1);
  });

  it("does not look up the user for non-notification categories", async () => {
    await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "security",
    });

    expect(userFindUnique).not.toHaveBeenCalled();
  });
});

describe("sendEmail — source-level guard on security wrappers", () => {
  const SECURITY_WRAPPERS = [
    "sendVerificationEmail",
    "sendPasswordResetEmail",
    "sendPasswordChangedEmail",
    "sendAccountDeletionEmail",
    "sendEmailChangeVerification",
    "sendEmailChangeAlert",
    "sendEmailChangeConfirmation",
  ];

  const source = readFileSync(join(process.cwd(), "src/lib/email.ts"), "utf-8");

  it.each(SECURITY_WRAPPERS)(
    '%s passes category: "security" to sendEmail()',
    (name) => {
      const start = source.indexOf(`export async function ${name}`);
      expect(start, `${name} not found in src/lib/email.ts`).toBeGreaterThan(
        -1,
      );

      const nextFnStart = source.indexOf("\nexport async function", start + 1);
      const body =
        nextFnStart === -1
          ? source.slice(start)
          : source.slice(start, nextFnStart);

      expect(body).toMatch(/category:\s*"security"/);
    },
  );
});

describe("sendEmail — deliverability headers", () => {
  it("does not set List-Unsubscribe or List-Unsubscribe-Post headers", async () => {
    await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "transactional",
    });

    expect(resendSend).toHaveBeenCalledTimes(1);
    const sendArgs = resendSend.mock.calls[0][0] as {
      headers: Record<string, string>;
    };
    expect(sendArgs.headers).not.toHaveProperty("List-Unsubscribe");
    expect(sendArgs.headers).not.toHaveProperty("List-Unsubscribe-Post");
  });

  it("still passes through caller-supplied extra headers", async () => {
    await sendEmail("user@example.com", "Subject", "<p>hi</p>", {
      category: "transactional",
      headers: { "X-Custom-Header": "custom-value" },
    });

    expect(resendSend).toHaveBeenCalledTimes(1);
    const sendArgs = resendSend.mock.calls[0][0] as {
      headers: Record<string, string>;
    };
    expect(sendArgs.headers).toMatchObject({
      "X-Custom-Header": "custom-value",
    });
  });
});

describe("sendEmail — preview text", () => {
  it("inserts escaped preview text after the opening body tag without changing the HTML", async () => {
    const opening = 'İ<!DOCTYPE html><HTML><BODY class="example">';
    const content = "<p>Hello</p></BODY></HTML>";
    await sendEmail("user@example.com", "Subject", opening + content, {
      category: "transactional",
      text: "Plain text",
      previewText: `$& <"'>`,
    });

    const [{ html }] = resendSend.mock.calls[0];
    expect(html?.startsWith(`${opening}<div style="display:none`)).toBe(true);
    expect(html).toContain("$&amp; &lt;&quot;&#39;&gt;</div>");
    expect(html?.endsWith(content)).toBe(true);
  });

  it("does not interpret replacement patterns in preview text", async () => {
    await sendEmail("user@example.com", "Subject", "<body>Content</body>", {
      category: "transactional",
      text: "Plain text",
      previewText: "$&",
    });

    expect(resendSend.mock.calls[0][0].html).toContain(
      "$&amp;</div>Content</body>",
    );
  });

  it.each([
    ["absent", "<p>Hello</p>"],
    ["incomplete and repeated", "<body=".repeat(10_000)],
  ])(
    "prepends the preview when a body tag is %s",
    async (_description, html) => {
      await sendEmail("user@example.com", "Subject", html, {
        category: "transactional",
        text: "Plain text",
        previewText: "Preview",
      });

      const [{ html: sentHtml }] = resendSend.mock.calls[0];
      expect(sentHtml?.startsWith('<div style="display:none')).toBe(true);
      expect(sentHtml?.endsWith(`Preview</div>${html}`)).toBe(true);
    },
  );

  it("leaves HTML unchanged when preview text is blank", async () => {
    const html = "<html><body>Content</body></html>";
    await sendEmail("user@example.com", "Subject", html, {
      category: "transactional",
      text: "Plain text",
      previewText: "  ",
    });

    expect(resendSend.mock.calls[0][0].html).toBe(html);
  });
});

describe("sendEmail — plain-text fallback", () => {
  it("omits style and script content and preserves nested link text and URLs", async () => {
    await sendEmail(
      "user@example.com",
      "Subject",
      `<style>hidden-css { color: red }</style >
       <script>hidden-script()</script >
       <p>Readable &amp; clear</p>
       <p><a href='https://example.test/path?x=1&amp;y=2'>Open <strong>details</strong></a></p>`,
      { category: "transactional" },
    );

    const [{ text }] = resendSend.mock.calls[0];
    expect(text).toContain("Readable & clear");
    expect(text).toContain("Open details (https://example.test/path?x=1&y=2)");
    expect(text).not.toContain("hidden-css");
    expect(text).not.toContain("hidden-script");
  });

  it("decodes entities once without turning escaped text into markup", async () => {
    await sendEmail(
      "user@example.com",
      "Subject",
      "<p>Example: &amp;lt;style&amp;gt;</p>",
      { category: "transactional" },
    );

    const [{ text }] = resendSend.mock.calls[0];
    expect(text).toBe("Example: &lt;style&gt;");
  });

  it("keeps explicitly supplied plain text unchanged", async () => {
    await sendEmail("user@example.com", "Subject", "<p>HTML</p>", {
      category: "transactional",
      text: "Custom plain text",
    });

    const [{ text }] = resendSend.mock.calls[0];
    expect(text).toBe("Custom plain text");
  });
});

describe("customer email links", () => {
  const recipient = "user@example.com";
  it.each([
    {
      template: "verification",
      send: () =>
        sendVerificationEmail(recipient, "sample-token", "user", "ios"),
      path: "/verify-email?token=sample-token&platform=ios",
    },
    {
      template: "welcome",
      send: () => sendWelcomeEmail(recipient, "user"),
      path: "/locations",
    },
    {
      template: "password reset",
      send: () =>
        sendPasswordResetEmail(recipient, "sample-token", "user", "ios"),
      path: "/reset-password?token=sample-token&platform=ios",
    },
  ])("keeps $template web URLs on Fotolokashen", async ({ send, path }) => {
    expect(await send()).toBe(true);
    expect(resendSend).toHaveBeenCalledTimes(1);
    const [{ html, text }] = resendSend.mock.calls[0];

    expect(html).toContain(`href="${appUrl}${path}"`);
    expect(html).toContain(`href="${appUrl}/privacy-policy"`);
    expect(text).toContain(`${appUrl}${path}`);
    for (const body of [html, text]) {
      const urls = body?.match(/https?:\/\/[^\s"'<>)]*/gi) ?? [];
      for (const url of urls) {
        expect(new URL(url).origin, url).toBe(appUrl);
      }
    }
  });
});
