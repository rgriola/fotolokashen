import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteFromImageKit,
  deleteImageKitFolder,
  requestStoragePurge,
  getStoragePurgeStatus,
  uploadToImageKit,
} from "@/lib/storage";

describe("ImageKit storage operations", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", Object.assign(fetchMock, { Response }));
    vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "test-public-key");
    vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "test-private-key");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  for (const [label, remove] of [
    ["file", deleteFromImageKit],
    ["folder", deleteImageKitFolder],
  ] as const) {
    it(`${label}: accepts an already-deleted resource using the SDK HTTP status`, async () => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ message: "Not found" }, { status: 404 }),
      );
      expect(await remove("test-resource")).toEqual({ success: true });
    });

    it.each([401, 403, 429, 500])(
      `${label}: preserves failure for HTTP %s`,
      async (statusCode) => {
        fetchMock.mockResolvedValueOnce(
          Response.json({ message: "Storage failure" }, { status: statusCode }),
        );
        expect((await remove("test-resource")).success).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      },
    );

    it(`${label}: does not infer not-found from error text`, async () => {
      fetchMock.mockRejectedValueOnce(new Error("404 not found"));
      expect((await remove("test-resource")).success).toBe(false);
    });
  }

  it("returns an invalidation request ID, not premature completion", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ requestId: "purge-id" }, { status: 201 }),
    );
    expect(await requestStoragePurge("https://example.com/user/*")).toBe(
      "purge-id",
    );
  });

  it("rejects a purge response without a request ID", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ requestId: "" }, { status: 201 }),
    );
    await expect(
      requestStoragePurge("https://example.com/user/*"),
    ).rejects.toThrow("missing a request ID");
  });

  for (const [status, expected] of [
    ["Pending", "pending"],
    ["Completed", "completed"],
  ] as const) {
    it(`preserves ${status} invalidation status`, async () => {
      fetchMock.mockResolvedValueOnce(Response.json({ status }));
      expect(await getStoragePurgeStatus("purge-id")).toBe(expected);
    });
  }

  it("uploads buffer contents with the existing folder and tag options", async () => {
    const uploaded = {
      fileId: "uploaded-file",
      filePath: "/development/users/1/photos/photo.jpg",
      url: "https://example.com/photo.jpg",
      width: 400,
      height: 300,
    };
    fetchMock.mockResolvedValueOnce(Response.json(uploaded));

    await expect(
      uploadToImageKit({
        file: Buffer.from("photo bytes"),
        fileName: "photo.jpg",
        folder: "/development/users/1/photos",
        tags: ["location"],
      }),
    ).resolves.toMatchObject({ success: true, ...uploaded });

    const [input, init] = fetchMock.mock.calls[0];
    const request = new Request(input, init);
    const form = await request.formData();
    expect(form.get("file")).toBe(
      Buffer.from("photo bytes").toString("base64"),
    );
    expect(form.get("folder")).toBe("/development/users/1/photos");
    expect(form.get("tags")).toBe("location");
    expect(form.get("useUniqueFileName")).toBe("true");
    expect(request.headers.get("authorization")).toMatch(/^Basic /);
  });

  it("does not report success for an incomplete SDK upload response", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ fileId: "missing-path" }));

    await expect(
      uploadToImageKit({
        file: Buffer.from("photo"),
        fileName: "photo.jpg",
      }),
    ).resolves.toEqual({
      success: false,
      error: "Storage returned an incomplete upload response",
    });
  });
});
