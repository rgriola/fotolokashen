import { afterEach, expect, it, vi } from "vitest";
import { deleteLocationRequest } from "@/hooks/useDeleteLocation";

afterEach(() => vi.unstubAllGlobals());

it("surfaces the retry guidance for failed location media deletion", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: "Storage deletion failed; retry location deletion" },
          { status: 503 },
        ),
      ),
  );
  await expect(deleteLocationRequest(7)).rejects.toThrow(
    "Storage deletion failed; retry location deletion",
  );
});
