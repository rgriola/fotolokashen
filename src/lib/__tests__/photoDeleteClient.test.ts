import { afterEach, describe, expect, it, vi } from "vitest";
import { deletePhotoRecord } from "@/lib/photo-delete-client";

afterEach(() => vi.unstubAllGlobals());

describe("deletePhotoRecord", () => {
  it("reports storage deletion failure instead of treating it as success", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: "Storage deletion failed; retry photo deletion" },
            { status: 503 },
          ),
        ),
    );
    await expect(deletePhotoRecord(7)).rejects.toThrow(
      "Storage deletion failed",
    );
  });

  it("reports the retry time when rate limited", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
        ),
    );
    await expect(deletePhotoRecord(7)).rejects.toThrow(
      "try again in about 1 minute",
    );
  });
});
