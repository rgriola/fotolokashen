import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-middleware", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-middleware")>()),
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/share-links", () => ({ resolveShareLink: vi.fn() }));

import { requireAuth } from "@/lib/api-middleware";
import { resolveShareLink } from "@/lib/share-links";
import { GET } from "./route";

const request = new NextRequest("https://example.test/api/share/token");
const context = { params: Promise.resolve({ token: "token" }) };

beforeEach(() => vi.resetAllMocks());

describe("share API authentication", () => {
  it.each([
    { status: 503, error: "Could not verify session" },
    { status: 403, error: "Terms acceptance required" },
  ])(
    "returns $status rather than silently treating authentication failure as anonymous",
    async ({ status, error }) => {
      vi.mocked(requireAuth).mockResolvedValue({
        authorized: false,
        status,
        error,
      });
      const response = await GET(request, context);
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(resolveShareLink).not.toHaveBeenCalled();
    },
  );
});
