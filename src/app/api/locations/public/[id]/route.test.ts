import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  findLocation: vi.fn(),
  findSave: vi.fn(),
  findAssessment: vi.fn(),
  readAccess: vi.fn(),
  canViewContacts: vi.fn(),
  assessmentsEnabled: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    location: { findUnique: mocks.findLocation },
    userSave: { findFirst: mocks.findSave },
    siteAssessment: { findUnique: mocks.findAssessment },
  },
}));
vi.mock("@/lib/api-middleware", () => ({
  requireAuth: mocks.requireAuth,
  authErrorResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  apiError: (error: string, status = 500, code?: string) =>
    Response.json({ error, code }, { status }),
  apiResponse: (data: unknown) => Response.json(data),
  USER_SUMMARY_SELECT: { id: true, username: true },
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(null),
  RateLimitPresets: { PUBLIC_READ: {} },
}));
vi.mock("@/lib/site-assessment-read", () => ({
  siteAssessmentReadsEnabled: mocks.assessmentsEnabled,
  siteAssessmentSelect: {},
}));
vi.mock("@/lib/location-read-access", () => ({
  locationReadAccess: mocks.readAccess,
}));
vi.mock("@/lib/location-contact-access", () => ({
  canViewSharedLocationContacts: mocks.canViewContacts,
}));
vi.mock("@/lib/storage", () => ({
  getSignedPhotoVariants: vi.fn(() => ({ thumbnail: "/photo.jpg" })),
}));
vi.mock("@vercel/functions", () => ({ metric: vi.fn() }));

import { GET } from "./route";

const request = new NextRequest("https://example.test/api/locations/public/10");
const context = { params: Promise.resolve({ id: "10" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAuth.mockResolvedValue({ authorized: true, user: { id: 2, isAdmin: false } });
  mocks.findLocation.mockResolvedValue({ createdBy: 1 });
  mocks.findSave.mockResolvedValue({
    caption: null,
    personalRating: null,
    tags: [],
    savedAt: new Date("2026-01-01T00:00:00Z"),
    user: { id: 1, username: "owner" },
    location: {
      id: 10,
      createdBy: 1,
      placeId: "place",
      name: "Location",
      address: null,
      city: null,
      state: null,
      lat: 40,
      lng: -74,
      type: null,
      contactPerson: "Private contact",
      contactPhone: "555",
      contacts: [{ name: "Private contact", role: null, email: null, phone: "555", notes: null }],
      photos: [],
    },
  });
  mocks.readAccess.mockResolvedValue({ assessmentIds: new Set([10]), contactIds: new Set() });
  mocks.canViewContacts.mockResolvedValue(false);
  mocks.assessmentsEnabled.mockReturnValue(false);
});

describe("public location lookup", () => {
  it("requires authentication and does not cache the response", async () => {
    mocks.requireAuth.mockResolvedValue({ authorized: false });
    const response = await GET(request, context);
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.findLocation).not.toHaveBeenCalled();
  });

  it("only selects a public creator save on a public creator account", async () => {
    mocks.findSave.mockResolvedValue(null);
    const response = await GET(request, context);
    expect(response.status).toBe(404);
    expect(mocks.findSave).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        locationId: 10,
        userId: 1,
        visibility: "public",
        user: { profileVisibility: "public" },
        location: { createdBy: 1 },
      },
    }));
    expect(mocks.canViewContacts).not.toHaveBeenCalled();
  });

  it("redacts contacts for untrusted viewers", async () => {
    const response = await GET(request, context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      location: { id: 10, contactPerson: null, contactPhone: null, contacts: [] },
    });
    expect(mocks.canViewContacts).toHaveBeenCalledWith(1, { id: 2, isAdmin: false });
  });

  it("returns contacts only when the existing shared-location trust check allows them", async () => {
    mocks.canViewContacts.mockResolvedValue(true);
    const response = await GET(request, context);
    expect(await response.json()).toMatchObject({
      location: { contactPerson: "Private contact", contactPhone: "555", contacts: [{ name: "Private contact" }] },
    });
  });

  it("rejects invalid IDs without a database read", async () => {
    const response = await GET(request, { params: Promise.resolve({ id: "10abc" }) });
    expect(response.status).toBe(400);
    expect(mocks.findLocation).not.toHaveBeenCalled();
  });
});
