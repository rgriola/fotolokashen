/**
 * JSON create/edit contract tests with mocked persistence (no database writes).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    location: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    siteAssessment: { updateMany: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    userSave: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    photo: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/api-middleware", async (importOriginal) => ({
  authErrorResponse: (
    await importOriginal<typeof import("@/lib/api-middleware")>()
  ).authErrorResponse,
  requireAuth: vi.fn(),
  withAuth: (handler: unknown) => handler,
  apiResponse: (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status }),
  apiError: (message: string, status = 500, code?: string) =>
    new Response(JSON.stringify({ error: message, code }), { status }),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { LENIENT: {}, SOCIAL: {} },
}));
vi.mock("@/lib/storage", () => ({ attachSignedPhotoUrls: vi.fn() }));
vi.mock("@/lib/location-photo-limit", () => ({
  lockLocationForPhotoWrite: vi.fn(),
  assertLocationPhotoCapacity: vi.fn(),
  LocationPhotoLimitError: class extends Error {},
  LocationDeletionPendingError: class extends Error {},
}));

import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/api-middleware";
import { POST } from "./route";
import { GET, PATCH } from "./[id]/route";

const required = {
  placeId: "place-1",
  name: "Location",
  address: "Address",
  lat: 1,
  lng: 2,
};
const editable = {
  name: "Studio",
  type: "Studio",
  rating: 0,
  productionDate: "2026-12-09",
  productionNotes: "Production notes",
  details: "Location details",
  entryPoint: "Main gate",
  parking: "Garage",
  access: "Ramp",
  indoorOutdoor: "both",
  operatingHours: "9am–5pm",
  contactPerson: "Location manager",
  contactPhone: "+1 (555) 123-4567",
  permitRequired: false,
  permitCost: 0,
  restrictions: "No smoke",
  bestTimeOfDay: "Morning",
};
const nullableText = [
  "type",
  "productionNotes",
  "details",
  "entryPoint",
  "parking",
  "access",
  "operatingHours",
  "contactPerson",
  "contactPhone",
  "restrictions",
  "bestTimeOfDay",
];

function request(method: string, body: unknown) {
  return new NextRequest("https://example.test/api/locations/1", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe.each(["POST", "PATCH"])("%s location fields", (method) => {
  let stored: Record<string, unknown>;
  const send = (fields: unknown) =>
    method === "POST"
      ? POST(
          request(
            method,
            typeof fields === "object" &&
              fields !== null &&
              !Array.isArray(fields)
              ? { ...required, ...fields }
              : fields,
          ),
        )
      : PATCH(request(method, fields), {
          params: Promise.resolve({ id: "1" }),
        });
  const success = method === "POST" ? 201 : 200;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", undefined);
    stored = {
      id: 1,
      createdBy: 1,
      details: "Existing details",
      permitCost: 50,
      permitRequired: true,
    };
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: true,
      user: { id: 1 },
    } as never);
    vi.mocked(prisma.$transaction).mockImplementation(((
      fn: (tx: unknown) => unknown,
    ) => fn(prisma)) as never);
    vi.mocked(prisma.location.findUnique).mockImplementation(
      (async () => stored) as never,
    );
    vi.mocked(prisma.location.create).mockImplementation((async ({
      data,
    }: {
      data: Record<string, unknown>;
    }) => {
      stored = { ...stored, ...data };
      return stored;
    }) as never);
    vi.mocked(prisma.location.update).mockImplementation((async ({
      data,
    }: {
      data: Record<string, unknown>;
    }) => {
      stored = { ...stored, ...data };
      return stored;
    }) as never);
    vi.mocked(prisma.userSave.create).mockResolvedValue({ id: 1 } as never);
    vi.mocked(prisma.userSave.findFirst).mockResolvedValue({ id: 1 } as never);
    vi.mocked(prisma.userSave.update).mockResolvedValue({ id: 1 } as never);
    vi.mocked(prisma.photo.findMany).mockResolvedValue([]);
    vi.mocked(prisma.siteAssessment.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.siteAssessment.findUnique).mockResolvedValue(null);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("blocks writes during maintenance and resumes when disabled", async () => {
    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", "true");
    const response = await send({ parking: "Garage" });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: "LOCATION_WRITE_MAINTENANCE",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(requireAuth).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();

    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", "false");
    expect((await send({ parking: "Garage" })).status).toBe(success);
  });

  it("allows reads during maintenance", async () => {
    vi.stubEnv("LOCATION_WRITE_MAINTENANCE", "true");
    vi.mocked(prisma.userSave.findUnique).mockResolvedValue({
      id: 1,
      userId: 1,
      location: {
        id: 1,
        createdBy: 1,
        contactPerson: null,
        contactPhone: null,
        creator: { email: "creator@example.test" },
        photos: [],
      },
    } as never);

    const response = await GET(
      new NextRequest("https://example.test/api/locations/1"),
      { params: Promise.resolve({ id: "1" }) },
    );
    expect(response.status).toBe(200);
    expect(prisma.userSave.findUnique).toHaveBeenCalled();
  });

  it("persists every editable field, preserving false and zero", async () => {
    expect((await send({ ...editable, tags: ["studio"] })).status).toBe(
      success,
    );
    expect(stored).toMatchObject({
      ...editable,
      productionDate: new Date("2026-12-09"),
    });

    const write =
      method === "POST" ? prisma.userSave.create : prisma.userSave.update;
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tags: ["studio"] }),
      }),
    );
  });

  it("writes assessment and legacy fields together", async () => {
    expect(
      (
        await send({
          parking: "Garage",
          siteAssessment: { lighting: "Soft", parking: "Garage" },
        })
      ).status,
    ).toBe(success);
    expect(stored.parking).toBe("Garage");
    expect(prisma.siteAssessment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          locationId: 1,
          parking: "Garage",
          lighting: "Soft",
        }),
      }),
    );
  });

  it("rejects conflicting assessment and legacy values", async () => {
    const response = await send({
      parking: "Garage",
      siteAssessment: { parking: "Street" },
    });

    expect(response.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects assessment writes while the feature is disabled", async () => {
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
    expect((await send({ siteAssessment: { lighting: "Morning" } })).status).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { siteAssessment: null },
    { siteAssessment: { lighting: "x".repeat(2001) } },
    { siteAssessment: { parking: "x".repeat(201) } },
    { siteAssessment: { unknown: "value" } },
  ])("rejects invalid assessment input", async (input) => {
    expect((await send(input)).status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-12-31", "2026-12-31T00:00:00.000Z"],
    ["2026-12-31T23:30:00-05:00", "2026-12-31T00:00:00.000Z"],
    ["2027-01-01T00:30:00+14:00", "2027-01-01T00:00:00.000Z"],
    ["2026-03-08T02:30:00", "2026-03-08T00:00:00.000Z"],
  ])(
    "preserves the production calendar date in %s",
    async (input, expected) => {
      expect((await send({ productionDate: input })).status).toBe(success);
      expect(stored.productionDate).toEqual(new Date(expected));
    },
  );

  it.each(["productionNotes", "details"])(
    "accepts 2000 %s characters without truncation",
    async (field) => {
      const value = "x".repeat(2000);
      expect((await send({ [field]: value })).status).toBe(success);
      expect(stored[field]).toBe(value);
    },
  );

  it.each([
    ["productionNotes", "x".repeat(2001)],
    ["details", "x".repeat(2001)],
    ["operatingHours", "x".repeat(501)],
    ["contactPerson", "x".repeat(101)],
    ["contactPhone", "x".repeat(51)],
    ["restrictions", "x".repeat(2001)],
    ["bestTimeOfDay", "x".repeat(101)],
    ["productionNotes", 123],
    ["details", []],
    ["contactPerson", {}],
    ["contactPhone", 123],
    ["operatingHours", false],
    ["restrictions", []],
    ["bestTimeOfDay", {}],
    ["indoorOutdoor", "inside"],
    ["permitRequired", "false"],
    ["permitRequired", null],
    ["permitCost", -1],
    ["permitCost", "0"],
    ["productionDate", "2026-02-30"],
    ["productionDate", "2026-02-30T12:00:00Z"],
    ["productionDate", "not-a-date"],
    ["productionDate", 123],
    ["rating", 6],
    ["rating", "3"],
    ["name", ""],
    ["name", "x".repeat(51)],
    ["type", {}],
    ["tags", "studio"],
    ["tags", [1]],
    ["tags", ["x".repeat(26)]],
  ])("rejects invalid %s before writing", async (field, value) => {
    const response = await send({ [field]: value });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("accepts clearing nullable fields without touching omitted fields", async () => {
    expect(
      (
        await send({
          ...Object.fromEntries(nullableText.map((key) => [key, ""])),
          productionDate: "",
          indoorOutdoor: "",
          permitCost: null,
          tags: [],
        })
      ).status,
    ).toBe(success);
    expect(stored).toMatchObject({
      ...Object.fromEntries(nullableText.map((key) => [key, null])),
      productionDate: null,
      indoorOutdoor: null,
      permitCost: null,
      permitRequired: true,
    });
  });

  it("does not overwrite omitted details", async () => {
    expect((await send({ productionNotes: "New notes" })).status).toBe(success);
    expect(stored.details).toBe("Existing details");
    expect(stored.permitCost).toBe(50);
  });

  it("clears an existing production date with null and preserves it when omitted", async () => {
    stored.productionDate = new Date("2026-12-09");
    expect((await send({ productionNotes: "Keep the date" })).status).toBe(
      success,
    );
    expect(stored.productionDate).toEqual(new Date("2026-12-09"));
    expect((await send({ productionDate: null })).status).toBe(success);
    expect(stored.productionDate).toBeNull();
  });

  it.each([
    ["operatingHours", 500],
    ["contactPerson", 100],
    ["contactPhone", 50],
    ["restrictions", 2000],
    ["bestTimeOfDay", 100],
  ])("accepts the documented %s boundary", async (field, max) => {
    const value = "x".repeat(max);
    expect((await send({ [field]: value })).status).toBe(success);
    expect(stored[field]).toBe(value);
  });

  it("sanitizes new free text fields", async () => {
    expect(
      (
        await send({
          contactPerson: "<b>Manager</b>",
          restrictions: "<i>No smoking</i>",
        })
      ).status,
    ).toBe(success);
    expect(stored).toMatchObject({
      contactPerson: "Manager",
      restrictions: "No smoking",
    });
  });

  it.each([null, [], "invalid"])("rejects non-object JSON %s", async (body) => {
    expect((await send(body)).status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without writing", async () => {
    const invalid = new NextRequest("https://example.test/api/locations/1", {
      method,
      headers: { "content-type": "application/json" },
      body: "{",
    });
    const response =
      method === "POST"
        ? await POST(invalid)
        : await PATCH(invalid, { params: Promise.resolve({ id: "1" }) });
    expect(response.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ authorized: false } as never);
    expect((await send(editable)).status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("preserves a legal-acceptance rejection without writing location data", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      authorized: false,
      status: 403,
      code: "TERMS_ACCEPTANCE_REQUIRED",
      error: "Accept the current terms to continue.",
    });
    const response = await send(editable);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "TERMS_ACCEPTANCE_REQUIRED",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  if (method === "PATCH") {
    it("does not allow another user to edit contacts or metadata", async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        authorized: true,
        user: { id: 2 },
      } as never);
      expect((await send(editable)).status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  }
});
