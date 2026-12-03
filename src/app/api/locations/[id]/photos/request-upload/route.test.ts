/** Verifies that retired endpoints cannot issue direct-upload credentials. */
import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { GET } from "@/app/api/imagekit/auth/route";

vi.mock("@/lib/api-middleware", () => ({
  apiError: (message: string, status: number, code: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));

describe("retired direct-upload credential endpoints", () => {
  it.each([
    ["browser authentication", GET],
    ["photo upload request", POST],
  ] as const)("returns 410 for %s", async (_name, handler) => {
    const response = await handler();

    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({
      error:
        "Direct uploads are no longer supported. Update your app and try again.",
      code: "DIRECT_UPLOAD_DISABLED",
    });
  });
});
