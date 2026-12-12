import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifySignupChallenge } from "./turnstile";

describe("signup Turnstile verification", () => {
  beforeEach(() => {
    vi.stubEnv("TURNSTILE_HOSTNAMES", "localhost,fotolokashen.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("accepts a verified signup action", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        action: "signup",
        hostname: "fotolokashen.com",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await verifySignupChallenge("token")).toBe("valid");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ secret: "test-secret", response: "token" }),
      }),
    );
  });

  it.each([
    { success: false, "error-codes": ["timeout-or-duplicate"] },
    { success: true, action: "other" },
    { success: true },
    { success: true, action: "signup" },
    { success: true, action: "signup", hostname: "unapproved.example" },
    {
      success: true,
      action: "signup",
      hostname: "fotolokashen.com.evil.example",
    },
  ])("rejects unsuccessful or wrong-action responses", async (result) => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(result)));
    expect(await verifySignupChallenge("token")).toBe("invalid");
  });

  it("fails closed when the secret or provider is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(await verifySignupChallenge("token")).toBe("unavailable");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await verifySignupChallenge("token")).toBe("unavailable");
  });

  it("reports an invalid provider secret as unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("TURNSTILE_SECRET_KEY", "bad-secret");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          success: false,
          "error-codes": ["invalid-input-secret"],
        }),
      ),
    );
    expect(await verifySignupChallenge("token")).toBe("unavailable");
  });

  it.each(["", "https://fotolokashen.com", "*.fotolokashen.com"])(
    "fails closed with an invalid hostname allowlist: %s",
    async (hostnames) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
      vi.stubEnv("TURNSTILE_HOSTNAMES", hostnames);
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      expect(await verifySignupChallenge("token")).toBe("unavailable");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["localhost", "app.localhost", "127.0.0.1", "0.0.0.0"])(
    "rejects a production allowlist containing %s",
    async (hostname) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
      vi.stubEnv("TURNSTILE_HOSTNAMES", `fotolokashen.com,${hostname}`);
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      expect(await verifySignupChallenge("token")).toBe("unavailable");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["", "x".repeat(2049)])(
    "rejects invalid token lengths",
    async (token) => {
      vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      expect(await verifySignupChallenge(token)).toBe("invalid");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    new Response("unavailable", { status: 503 }),
    Response.json({ unexpected: true }),
    new Response("not JSON", { status: 200 }),
  ])("fails closed on provider response errors", async (response) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    expect(await verifySignupChallenge("token")).toBe("unavailable");
  });
});
