/** Verifies scheduled cleanup is authenticated and operational failures surface. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { processExpiredStagedPhotos } from "@/lib/staged-photo-uploads";

vi.mock("@/lib/staged-photo-uploads", () => ({
  processExpiredStagedPhotos: vi.fn(),
}));
vi.mock("@/lib/api-middleware", () => ({
  apiResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status }),
  apiError: (message: string, status = 500) =>
    new Response(JSON.stringify({ error: message }), { status }),
}));

function request(secret?: string) {
  return new NextRequest("https://example.test/api/cron/staged-photo-cleanup", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}
const clean = {
  deleted: 1,
  protected: 0,
  failed: 0,
  unresolved: 0,
  remaining: 0,
};

describe("staged photo cron", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", "test-secret");
    vi.mocked(processExpiredStagedPhotos).mockResolvedValue(clean);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails closed when the cron secret is missing", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(request())).status).toBe(503);
    expect(processExpiredStagedPhotos).not.toHaveBeenCalled();
  });

  it("rejects an unauthenticated invocation", async () => {
    expect((await GET(request("wrong"))).status).toBe(401);
    expect(processExpiredStagedPhotos).not.toHaveBeenCalled();
  });

  it("returns successful cleanup counts", async () => {
    const response = await GET(request("test-secret"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(clean);
  });

  it.each(["failed", "unresolved", "remaining"] as const)(
    "returns 503 when %s needs attention",
    async (field) => {
      vi.mocked(processExpiredStagedPhotos).mockResolvedValue({
        ...clean,
        [field]: 1,
      });
      expect((await GET(request("test-secret"))).status).toBe(503);
    },
  );

  it("surfaces worker/database errors", async () => {
    vi.mocked(processExpiredStagedPhotos).mockRejectedValue(
      new Error("Database unavailable"),
    );
    expect((await GET(request("test-secret"))).status).toBe(503);
  });
});
