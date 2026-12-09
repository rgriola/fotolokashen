import { afterEach, describe, expect, it, vi } from "vitest";
import { saveLocationRequest } from "@/hooks/useSaveLocation";
import type { UploadedPhotoData } from "@/types/photo-cache";

afterEach(() => vi.unstubAllGlobals());

describe("saveLocationRequest", () => {
  it("saves the location and all uploaded photos in one request", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json({ userSave: { id: 1 } }, { status: 201 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const photos: UploadedPhotoData[] = [
      {
        imagekitFileId: "file-1",
        imagekitFilePath: "/photos/file-1.jpg",
        originalFilename: "file.jpg",
        fileSize: 123,
        mimeType: "image/jpeg",
        url: "https://example.com/file.jpg",
        isPrimary: true,
        caption: "Caption",
        cameraMake: "Camera",
      },
    ];

    await saveLocationRequest({
      placeId: "place-1",
      name: "Location",
      lat: 42,
      lng: -71,
      photos,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/locations");
    expect(JSON.parse(options.body)).toMatchObject({
      latitude: 42,
      longitude: -71,
      photos,
    });
  });

  it("surfaces the retry time when saving is rate limited", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
      ),
    );
    await expect(
      saveLocationRequest({ placeId: "p", name: "Location", lat: 1, lng: 2 }),
    ).rejects.toThrow("try again in about 2 minutes");
  });

  it("sends editable location fields without losing zero or false values", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ userSave: { id: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    await saveLocationRequest({
      placeId: "p",
      name: "Location",
      lat: 1,
      lng: 2,
      details: "Description",
      productionNotes: "Notes",
      indoorOutdoor: "both",
      contactPerson: "Contact",
      permitRequired: false,
      permitCost: 0,
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      details: "Description",
      productionNotes: "Notes",
      indoorOutdoor: "both",
      contactPerson: "Contact",
      permitRequired: false,
      permitCost: 0,
    });
  });

  it("explains how to recover when staged photos are no longer available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: "Uploaded photo is invalid",
            code: "INVALID_PHOTO_UPLOAD",
          },
          { status: 400 },
        ),
      ),
    );
    await expect(
      saveLocationRequest({ placeId: "p", name: "Location", lat: 1, lng: 2 }),
    ).rejects.toThrow("Remove and add them again");
  });
});
