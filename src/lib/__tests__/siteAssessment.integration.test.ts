import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = process.env.SITE_ASSESSMENT_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("site assessment (isolated PostgreSQL)", () => {
  let db: PrismaClient;
  let userId: number | undefined;
  let actorId: number | undefined;
  let actorIsAdmin = false;
  let viewerId: number | undefined;
  let createLocation: typeof import("@/app/api/locations/route").POST;
  let updateLocation: typeof import("@/app/api/locations/[id]/route").PATCH;
  let getLocation: typeof import("@/app/api/locations/[id]/route").GET;
  let listLocations: typeof import("@/app/api/locations/route").GET;
  let friendsLocations: typeof import("@/app/api/v1/locations/friends/route").GET;
  let publicLocations: typeof import("@/app/api/v1/locations/public/route").GET;
  let getLocationGroup: typeof import("@/app/api/location-groups/[id]/route").GET;
  let updateLocationGroup: typeof import("@/app/api/location-groups/[id]/route").PATCH;
  let listLocationGroups: typeof import("@/app/api/location-groups/route").GET;
  let shareLinks: typeof import("@/lib/share-links");

  beforeAll(async () => {
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
    vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
    const url = new URL(databaseUrl!);
    if (
      url.hostname !== "127.0.0.1" ||
      url.pathname !== "/fotolokashen_site_assessment_test"
    ) {
      throw new Error(
        "Site assessment tests require a disposable loopback database",
      );
    }

    db = new PrismaClient({ datasourceUrl: databaseUrl });
    const suffix = randomUUID();
    const user = await db.user.create({
      data: {
        email: `${suffix}@example.test`,
        username: suffix.slice(0, 30),
        passwordHash: "test-only-hash",
      },
    });
    userId = user.id;
    const viewer = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    viewerId = viewer.id;
    actorId = user.id;
    vi.doMock("@/lib/prisma", () => ({ default: db }));
    vi.doMock("@/lib/api-middleware", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/api-middleware")>()),
      requireAuth: async () => ({
        authorized: true,
        user: { id: actorId, isAdmin: actorIsAdmin },
      }),
      withAuth:
        (
          handler: (
            request: NextRequest,
            user: { id: number | undefined; isAdmin: boolean },
            context: { params: Promise<{ id: string }> },
          ) => unknown,
        ) =>
        (request: NextRequest, context: { params: Promise<{ id: string }> }) =>
          handler(request, { id: actorId, isAdmin: actorIsAdmin }, context),
    }));
    vi.doMock("@/lib/rate-limit", () => ({
      enforceRateLimit: async () => null,
      RateLimitPresets: {
        LENIENT: {},
        SOCIAL: {},
        PHOTO_ASSOCIATION: {},
        PUBLIC_READ: {},
      },
    }));
    ({ POST: createLocation, GET: listLocations } =
      await import("@/app/api/locations/route"));
    ({ PATCH: updateLocation, GET: getLocation } =
      await import("@/app/api/locations/[id]/route"));
    ({ GET: friendsLocations } =
      await import("@/app/api/v1/locations/friends/route"));
    ({ GET: publicLocations } =
      await import("@/app/api/v1/locations/public/route"));
    ({ GET: getLocationGroup, PATCH: updateLocationGroup } =
      await import("@/app/api/location-groups/[id]/route"));
    ({ GET: listLocationGroups } =
      await import("@/app/api/location-groups/route"));
    shareLinks = await import("@/lib/share-links");
  });

  afterAll(async () => {
    try {
      if (userId !== undefined) {
        await db.user.delete({ where: { id: userId } });
      }
      if (viewerId !== undefined) {
        await db.user.delete({ where: { id: viewerId } });
      }
    } finally {
      await db?.$disconnect();
      vi.doUnmock("@/lib/prisma");
      vi.doUnmock("@/lib/api-middleware");
      vi.doUnmock("@/lib/rate-limit");
      vi.unstubAllEnvs();
    }
  });

  it("stores pending follow requests separately from approved follows", async () => {
    const requester = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const recipient = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });

    try {
      const existingFollow = await db.userFollow.create({
        data: { followerId: recipient.id, followingId: requester.id },
      });
      const pending = await db.followRequest.create({
        data: { requesterId: requester.id, recipientId: recipient.id },
      });
      expect(pending.createdAt).toBeInstanceOf(Date);
      expect(
        await db.userFollow.findUnique({
          where: {
            followerId_followingId: {
              followerId: requester.id,
              followingId: recipient.id,
            },
          },
        }),
      ).toBeNull();
      expect(
        await db.userFollow.findUnique({ where: { id: existingFollow.id } }),
      ).not.toBeNull();
      await expect(
        db.followRequest.create({
          data: { requesterId: requester.id, recipientId: recipient.id },
        }),
      ).rejects.toMatchObject({ code: "P2002" });
      await expect(
        db.followRequest.create({
          data: { requesterId: requester.id, recipientId: requester.id },
        }),
      ).rejects.toThrow(/follow_requests_distinct_users_check/);

      const reversePending = await db.followRequest.create({
        data: { requesterId: recipient.id, recipientId: requester.id },
      });
      await db.user.delete({ where: { id: requester.id } });
      for (const id of [pending.id, reversePending.id]) {
        expect(await db.followRequest.findUnique({ where: { id } })).toBeNull();
      }
    } finally {
      await db.user.deleteMany({
        where: { id: { in: [requester.id, recipient.id] } },
      });
    }
  });

  it("prepares approved-follower assessment and contact access without changing the legacy policy", async () => {
    const owner = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const viewer = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });

    try {
      const makeLocation = (name: string) =>
        db.location.create({
          data: {
            name,
            placeId: randomUUID(),
            lat: 1,
            lng: 2,
            createdBy: owner.id,
          },
        });
      const [publicLocation, friendsLocation, privateLocation, missingSave] =
        await Promise.all([
          makeLocation("Policy public"),
          makeLocation("Policy followers"),
          makeLocation("Policy private"),
          makeLocation("Policy missing save"),
        ]);
      await db.userSave.createMany({
        data: [
          {
            userId: owner.id,
            locationId: publicLocation.id,
            visibility: "public",
          },
          {
            userId: owner.id,
            locationId: friendsLocation.id,
            visibility: "following",
          },
          {
            userId: owner.id,
            locationId: privateLocation.id,
            visibility: "private",
          },
          {
            userId: viewer.id,
            locationId: privateLocation.id,
            visibility: "public",
          },
          {
            userId: viewer.id,
            locationId: missingSave.id,
            visibility: "public",
          },
        ],
      });
      const locations = [
        publicLocation,
        friendsLocation,
        privateLocation,
        missingSave,
      ];
      const { locationReadAccess } = await import("@/lib/location-read-access");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      const actor = { id: viewer.id, isAdmin: false };
      const assertAccess = async (
        assessments: number[],
        contacts: number[],
      ) => {
        const access = await locationReadAccess(locations, actor);
        expect([...access.assessmentIds].sort()).toEqual(
          [...assessments].sort(),
        );
        expect([...access.contactIds].sort()).toEqual([...contacts].sort());
      };

      await db.followRequest.create({
        data: { requesterId: viewer.id, recipientId: owner.id },
      });
      await assertAccess([publicLocation.id], []);
      await db.userFollow.create({
        data: { followerId: owner.id, followingId: viewer.id },
      });
      await assertAccess([publicLocation.id], []);
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      const legacy = await locationReadAccess(locations, actor);
      expect(legacy.assessmentIds.has(friendsLocation.id)).toBe(true);
      expect(legacy.contactIds.has(publicLocation.id)).toBe(true);
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");

      await db.followRequest.deleteMany({
        where: { requesterId: viewer.id, recipientId: owner.id },
      });
      await db.userFollow.create({
        data: { followerId: viewer.id, followingId: owner.id },
      });
      await assertAccess(
        [publicLocation.id, friendsLocation.id],
        [publicLocation.id, friendsLocation.id],
      );
      await db.userFollow.deleteMany({
        where: { followerId: viewer.id, followingId: owner.id },
      });
      await assertAccess([publicLocation.id], []);

      const allIds = locations.map((location) => location.id).sort();
      for (const privileged of [
        { id: owner.id, isAdmin: false },
        { id: viewer.id, isAdmin: true },
      ]) {
        const access = await locationReadAccess(locations, privileged);
        expect([...access.assessmentIds].sort()).toEqual(allIds);
        expect([...access.contactIds].sort()).toEqual(allIds);
      }
    } finally {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      await db.user.deleteMany({
        where: { id: { in: [owner.id, viewer.id] } },
      });
    }
  });

  it("supports an optional assessment without changing legacy fields", async () => {
    const location = await db.location.create({
      data: {
        name: "Assessment test",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        details: "Existing details",
        parking: "Existing parking",
      },
      include: { siteAssessment: true },
    });
    expect(location.siteAssessment).toBeNull();

    const assessment = await db.siteAssessment.create({
      data: {
        locationId: location.id,
        lighting: "Morning light",
        power: "Generator needed",
        parking: "Parking description",
      },
    });
    expect(assessment).toMatchObject({
      lighting: "Morning light",
      power: "Generator needed",
      parking: "Parking description",
      facilities: null,
      camera: null,
      lodging: null,
      access: null,
      entryPoint: null,
      operatingHours: null,
    });
    expect(assessment.createdAt).toBeInstanceOf(Date);
    expect(assessment.updatedAt).toBeInstanceOf(Date);

    const unchangedLocation = await db.location.findUniqueOrThrow({
      where: { id: location.id },
    });
    expect(unchangedLocation.details).toBe("Existing details");
    expect(unchangedLocation.parking).toBe("Existing parking");

    await expect(
      db.siteAssessment.create({ data: { locationId: location.id } }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      db.siteAssessment.create({ data: { locationId: 2147483647 } }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("retains assessments when saves are removed and cascades on location deletion", async () => {
    const location = await db.location.create({
      data: {
        name: "Cascade test",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        siteAssessment: { create: { lodging: "Nearby hotel" } },
        savedBy: { create: { userId: userId! } },
      },
      include: { siteAssessment: true, savedBy: true },
    });

    await db.userSave.delete({ where: { id: location.savedBy[0].id } });
    await expect(
      db.siteAssessment.findUnique({ where: { locationId: location.id } }),
    ).resolves.not.toBeNull();

    await db.location.delete({ where: { id: location.id } });
    await expect(
      db.siteAssessment.findUnique({ where: { locationId: location.id } }),
    ).resolves.toBeNull();
  });

  it("rejects stale or invalid visibility policies before writing combined assessment edits", async () => {
    const location = await db.location.create({
      data: {
        name: "Policy guarded assessment",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        parking: "Original parking",
        siteAssessment: { create: { lighting: "Original lighting", parking: "Original parking" } },
        savedBy: { create: { userId: userId!, visibility: "private" } },
      },
      include: { savedBy: true },
    });
    const save = location.savedBy[0];
    const update = (policy: unknown, version = 0) =>
      updateLocation(
        new NextRequest(`https://example.test/api/locations/${location.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            visibility: "public",
            expectedUserSaveId: save.id,
            expectedVisibilityVersion: version,
            ...(policy !== undefined ? { expectedVisibilityPolicy: policy } : {}),
            parking: "Updated parking",
            siteAssessment: { lighting: "Updated lighting" },
          }),
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
    try {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
      const stale = await update("approved_followers");
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: "VISIBILITY_POLICY_CHANGED" });
      for (const invalid of ["unknown", null]) {
        const response = await update(invalid);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: "INVALID_VISIBILITY_POLICY" });
      }
      const unchanged = await db.location.findUniqueOrThrow({
        where: { id: location.id },
        include: { siteAssessment: true, savedBy: true },
      });
      expect(unchanged).toMatchObject({
        parking: "Original parking",
        siteAssessment: { lighting: "Original lighting", parking: "Original parking" },
        savedBy: [{ visibility: "private", visibilityVersion: 0 }],
      });
      expect((await update("people_i_follow")).status).toBe(200);
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      expect((await update("people_i_follow", 1)).status).toBe(409);
      expect((await update("followers", 1)).status).toBe(200);
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
      expect((await update("followers", 2)).status).toBe(409);
      expect((await update("approved_followers", 2)).status).toBe(200);
      expect((await update(undefined, 3)).status).toBe(200);
      const updated = await db.location.findUniqueOrThrow({
        where: { id: location.id },
        include: { siteAssessment: true, savedBy: true },
      });
      expect(updated).toMatchObject({
        parking: "Updated parking",
        siteAssessment: { lighting: "Updated lighting", parking: "Updated parking" },
        savedBy: [{ visibility: "public", visibilityVersion: 4 }],
      });
    } finally {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
      await db.location.delete({ where: { id: location.id } });
    }
  });

  it("bridges legacy and assessment writes atomically, including clears and conflicts", async () => {
    const request = (method: string, body: object) =>
      new NextRequest("https://example.test/api/locations/1", {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    const created = await createLocation(
      request("POST", {
        placeId: randomUUID(),
        name: "Bridge test",
        address: "Test address",
        lat: 1,
        lng: 2,
        parking: "Legacy garage",
        access: "Ramp",
        siteAssessment: { lighting: "Morning", power: "Mains" },
      }),
    );
    expect(created.status).toBe(201);
    const body = await created.json();
    const locationId = body.userSave.locationId as number;
    const saveId = body.userSave.id as number;
    const update = (data: object) =>
      updateLocation(request("PATCH", data), {
        params: Promise.resolve({ id: String(locationId) }),
      });

    let location = await db.location.findUniqueOrThrow({
      where: { id: locationId },
      include: { siteAssessment: true },
    });
    expect(location.siteAssessment).toMatchObject({
      parking: "Legacy garage",
      access: "Ramp",
      lighting: "Morning",
      power: "Mains",
    });

    expect(
      (await update({ siteAssessment: { parking: "Street", power: null } }))
        .status,
    ).toBe(200);
    expect((await update({ access: "" })).status).toBe(200);
    location = await db.location.findUniqueOrThrow({
      where: { id: locationId },
      include: { siteAssessment: true },
    });
    expect(location.parking).toBe("Street");
    expect(location.access).toBeNull();
    expect(location.siteAssessment).toMatchObject({
      parking: "Street",
      access: null,
      lighting: "Morning",
      power: null,
    });

    const conflict = await update({
      visibility: "public",
      expectedUserSaveId: saveId,
      expectedVisibilityVersion: 999,
      siteAssessment: { parking: "Must roll back" },
    });
    expect(conflict.status).toBe(409);
    location = await db.location.findUniqueOrThrow({
      where: { id: locationId },
      include: { siteAssessment: true },
    });
    expect(location.parking).toBe("Street");
    expect(location.siteAssessment?.parking).toBe("Street");

    const responses = await Promise.all([
      update({ parking: "Concurrent parking" }),
      update({
        siteAssessment: {
          access: "Concurrent access",
          facilities: "Restrooms",
        },
      }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    location = await db.location.findUniqueOrThrow({
      where: { id: locationId },
      include: { siteAssessment: true },
    });
    expect(location).toMatchObject({
      parking: "Concurrent parking",
      access: "Concurrent access",
      siteAssessment: {
        parking: "Concurrent parking",
        access: "Concurrent access",
        facilities: "Restrooms",
        lighting: "Morning",
      },
    });

    const fresh = await db.location.create({
      data: {
        name: "Concurrent creation",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        operatingHours: "Legacy hours",
      },
    });
    const freshUpdate = (data: object) =>
      updateLocation(request("PATCH", data), {
        params: Promise.resolve({ id: String(fresh.id) }),
      });
    const freshResponses = await Promise.all([
      freshUpdate({ entryPoint: "Main gate" }),
      freshUpdate({
        siteAssessment: { camera: "Tripod", operatingHours: "New hours" },
      }),
    ]);
    expect(freshResponses.map((response) => response.status)).toEqual([
      200, 200,
    ]);
    const freshResult = await db.location.findUniqueOrThrow({
      where: { id: fresh.id },
      include: { siteAssessment: true },
    });
    expect(freshResult).toMatchObject({
      entryPoint: "Main gate",
      operatingHours: "New hours",
      siteAssessment: {
        entryPoint: "Main gate",
        operatingHours: "New hours",
        camera: "Tripod",
      },
    });
  });

  it("does not create an assessment for an empty web create payload", async () => {
    const placeId = randomUUID();
    const response = await createLocation(
      new NextRequest("https://example.test/api/locations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          placeId,
          name: "Empty web assessment",
          address: "Test address",
          lat: 1,
          lng: 2,
          parking: "",
          access: "",
          entryPoint: "",
          operatingHours: "",
          siteAssessment: {
            lighting: "",
            power: "",
            facilities: "",
            camera: "",
            lodging: "",
          },
        }),
      }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.userSave.location.siteAssessment).toBeNull();
    expect(
      await db.siteAssessment.findUnique({
        where: { locationId: body.userSave.locationId },
      }),
    ).toBeNull();
  });

  it("exposes public assessments to other savers when reads are enabled", async () => {
    const viewer = { id: viewerId! };
    const location = await db.location.create({
      data: {
        name: "Privacy test",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        parking: "Public parking",
        siteAssessment: {
          create: {
            lighting: "Private lighting",
            power: "Private power",
            facilities: "Private facilities",
            camera: "Private camera",
            lodging: "Private lodging",
            parking: "Public parking",
          },
        },
        savedBy: {
          create: [
            { userId: userId!, visibility: "public" },
            { userId: viewer.id },
          ],
        },
      },
      include: { savedBy: true },
    });
    const ownerSave = location.savedBy.find((save) => save.userId === userId)!;
    const viewerSave = location.savedBy.find(
      (save) => save.userId === viewer.id,
    )!;
    const get = (id: number) =>
      getLocation(new NextRequest(`https://example.test/api/locations/${id}`), {
        params: Promise.resolve({ id: String(id) }),
      });
    const list = () =>
      listLocations(new NextRequest("https://example.test/api/locations"), {
        params: Promise.resolve({}),
      });
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
    const owner = await (await get(ownerSave.id)).json();
    expect(owner.userSave.location.siteAssessment).toMatchObject({
      lighting: "Private lighting",
      parking: "Public parking",
    });
    expect(owner.userSave.location.siteAssessment).not.toHaveProperty(
      "locationId",
    );
    const ownerList = await (await list()).json();
    expect(ownerList.siteAssessmentEnabled).toBe(true);
    expect(
      ownerList.locations.find(
        (save: { id: number }) => save.id === ownerSave.id,
      ).location.siteAssessment.lighting,
    ).toBe("Private lighting");
    const token = shareLinks.createShareToken();
    await db.shareLink.create({
      data: {
        userSaveId: ownerSave.id,
        createdById: userId!,
        tokenHash: shareLinks.hashShareToken(token),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const shared = await shareLinks.resolveShareLink(token);
    expect(shared?.view).toBe("preview");
    expect(shared).not.toHaveProperty("parking");
    expect(shared).not.toHaveProperty("siteAssessment");
    expect(JSON.stringify(shared)).not.toContain("Private ");
    await db.userFollow.create({
      data: { followerId: viewer.id, followingId: userId! },
    });

    actorId = viewer.id;
    const other = await (await get(viewerSave.id)).json();
    expect(other.userSave.location.siteAssessment.lighting).toBe(
      "Private lighting",
    );
    const viewerList = await (await list()).json();
    expect(viewerList.locations[0].location.siteAssessment.lighting).toBe(
      "Private lighting",
    );
    const friends = await friendsLocations(
      new NextRequest("https://example.test/api/v1/locations/friends"),
    );
    expect(friends.status).toBe(200);
    const friendsBody = await friends.json();
    expect(
      friendsBody.locations.map((item: { id: number }) => item.id),
    ).toContain(location.id);
    expect(
      friendsBody.locations.find((item: { id: number }) => item.id === location.id)
        .siteAssessment.lighting,
    ).toBe("Private lighting");
    const publicResponse = await publicLocations(
      new NextRequest("https://example.test/api/v1/locations/public"),
    );
    expect(publicResponse.status).toBe(200);
    const publicBody = await publicResponse.json();
    expect(
      publicBody.locations.map((item: { id: number }) => item.id),
    ).toContain(location.id);
    expect(
      publicBody.locations.find((item: { id: number }) => item.id === location.id)
        .siteAssessment.lighting,
    ).toBe("Private lighting");
    expect((await get(ownerSave.id)).status).toBe(403);
    const denied = await updateLocation(
      new NextRequest(`https://example.test/api/locations/${location.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ siteAssessment: { lighting: "Unauthorized" } }),
      }),
      { params: Promise.resolve({ id: String(location.id) }) },
    );
    expect(denied.status).toBe(403);
    expect(
      (
        await db.siteAssessment.findUniqueOrThrow({
          where: { locationId: location.id },
        })
      ).lighting,
    ).toBe("Private lighting");

    actorIsAdmin = true;
    expect(
      (await (await get(viewerSave.id)).json()).userSave.location
        .siteAssessment,
    ).toMatchObject({
      lighting: "Private lighting",
      lodging: "Private lodging",
    });

    const adminList = await (await list()).json();
    expect(
      adminList.locations.find(
        (save: { id: number }) => save.id === viewerSave.id,
      ).location.siteAssessment.power,
    ).toBe("Private power");
    actorIsAdmin = false;
    actorId = userId;
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
    const disabled = await (await get(ownerSave.id)).json();
    expect(disabled.userSave.location).not.toHaveProperty("siteAssessment");
    expect((await (await list()).json()).siteAssessmentEnabled).toBe(false);
    const disabledWrite = await updateLocation(
      new NextRequest(`https://example.test/api/locations/${location.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ siteAssessment: { lighting: "Overwrite" } }),
      }),
      { params: Promise.resolve({ id: String(location.id) }) },
    );
    expect(disabledWrite.status).toBe(409);
    expect(
      (
        await db.siteAssessment.findUniqueOrThrow({
          where: { locationId: location.id },
        })
      ).lighting,
    ).toBe("Private lighting");
    const disabledCreate = await createLocation(
      new NextRequest("https://example.test/api/locations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Disabled assessment",
          placeId: randomUUID(),
          lat: 1,
          lng: 2,
          siteAssessment: { lighting: "Not available" },
        }),
      }),
    );
    expect(disabledCreate.status).toBe(409);
    const legacyWrite = await updateLocation(
      new NextRequest(`https://example.test/api/locations/${location.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parking: "Legacy rollback parking" }),
      }),
      { params: Promise.resolve({ id: String(location.id) }) },
    );
    expect(legacyWrite.status).toBe(200);
    expect((await legacyWrite.json()).location).not.toHaveProperty(
      "siteAssessment",
    );
    const stored = await db.location.findUniqueOrThrow({
      where: { id: location.id },
      include: { siteAssessment: true },
    });
    expect(stored.parking).toBe("Legacy rollback parking");
    expect(stored.siteAssessment).toMatchObject({
      parking: "Legacy rollback parking",
      lighting: "Private lighting",
      power: "Private power",
      facilities: "Private facilities",
      camera: "Private camera",
      lodging: "Private lodging",
    });
  });

  it("limits social assessments to the creator's visibility and the viewer's trust", async () => {
    const viewer = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const saver = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const location = await db.location.create({
      data: {
        name: "Social assessment privacy",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        siteAssessment: { create: { lighting: "Visible lighting" } },
        savedBy: {
          create: [
            { userId: userId!, visibility: "private" },
            { userId: saver.id, visibility: "public" },
          ],
        },
      },
    });
    await db.userFollow.create({
      data: { followerId: viewer.id, followingId: saver.id },
    });
    const getSocial = async () => {
      const [publicResponse, friendsResponse] = await Promise.all([
        publicLocations(new NextRequest("https://example.test/api/v1/locations/public")),
        friendsLocations(new NextRequest("https://example.test/api/v1/locations/friends")),
      ]);
      expect(publicResponse.status).toBe(200);
      expect(friendsResponse.status).toBe(200);
      expect(publicResponse.headers.get("cache-control")).toBe("private, no-store");
      expect(friendsResponse.headers.get("cache-control")).toBe("private, no-store");
      const publicBody = await publicResponse.json();
      const friendsBody = await friendsResponse.json();
      const entry = (body: { locations: { id: number; siteAssessment?: unknown }[] }) =>
        body.locations.find((item) => item.id === location.id);
      const publicEntry = entry(publicBody);
      const friendsEntry = entry(friendsBody);
      expect(publicEntry).toBeDefined();
      expect(friendsEntry).toBeDefined();
      return [publicEntry!, friendsEntry!];
    };
    const setVisibility = (visibility: string) =>
      db.userSave.update({
        where: { userId_locationId: { userId: userId!, locationId: location.id } },
        data: { visibility },
      });
    try {
      actorId = viewer.id;
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      for (const entry of await getSocial()) expect(entry.siteAssessment).toBeNull();

      await setVisibility("following");
      for (const entry of await getSocial()) expect(entry.siteAssessment).toBeNull();
      await db.userFollow.create({
        data: { followerId: userId!, followingId: viewer.id },
      });
      for (const entry of await getSocial()) {
        expect(entry.siteAssessment).toMatchObject({ lighting: "Visible lighting", power: null });
        expect(entry.siteAssessment).not.toHaveProperty("locationId");
      }

      await db.userFollow.delete({
        where: { followerId_followingId: { followerId: userId!, followingId: viewer.id } },
      });
      await setVisibility("public");
      for (const entry of await getSocial()) {
        expect(entry.siteAssessment).toMatchObject({ lighting: "Visible lighting" });
      }
      await db.siteAssessment.delete({ where: { locationId: location.id } });
      for (const entry of await getSocial()) expect(entry.siteAssessment).toBeNull();
      await db.siteAssessment.create({
        data: { locationId: location.id, lighting: "Visible lighting" },
      });
      await setVisibility("private");
      actorIsAdmin = true;
      for (const entry of await getSocial()) {
        expect(entry.siteAssessment).toMatchObject({ lighting: "Visible lighting" });
      }
      actorIsAdmin = false;
      await db.userFollow.create({
        data: { followerId: userId!, followingId: saver.id },
      });
      actorId = userId;
      for (const entry of await getSocial()) {
        expect(entry.siteAssessment).toMatchObject({ lighting: "Visible lighting" });
      }
      actorId = viewer.id;
      await db.userSave.delete({
        where: { userId_locationId: { userId: userId!, locationId: location.id } },
      });
      for (const entry of await getSocial()) expect(entry.siteAssessment).toBeNull();
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      for (const entry of await getSocial()) expect(entry).not.toHaveProperty("siteAssessment");
    } finally {
      actorId = userId;
      actorIsAdmin = false;
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      await db.location.delete({ where: { id: location.id } });
      await db.user.deleteMany({ where: { id: { in: [viewer.id, saver.id] } } });
    }
  });

  it("uses the creator's visibility and follow direction for assessment reads", async () => {
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
    const location = await db.location.create({
      data: {
        name: "Creator-controlled assessment",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        siteAssessment: { create: { lighting: "Assessment notes" } },
        savedBy: {
          create: [
            { userId: userId!, visibility: "following" },
            { userId: viewerId!, visibility: "public" },
          ],
        },
      },
      include: { savedBy: true },
    });
    const creatorSave = location.savedBy.find((save) => save.userId === userId)!;
    const otherSave = location.savedBy.find(
      (save) => save.userId === viewerId,
    )!;
    actorId = viewerId;

    const assertReadable = async (expected: boolean) => {
      const response = await getLocation(
        new NextRequest(`https://example.test/api/locations/${otherSave.id}`),
        { params: Promise.resolve({ id: String(otherSave.id) }) },
      );
      expect(response.status).toBe(200);
      const detail = (await response.json()).userSave.location;
      const list = await (
        await listLocations(new NextRequest("https://example.test/api/locations"), {
          params: Promise.resolve({}),
        })
      ).json();
      const listed = list.locations.find(
        (save: { id: number }) => save.id === otherSave.id,
      ).location;
      for (const result of [detail, listed]) {
        if (expected) {
          expect(result.siteAssessment.lighting).toBe("Assessment notes");
        } else {
          expect(result).not.toHaveProperty("siteAssessment");
        }
      }
    };

    await db.userFollow.upsert({
      where: {
        followerId_followingId: { followerId: viewerId!, followingId: userId! },
      },
      create: { followerId: viewerId!, followingId: userId! },
      update: {},
    });
    await assertReadable(false);
    await db.userFollow.create({
      data: { followerId: userId!, followingId: viewerId! },
    });
    await assertReadable(true);
    await db.userSave.update({
      where: { id: creatorSave.id },
      data: { visibility: "private" },
    });
    await assertReadable(false);
    await db.userSave.update({
      where: { id: creatorSave.id },
      data: { visibility: "public" },
    });
    await db.userFollow.deleteMany({
      where: { followerId: userId!, followingId: viewerId! },
    });
    await assertReadable(true);
    await db.userSave.delete({ where: { id: creatorSave.id } });
    await assertReadable(false);
    actorIsAdmin = true;
    await assertReadable(true);
    actorIsAdmin = false;
    actorId = userId;
  });

  it("redacts contacts unless the creator trusts the viewer and permits access", async () => {
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
    const group = await db.locationGroup.create({
      data: { name: "Viewer group", createdBy: viewerId! },
    });
    const location = await db.location.create({
      data: {
        name: "Contact privacy",
        placeId: randomUUID(),
        lat: 1,
        lng: 2,
        createdBy: userId!,
        groupId: group.id,
        contactPerson: "Location manager",
        contactPhone: "555-0100",
        savedBy: {
          create: [
            { userId: userId!, visibility: "public" },
            { userId: viewerId!, visibility: "public" },
          ],
        },
      },
      include: { savedBy: true },
    });
    const creatorSave = location.savedBy.find((save) => save.userId === userId)!;
    const viewerSave = location.savedBy.find((save) => save.userId === viewerId)!;
    const creator = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });
    actorId = viewerId;
    await db.userFollow.deleteMany({
      where: { followerId: userId!, followingId: viewerId! },
    });
    await db.userFollow.upsert({
      where: {
        followerId_followingId: { followerId: viewerId!, followingId: userId! },
      },
      create: { followerId: viewerId!, followingId: userId! },
      update: {},
    });

    const assertContacts = async (visible: boolean) => {
      const detailResponse = await getLocation(
        new NextRequest(`https://example.test/api/locations/${viewerSave.id}`),
        { params: Promise.resolve({ id: String(viewerSave.id) }) },
      );
      const listResponse = await listLocations(
        new NextRequest("https://example.test/api/locations"),
        { params: Promise.resolve({ id: "" }) },
      );
      const groupResponse = await getLocationGroup(
        new NextRequest(`https://example.test/api/location-groups/${group.id}`),
        { params: Promise.resolve({ id: String(group.id) }) },
      );
      expect(detailResponse.status).toBe(200);
      expect(listResponse.status).toBe(200);
      expect(groupResponse.status).toBe(200);
      expect(groupResponse.headers.get("cache-control")).toBe("private, no-store");
      const detail = (await detailResponse.json()).userSave.location;
      const list = (await listResponse.json()).locations.find(
        (save: { id: number }) => save.id === viewerSave.id,
      ).location;
      const grouped = (await groupResponse.json()).group.locations.find(
        (item: { id: number }) => item.id === location.id,
      );
      for (const result of [detail, list, grouped]) {
        expect(result.contactPerson).toBe(visible ? "Location manager" : null);
        expect(result.contactPhone).toBe(visible ? "555-0100" : null);
      }
      expect(detail.creator.email).toBe(visible ? creator.email : null);
    };

    await assertContacts(false);
    await db.userFollow.create({
      data: { followerId: userId!, followingId: viewerId! },
    });
    await assertContacts(true);
    await db.userSave.update({
      where: { id: creatorSave.id },
      data: { visibility: "following" },
    });
    await assertContacts(true);
    await db.userSave.update({
      where: { id: creatorSave.id },
      data: { visibility: "private" },
    });
    await assertContacts(false);
    actorIsAdmin = true;
    await assertContacts(true);
    actorIsAdmin = false;
    actorId = userId;
    const ownerResponse = await getLocation(
      new NextRequest(`https://example.test/api/locations/${creatorSave.id}`),
      { params: Promise.resolve({ id: String(creatorSave.id) }) },
    );
    expect((await ownerResponse.json()).userSave.location.contactPhone).toBe(
      "555-0100",
    );
    actorId = viewerId;
    await db.userSave.delete({ where: { id: creatorSave.id } });
    await assertContacts(false);
    actorId = userId;
    await db.userFollow.deleteMany({
      where: { followerId: userId!, followingId: viewerId! },
    });
  });

  it("uses approved followers for saved-location assessments and contacts when enabled", async () => {
    const owner = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const viewer = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
    vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
    actorId = viewer.id;
    try {
      const group = await db.locationGroup.create({
        data: { name: "Approved policy group", createdBy: viewer.id },
      });
      const location = await db.location.create({
        data: {
          name: "Approved policy location",
          placeId: randomUUID(),
          lat: 1,
          lng: 2,
          createdBy: owner.id,
          groupId: group.id,
          contactPerson: "Location manager",
          contactPhone: "555-0100",
          siteAssessment: { create: { lighting: "Follower lighting" } },
          savedBy: {
            create: [
              { userId: owner.id, visibility: "following" },
              { userId: viewer.id, visibility: "public" },
            ],
          },
        },
        include: { savedBy: true },
      });
      const viewerSave = location.savedBy.find((save) => save.userId === viewer.id)!;
      const creatorSave = location.savedBy.find((save) => save.userId === owner.id)!;
      const assertRead = async (assessment: boolean, contacts: boolean) => {
        const detailResponse = await getLocation(
          new NextRequest(`https://example.test/api/locations/${viewerSave.id}`),
          { params: Promise.resolve({ id: String(viewerSave.id) }) },
        );
        const listResponse = await listLocations(
          new NextRequest("https://example.test/api/locations"),
          { params: Promise.resolve({}) },
        );
        const groupResponse = await getLocationGroup(
          new NextRequest(`https://example.test/api/location-groups/${group.id}`),
          { params: Promise.resolve({ id: String(group.id) }) },
        );
        const groupsResponse = await listLocationGroups(
          new NextRequest("https://example.test/api/location-groups"),
          { params: Promise.resolve({}) },
        );
        const updateGroupResponse = await updateLocationGroup(
          new NextRequest(`https://example.test/api/location-groups/${group.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Approved policy group" }),
          }),
          { params: Promise.resolve({ id: String(group.id) }) },
        );
        expect(detailResponse.status).toBe(assessment ? 200 : 404);
        expect(listResponse.status).toBe(200);
        expect(groupResponse.status).toBe(200);
        expect(groupsResponse.status).toBe(200);
        expect(updateGroupResponse.status).toBe(200);
        expect((await updateGroupResponse.json()).group.locationCount).toBe(assessment ? 1 : 0);
        const listedSave = (await listResponse.json()).locations.find(
          (save: { id: number }) => save.id === viewerSave.id,
        );
        const groupBody = (await groupResponse.json()).group;
        const grouped = groupBody.locations.find(
          (item: { id: number }) => item.id === location.id,
        );
        const groups = (await groupsResponse.json()).groups;
        const groupSummary = groups.find((item: { id: number }) => item.id === group.id);
        expect(groupBody.locationCount).toBe(assessment ? 1 : 0);
        expect(groupSummary.locationCount).toBe(assessment ? 1 : 0);
        expect(groupSummary.locations.some((item: { id: number }) => item.id === location.id)).toBe(assessment);
        if (!assessment) {
          expect(listedSave).toBeUndefined();
          expect(grouped).toBeUndefined();
          expect(await db.userSave.findUnique({ where: { id: viewerSave.id } })).not.toBeNull();
          return;
        }
        const detail = (await detailResponse.json()).userSave.location;
        const listed = listedSave.location;
        for (const result of [detail, listed]) {
          expect(result.siteAssessment.lighting).toBe("Follower lighting");
        }
        for (const result of [detail, listed, grouped]) {
          expect(result.contactPerson).toBe(contacts ? "Location manager" : null);
          expect(result.contactPhone).toBe(contacts ? "555-0100" : null);
        }
      };

      await db.followRequest.create({
        data: { requesterId: viewer.id, recipientId: owner.id },
      });
      await db.userFollow.create({
        data: { followerId: owner.id, followingId: viewer.id },
      });
      await assertRead(false, false);
      await db.followRequest.deleteMany({
        where: { requesterId: viewer.id, recipientId: owner.id },
      });
      await db.userFollow.create({
        data: { followerId: viewer.id, followingId: owner.id },
      });
      await assertRead(true, true);
      await db.userFollow.deleteMany({
        where: { followerId: viewer.id, followingId: owner.id },
      });
      await assertRead(false, false);
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      await assertRead(false, false);
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      await db.userFollow.create({
        data: { followerId: viewer.id, followingId: owner.id },
      });
      await assertRead(true, true);
      await db.userFollow.deleteMany({
        where: { followerId: viewer.id, followingId: owner.id },
      });
      actorIsAdmin = true;
      await assertRead(true, true);
      actorIsAdmin = false;
      await db.userSave.update({
        where: { id: creatorSave.id },
        data: { visibility: "public" },
      });
      await assertRead(true, false);
      await db.userSave.update({
        where: { id: creatorSave.id },
        data: { visibility: "private" },
      });
      await assertRead(false, false);
      await db.userSave.delete({ where: { id: creatorSave.id } });
      await assertRead(false, false);
    } finally {
      actorId = userId;
      actorIsAdmin = false;
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      await db.user.deleteMany({ where: { id: { in: [owner.id, viewer.id] } } });
    }
  });

  it("paginates visible saves without deleting inaccessible copies", async () => {
    const owner = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    const viewer = await db.user.create({
      data: {
        email: `${randomUUID()}@example.test`,
        username: randomUUID().slice(0, 30),
        passwordHash: "test",
      },
    });
    actorId = viewer.id;
    vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
    try {
      const create = (name: string, createdBy: number, visibility: string) =>
        db.location.create({
          data: {
            name,
            placeId: randomUUID(),
            lat: 1,
            lng: 2,
            createdBy,
            savedBy: {
              create: [
                { userId: createdBy, visibility },
                ...(createdBy === viewer.id
                  ? []
                  : [{ userId: viewer.id, visibility: "public" }]),
              ],
            },
          },
        });
      const firstLocation = await create("A visible", viewer.id, "private");
      const hidden = await create("M hidden", owner.id, "private");
      const lastLocation = await create("Z visible", viewer.id, "private");

      const firstResponse = await listLocations(
        new NextRequest("https://example.test/api/locations?sort=name&order=asc&limit=1"),
        { params: Promise.resolve({}) },
      );
      const first = await firstResponse.json();
      expect(first.locations.map((save: { location: { name: string } }) => save.location.name)).toEqual(["A visible"]);
      expect(first.pagination.hasNextPage).toBe(true);
      const secondResponse = await listLocations(
        new NextRequest(`https://example.test/api/locations?sort=name&order=asc&limit=1&cursor=${first.pagination.nextCursor}`),
        { params: Promise.resolve({}) },
      );
      const second = await secondResponse.json();
      expect(second.locations.map((save: { location: { name: string } }) => save.location.name)).toEqual(["Z visible"]);
      expect(second.pagination.hasNextPage).toBe(false);
      expect(await db.userSave.count({ where: { userId: viewer.id, locationId: hidden.id } })).toBe(1);

      await db.userSave.updateMany({
        where: { userId: viewer.id },
        data: { savedAt: new Date("2026-01-01T00:00:00Z") },
      });
      const tiedFirst = await (
        await listLocations(
          new NextRequest("https://example.test/api/locations?order=desc&limit=1"),
          { params: Promise.resolve({}) },
        )
      ).json();
      const tiedSecond = await (
        await listLocations(
          new NextRequest(`https://example.test/api/locations?order=desc&limit=1&cursor=${tiedFirst.pagination.nextCursor}`),
          { params: Promise.resolve({}) },
        )
      ).json();
      expect(tiedFirst.locations[0].location.id).toBe(lastLocation.id);
      expect(tiedSecond.locations[0].location.id).toBe(firstLocation.id);
      expect(tiedSecond.pagination.hasNextPage).toBe(false);

      await db.location.update({
        where: { id: firstLocation.id },
        data: { type: "studio" },
      });
      await db.location.update({
        where: { id: lastLocation.id },
        data: { type: "studio", lat: 4, rating: 4 },
      });
      const filtered = await (
        await listLocations(
          new NextRequest("https://example.test/api/locations?type=studio&bounds=0,0,2,2"),
          { params: Promise.resolve({}) },
        )
      ).json();
      expect(filtered.locations.map((save: { location: { id: number } }) => save.location.id)).toEqual([firstLocation.id]);
      const rated = await (
        await listLocations(
          new NextRequest("https://example.test/api/locations?sort=rating&order=asc"),
          { params: Promise.resolve({}) },
        )
      ).json();
      expect(rated.locations.map((save: { location: { id: number } }) => save.location.id)).toEqual([lastLocation.id, firstLocation.id]);
    } finally {
      actorId = userId;
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      await db.user.deleteMany({ where: { id: { in: [owner.id, viewer.id] } } });
    }
  });

  it("reconciles old writers without overwriting new notes and is repeatable", async () => {
    const make = (name: string) => ({
      name,
      placeId: randomUUID(),
      lat: 1,
      lng: 2,
      createdBy: userId!,
    });
    const missing = await db.location.create({
      data: { ...make("Missing assessment"), parking: "Legacy parking" },
    });
    const stale = await db.location.create({
      data: {
        ...make("Stale assessment"),
        access: "Legacy access",
        siteAssessment: {
          create: { parking: "Stale parking", lighting: "Keep me" },
        },
      },
    });
    const empty = await db.location.create({ data: make("Empty assessment") });
    const url = new URL(databaseUrl!);
    const reconcile = () =>
      execFileSync(
        "psql",
        [
          "-X",
          "-w",
          "-q",
          "-t",
          "-A",
          "-v",
          "ON_ERROR_STOP=1",
          "-f",
          path.resolve("scripts/reconcile-site-assessments.sql"),
        ],
        {
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            NODE_ENV: process.env.NODE_ENV,
            PGHOST: url.hostname,
            PGPORT: url.port || "5432",
            PGUSER: decodeURIComponent(url.username),
            PGPASSWORD: decodeURIComponent(url.password),
            PGDATABASE: url.pathname.slice(1),
          },
        },
      ).trim();
    expect(Number(reconcile())).toBeGreaterThanOrEqual(2);
    expect(
      await db.siteAssessment.findUnique({ where: { locationId: missing.id } }),
    ).toMatchObject({ parking: "Legacy parking" });
    expect(
      await db.siteAssessment.findUnique({ where: { locationId: stale.id } }),
    ).toMatchObject({
      lighting: "Keep me",
      parking: null,
      access: "Legacy access",
    });
    expect(
      await db.siteAssessment.findUnique({ where: { locationId: empty.id } }),
    ).toBeNull();
    expect(reconcile()).toBe("0");
  });
});
