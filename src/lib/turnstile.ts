import { z } from "zod";

const siteverifyResponse = z.object({
  success: z.boolean(),
  action: z.string().optional(),
  hostname: z.string().optional(),
  "error-codes": z.array(z.string()).optional(),
});

export async function verifySignupChallenge(
  token: string,
): Promise<"valid" | "invalid" | "unavailable"> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.error("[Turnstile] TURNSTILE_SECRET_KEY is not configured");
    return "unavailable";
  }
  const hostnames = (process.env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);
  const invalidHostname = hostnames.some(
    (hostname) =>
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(
        hostname,
      ) ||
      (process.env.NODE_ENV === "production" &&
        (hostname === "localhost" ||
          hostname.endsWith(".localhost") ||
          hostname.startsWith("127.") ||
          hostname === "0.0.0.0")),
  );
  if (!hostnames.length || invalidHostname) {
    console.error("[Turnstile] TURNSTILE_HOSTNAMES is missing or invalid");
    return "unavailable";
  }
  if (!token.length || token.length > 2048) return "invalid";

  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ secret, response: token }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) {
      console.error("[Turnstile] Siteverify returned status", response.status);
      return "unavailable";
    }

    const parsed = siteverifyResponse.safeParse(await response.json());
    if (!parsed.success) {
      console.error("[Turnstile] Siteverify returned an invalid response");
      return "unavailable";
    }
    if (
      parsed.data["error-codes"]?.some((code) =>
        [
          "missing-input-secret",
          "invalid-input-secret",
          "internal-error",
        ].includes(code),
      )
    ) {
      console.error(
        "[Turnstile] Siteverify reported a configuration or service error",
      );
      return "unavailable";
    }
    return parsed.data.success &&
      parsed.data.action === "signup" &&
      typeof parsed.data.hostname === "string" &&
      hostnames.includes(parsed.data.hostname.toLowerCase())
      ? "valid"
      : "invalid";
  } catch (error) {
    console.error("[Turnstile] Siteverify request failed", error);
    return "unavailable";
  }
}
