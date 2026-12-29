import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import jwt from "jsonwebtoken";
import { PrismaClient, type Location, type User } from "@prisma/client";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { isValidElement } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from "@/lib/legal";

const databaseUrl = process.env.VISIBILITY_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  "location visibility (isolated PostgreSQL)",
  () => {
    let db: PrismaClient;
    let owner: User;
    let viewer: User;
    let reverseViewer: User;
    let noFollowsViewer: User;
    let reverseOwner: User;
    let publicLocation: Location;
    let followingLocation: Location;
    let privateLocation: Location;
    let reverseFollowingLocation: Location;
    let reversePublicLocation: Location;
    let viewerToken: string;
    let ownerToken: string;
    let reverseViewerToken: string;
    let noFollowsToken: string;
    let cookieToken: string | null = null;
    let getProfileLocations: typeof import("@/app/api/v1/users/[username]/locations/route").GET;
    let getPublicProfile: typeof import("@/app/api/v1/users/[username]/route").GET;
    let getFriendsLocations: typeof import("@/app/api/v1/locations/friends/route").GET;
    let getPublicLocations: typeof import("@/app/api/v1/locations/public/route").GET;
    let getLocationPhotos: typeof import("@/app/api/locations/[id]/photos/route").GET;
    let getAssessmentAccess: typeof import("@/app/api/locations/[id]/assessment-access/route").GET;
    let getPublicAssessment: typeof import("@/app/api/site-assessment/public/[id]/route").GET;
    let requestFollow: typeof import("@/app/api/v1/users/[username]/follow/route").POST;
    let resolveFollowRequest: typeof import("@/app/api/v1/users/me/follow-requests/[id]/route").PATCH;
    let removeFollower: typeof import("@/app/api/v1/users/me/followers/[username]/route").DELETE;
    let updateVisibility: typeof import("@/app/api/v1/locations/[id]/visibility/route").PATCH;
    let updateProfile: typeof import("@/app/api/v1/users/me/route").PATCH;
    let createShare: typeof import("@/app/api/locations/[id]/share/route").POST;
    let listShares: typeof import("@/app/api/locations/[id]/share/route").GET;
    let revokeShare: typeof import("@/app/api/locations/[id]/share/[shareId]/route").DELETE;
    let resolveShare: typeof import("@/app/api/share/[token]/route").GET;
    let getFollowers: typeof import("@/app/api/v1/users/[username]/followers/route").GET;
    let getFollowing: typeof import("@/app/api/v1/users/[username]/following/route").GET;
    let createLocation: typeof import("@/app/api/locations/route").POST;
    let getLocations: typeof import("@/app/api/locations/route").GET;
    let updateLocation: typeof import("@/app/api/locations/[id]/route").PATCH;
    let sharedPage: typeof import("@/app/shared/[id]/page").default;
    let sharedMetadata: typeof import("@/app/shared/[id]/page").generateMetadata;
    let sharePage: typeof import("@/app/s/[token]/page").default;
    let publicAssessmentPage: typeof import("@/app/s/public/[id]/page").default;
    let publicAssessmentMetadata: typeof import("@/app/s/public/[id]/page").metadata;
    let searchByLocation: typeof import("@/lib/search-utils").searchByLocation;
    const testSecret = "isolated-visibility-test-secret";
    const createdUserIds: number[] = [];

    function request(
      path: string,
      token?: string,
      init?: ConstructorParameters<typeof NextRequest>[1],
    ) {
      const headers = new Headers(init?.headers);
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return new NextRequest(`http://localhost${path}`, { ...init, headers });
    }

    async function createUser(label: string) {
      const username = `${label}_${randomUUID().slice(0, 8)}`;
      const user = await db.user.create({
        data: {
          username,
          email: `${username}@example.test`,
          passwordHash: "test-only",
          termsAcceptedAt: new Date(),
          termsVersion: CURRENT_TERMS_VERSION,
          privacyAcceptedAt: new Date(),
          privacyVersion: CURRENT_PRIVACY_VERSION,
        },
      });
      createdUserIds.push(user.id);
      return user;
    }

    async function sessionFor(user: User, active = true) {
      const token = jwt.sign({ userId: user.id }, testSecret, {
        expiresIn: "1h",
        jwtid: randomUUID(),
      });
      await db.session.create({
        data: {
          token,
          userId: user.id,
          isActive: active,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      return token;
    }

    async function saveLocation(user: User, name: string, visibility: string) {
      const location = await db.location.create({
        data: {
          name,
          placeId: randomUUID(),
          lat: 1,
          lng: 1,
          createdBy: user.id,
          contactPerson: "Private Contact",
          contactPhone: "555-0100",
          entryPoint: "Private Entrance",
          permitRequired: true,
          permitCost: 23,
        },
      });
      await db.userSave.create({
        data: { userId: user.id, locationId: location.id, visibility },
      });
      return location;
    }

    async function profileLocations(token?: string) {
      return getProfileLocations(
        request(`/api/v1/users/${owner.username}/locations`, token),
        { params: Promise.resolve({ username: owner.username }) },
      );
    }

    beforeAll(async () => {
      const url = new URL(databaseUrl!);
      if (
        url.hostname !== "127.0.0.1" ||
        url.pathname !== "/fotolokashen_visibility_test"
      ) {
        throw new Error(
          "Visibility tests require the disposable loopback test database",
        );
      }

      process.env.JWT_SECRET = testSecret;
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "phase4-test-only-key");
      vi.stubEnv("NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY", "phase4-test-public-key");
      db = new PrismaClient({ datasourceUrl: databaseUrl });
      vi.doMock("@/lib/prisma", () => ({ default: db }));
      vi.doMock("next/headers", () => ({
        cookies: async () => ({
          get: () => (cookieToken ? { value: cookieToken } : undefined),
        }),
      }));
      vi.doMock("next/navigation", () => ({
        notFound: () => {
          throw new Error("NOT_FOUND");
        },
        useRouter: () => ({ push: vi.fn() }),
      }));
      vi.doMock("@/lib/rate-limit", async (importOriginal) => ({
        ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
        enforceRateLimit: async () => null,
        rateLimit: async () => ({ allowed: true }),
        addRateLimitHeaders: () => {},
      }));
      ({ GET: getProfileLocations } =
        await import("@/app/api/v1/users/[username]/locations/route"));
      ({ GET: getPublicProfile } =
        await import("@/app/api/v1/users/[username]/route"));
      ({ GET: getFriendsLocations } =
        await import("@/app/api/v1/locations/friends/route"));
      ({ GET: getPublicLocations } =
        await import("@/app/api/v1/locations/public/route"));
      ({ GET: getLocationPhotos } =
        await import("@/app/api/locations/[id]/photos/route"));
      ({ GET: getAssessmentAccess } =
        await import("@/app/api/locations/[id]/assessment-access/route"));
      ({ GET: getPublicAssessment } =
        await import("@/app/api/site-assessment/public/[id]/route"));
      ({ POST: requestFollow } =
        await import("@/app/api/v1/users/[username]/follow/route"));
      ({ PATCH: resolveFollowRequest } =
        await import("@/app/api/v1/users/me/follow-requests/[id]/route"));
      ({ DELETE: removeFollower } =
        await import("@/app/api/v1/users/me/followers/[username]/route"));
      ({ PATCH: updateVisibility } =
        await import("@/app/api/v1/locations/[id]/visibility/route"));
      ({ PATCH: updateProfile } = await import("@/app/api/v1/users/me/route"));
      ({ POST: createShare } =
        await import("@/app/api/locations/[id]/share/route"));
      ({ GET: listShares } =
        await import("@/app/api/locations/[id]/share/route"));
      ({ DELETE: revokeShare } =
        await import("@/app/api/locations/[id]/share/[shareId]/route"));
      ({ GET: resolveShare } = await import("@/app/api/share/[token]/route"));
      ({ GET: getFollowers } = await import("@/app/api/v1/users/[username]/followers/route"));
      ({ GET: getFollowing } = await import("@/app/api/v1/users/[username]/following/route"));
      ({ POST: createLocation } = await import("@/app/api/locations/route"));
      ({ GET: getLocations } = await import("@/app/api/locations/route"));
      ({ PATCH: updateLocation } =
        await import("@/app/api/locations/[id]/route"));
      ({ default: sharedPage, generateMetadata: sharedMetadata } =
        await import("@/app/shared/[id]/page"));
      ({ default: sharePage } = await import("@/app/s/[token]/page"));
      ({ default: publicAssessmentPage, metadata: publicAssessmentMetadata } =
        await import("@/app/s/public/[id]/page"));
      ({ searchByLocation } = await import("@/lib/search-utils"));

      [owner, viewer, reverseViewer, noFollowsViewer, reverseOwner] =
        await Promise.all([
          createUser("owner"),
          createUser("viewer"),
          createUser("reverse"),
          createUser("target"),
          createUser("other"),
        ]);
      await db.userFollow.createMany({
        data: [
          { followerId: owner.id, followingId: viewer.id },
          { followerId: owner.id, followingId: noFollowsViewer.id },
          { followerId: reverseViewer.id, followingId: owner.id },
          { followerId: viewer.id, followingId: reverseOwner.id },
        ],
      });
      [
        publicLocation,
        followingLocation,
        privateLocation,
        reverseFollowingLocation,
        reversePublicLocation,
      ] = await Promise.all([
        saveLocation(owner, "Owner Public", "public"),
        saveLocation(owner, "Owner Following", "following"),
        saveLocation(owner, "Owner Private", "private"),
        saveLocation(reverseOwner, "Reverse Following", "following"),
        saveLocation(reverseOwner, "Reverse Public", "public"),
        saveLocation(viewer, "Viewer Private", "private"),
      ]);
      [viewerToken, ownerToken, reverseViewerToken, noFollowsToken] =
        await Promise.all([
          sessionFor(viewer),
          sessionFor(owner),
          sessionFor(reverseViewer),
          sessionFor(noFollowsViewer),
        ]);
    });

    afterAll(async () => {
      if (db) {
        await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
        await db.$disconnect();
      }
      vi.doUnmock("@/lib/prisma");
      vi.doUnmock("next/headers");
      vi.doUnmock("next/navigation");
      vi.doUnmock("@/lib/rate-limit");
      vi.unstubAllEnvs();
    });

    it("enforces the share link limit and restricted audience across concurrent requests", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
      const creator = await createUser("share_limit_owner");
      const follower = await createUser("share_limit_follower");
      const stranger = await createUser("share_limit_stranger");
      const creatorToken = await sessionFor(creator);
      const followerToken = await sessionFor(follower);
      const strangerToken = await sessionFor(stranger);
      const location = await saveLocation(creator, "Share link limit", "public");
      const save = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: creator.id, locationId: location.id } },
      });
      const makeShare = () => createShare(
        request(`/api/locations/${location.id}/share`, creatorToken, { method: "POST" }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const resolve = (shareToken: string, session?: string) => resolveShare(
        request(`/api/share/${shareToken}`, session),
        { params: Promise.resolve({ token: shareToken }) },
      );
      const changeVisibility = (visibility: string, expectedVisibilityVersion: number) =>
        updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, creatorToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visibility, expectedVisibilityVersion }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        );
      const revoke = (shareId: number) => revokeShare(
        request(`/api/locations/${location.id}/share/${shareId}`, creatorToken, { method: "DELETE" }),
        { params: Promise.resolve({ id: String(location.id), shareId: String(shareId) }) },
      );

      const responses = await Promise.all([makeShare(), makeShare(), makeShare()]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409]);
      const created = await responses.find((response) => response.status === 201)!.json();
      const publicToken = new URL(created.shareUrl).pathname.split("/").at(-1)!;
      expect((await resolve(publicToken)).status).toBe(200);
      expect((await revoke(created.shareId)).status).toBe(200);

      const replacement = await (await makeShare()).json();
      await db.shareLink.update({
        where: { id: replacement.shareId },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });
      const activeResponse = await makeShare();
      expect(activeResponse.status).toBe(201);
      const active = await activeResponse.json();
      const activeToken = new URL(active.shareUrl).pathname.split("/").at(-1)!;
      const secondarySave = await db.userSave.create({
        data: { userId: stranger.id, locationId: location.id, visibility: "public" },
      });
      const { createShareToken, hashShareToken } = await import("@/lib/share-links");
      const legacy = await db.shareLink.create({
        data: {
          userSaveId: secondarySave.id,
          createdById: stranger.id,
          tokenHash: hashShareToken(createShareToken()),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const ownerList = await listShares(
        request(`/api/locations/${location.id}/share`, creatorToken),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect((await ownerList.json()).shares).toHaveLength(2);
      expect((await makeShare()).status).toBe(409);
      expect((await revoke(legacy.id)).status).toBe(200);
      const anotherLegacy = await db.shareLink.create({
        data: {
          userSaveId: secondarySave.id,
          createdById: stranger.id,
          tokenHash: hashShareToken(createShareToken()),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      expect((await changeVisibility("following", 0)).status).toBe(200);
      expect((await resolve(activeToken)).status).toBe(404);
      expect((await db.shareLink.findUniqueOrThrow({ where: { id: anotherLegacy.id } })).revokedAt).not.toBeNull();
      const restricted = await (await makeShare()).json();
      const restrictedToken = new URL(restricted.shareUrl).pathname.split("/").at(-1)!;
      expect((await resolve(restrictedToken)).status).toBe(404);
      expect((await resolve(restrictedToken, strangerToken)).status).toBe(404);
      await db.userFollow.create({ data: { followerId: follower.id, followingId: creator.id } });
      expect((await resolve(restrictedToken, followerToken)).status).toBe(404);
      await db.userFollow.create({ data: { followerId: creator.id, followingId: follower.id } });
      expect((await resolve(restrictedToken, followerToken)).status).toBe(200);
      const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } = await import("@/lib/share-links");
      expect(await resolveShareLinkMetadata(restrictedToken)).not.toBeNull();
      expect(await resolveShareOpenGraphImageUrl(restrictedToken)).toBeNull();
      expect((await changeVisibility("private", 1)).status).toBe(200);
      expect((await resolve(restrictedToken, followerToken)).status).toBe(404);
      expect((await makeShare()).status).toBe(403);
    });

    it("keeps a simultaneous share creation and visibility change private", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      const creator = await createUser("share_race_owner");
      const creatorToken = await sessionFor(creator);
      const location = await saveLocation(creator, "Share visibility race", "public");
      const save = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: creator.id, locationId: location.id } },
      });
      const [created, changed] = await Promise.all([
        createShare(
          request(`/api/locations/${location.id}/share`, creatorToken, { method: "POST" }),
          { params: Promise.resolve({ id: String(location.id) }) },
        ),
        updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, creatorToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visibility: "following", expectedVisibilityVersion: 0 }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        ),
      ]);
      expect(changed.status).toBe(200);
      expect(created.status).toBe(201);
      const token = new URL((await created.json()).shareUrl).pathname.split("/").at(-1)!;
      const anonymous = await resolveShare(request(`/api/share/${token}`), {
        params: Promise.resolve({ token }),
      });
      expect(anonymous.status).toBe(404);
    });

    it("applies account privacy ceilings to creator location access", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      const creator = await createUser("ceiling_creator");
      const follower = await createUser("ceiling_follower");
      const stranger = await createUser("ceiling_stranger");
      const location = await saveLocation(creator, "Ceiling site", "public");
      await db.userFollow.create({
        data: { followerId: follower.id, followingId: creator.id },
      });
      const { locationReadAccess, visibleCreatorLocationIds, visiblePublicSaveCount } =
        await import("@/lib/location-read-access");
      const access = async (viewer: User) =>
        (await locationReadAccess([location], viewer)).assessmentIds.has(location.id);
      try {
        expect(await access(follower)).toBe(true);
        expect(await access(stranger)).toBe(true);
        expect(await visiblePublicSaveCount(creator.id)).toBe(1);

        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "followers" },
        });
        expect(await access(follower)).toBe(true);
        expect(await access(stranger)).toBe(false);
        expect((await visibleCreatorLocationIds([location], null)).has(location.id)).toBe(false);
        expect(await visiblePublicSaveCount(creator.id)).toBe(0);

        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "private" },
        });
        expect(await access(follower)).toBe(false);
        expect(await access(creator)).toBe(true);
        expect(await visiblePublicSaveCount(creator.id)).toBe(0);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      }
    });

    it("enforces account ceilings for public and friend assessment rechecks", async () => {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      const creator = await createUser("assess_creator");
      const saver = await createUser("assess_saver");
      const viewer = await createUser("assess_viewer");
      const token = await sessionFor(viewer);
      const location = await saveLocation(creator, "Assessment ceiling site", "public");
      await db.userSave.create({
        data: { userId: saver.id, locationId: location.id, visibility: "public" },
      });
      await db.userFollow.createMany({
        data: [
          { followerId: viewer.id, followingId: creator.id },
          { followerId: viewer.id, followingId: saver.id },
        ],
      });
      await db.siteAssessment.create({
        data: { locationId: location.id, lighting: "Private ceiling lighting" },
      });
      const access = (source: string, saverId: number) =>
        getAssessmentAccess(
          request(`/api/locations/${location.id}/assessment-access?source=${source}&saver=${saverId}`, token),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
      try {
        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "followers" },
        });
        await db.user.update({
          where: { id: saver.id },
          data: { profileVisibility: "private" },
        });
        expect((await access("public", creator.id)).status).toBe(200);
        expect((await access("friend", saver.id)).status).toBe(200);

        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
        expect((await access("public", creator.id)).status).toBe(404);
        expect((await access("friend", saver.id)).status).toBe(404);
        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "public" },
        });
        expect((await access("public", saver.id)).status).toBe(404);
        await db.user.update({
          where: { id: saver.id },
          data: { profileVisibility: "followers" },
        });
        expect((await access("public", saver.id)).status).toBe(404);
        expect((await access("friend", saver.id)).status).toBe(200);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      }
    });

    it("lists owner locations with privacy ceilings enabled", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      const creator = await createUser("saved_list_creator");
      const token = await sessionFor(creator);
      const location = await saveLocation(creator, "Own private site", "private");
      try {
        const response = await getLocations(
          request("/api/locations", token),
          { params: Promise.resolve({}) },
        );
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.locations).toEqual([
          expect.objectContaining({ locationId: location.id }),
        ]);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      }
    });

    it("applies the saver account ceiling to legacy secondary saves without hiding the creator's location", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      const creator = await createUser("ceiling_maker");
      const saver = await createUser("ceiling_saver");
      const follower = await createUser("ceiling_reader");
      const stranger = await createUser("ceiling_other");
      const saverToken = await sessionFor(saver);
      const followerToken = await sessionFor(follower);
      const strangerToken = await sessionFor(stranger);
      const location = await saveLocation(creator, "Secondary ceiling site", "public");
      await db.location.update({ where: { id: location.id }, data: { lat: 43.21, lng: -76.54 } });
      await db.userSave.create({
        data: { userId: saver.id, locationId: location.id, visibility: "public" },
      });
      await db.userFollow.create({ data: { followerId: follower.id, followingId: saver.id } });
      const profile = async (token?: string) => {
        const response = await getProfileLocations(
          request(`/api/v1/users/${saver.username}/locations`, token),
          { params: Promise.resolve({ username: saver.username }) },
        );
        expect(response.status).toBe(200);
        return response.json();
      };
      const publicFeed = async () => (await (await getPublicLocations(request(
        "/api/v1/locations/public?bounds=43,-77,44,-76", strangerToken,
      ))).json()).locations as { id: number; user: { id: number } }[];
      const friendsFeed = async () => (await (await getFriendsLocations(request(
        "/api/v1/locations/friends?bounds=43,-77,44,-76", followerToken,
      ))).json()).locations as { id: number; user: { id: number } }[];
      const publicCount = async () => (await (await getPublicProfile(
        request(`/api/v1/users/${saver.username}`),
        { params: Promise.resolve({ username: saver.username }) },
      )).json()).publicLocationCount as number;
      try {
        for (const [visibility, publicVisible, followerVisible] of [
          ["public", true, true],
          ["followers", false, true],
          ["private", false, false],
        ] as const) {
          await db.user.update({ where: { id: saver.id }, data: { profileVisibility: visibility } });
          expect((await profile()).pagination.total).toBe(publicVisible ? 1 : 0);
          expect((await profile(strangerToken)).pagination.total).toBe(publicVisible ? 1 : 0);
          expect((await profile(followerToken)).pagination.total).toBe(followerVisible ? 1 : 0);
          expect((await profile(saverToken)).pagination.total).toBe(1);
          expect(await publicCount()).toBe(publicVisible ? 1 : 0);
          const feed = await publicFeed();
          expect(feed.some((item) => item.id === location.id && item.user.id === creator.id)).toBe(true);
          expect(feed.some((item) => item.id === location.id && item.user.id === saver.id)).toBe(publicVisible);
          expect((await friendsFeed()).some((item) => item.id === location.id && item.user.id === saver.id))
            .toBe(followerVisible);
          expect((await searchByLocation(location.id, stranger.id)).some((user) => user.id === saver.id))
            .toBe(publicVisible);
        }
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      }
    });

    it.each(["true", "false"])(
      "blocks private-account shares independently of privacy ceilings (%s)",
      async (flag) => {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", flag);
        const creator = await createUser("private_share");
        const token = await sessionFor(creator);
        const location = await saveLocation(creator, "Account privacy share", "public");
        const context = { params: Promise.resolve({ id: String(location.id) }) };
        const create = () => createShare(
          request(`/api/locations/${location.id}/share`, token, { method: "POST" }),
          context,
        );
        const settings = () => listShares(
          request(`/api/locations/${location.id}/share`, token),
          context,
        );
        const changeProfile = (profileVisibility: string) => updateProfile(
          request("/api/v1/users/me", token, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profileVisibility }),
          }),
        );
        const resolve = (shareToken: string) => resolveShare(
          request(`/api/share/${shareToken}`),
          { params: Promise.resolve({ token: shareToken }) },
        );
        try {
          const first = await create();
          expect(first.status).toBe(201);
          const firstToken = new URL((await first.json()).shareUrl).pathname.split("/").at(-1)!;
          expect((await resolve(firstToken)).status).toBe(200);
          expect((await changeProfile("private")).status).toBe(200);
          expect(await (await settings()).json()).toMatchObject({
            canCreateShare: false,
            shareBlockReason: "private_account",
          });
          const blocked = await create();
          expect(blocked.status).toBe(403);
          expect(await blocked.json()).toMatchObject({ code: "PRIVATE_ACCOUNT" });
          expect((await resolve(firstToken)).status).toBe(404);
          expect((await changeProfile("public")).status).toBe(200);
          expect((await resolve(firstToken)).status).toBe(404);

          const second = await create();
          expect(second.status).toBe(201);
          const secondToken = new URL((await second.json()).shareUrl).pathname.split("/").at(-1)!;
          await db.user.update({ where: { id: creator.id }, data: { profileVisibility: "private" } });
          expect((await resolve(secondToken)).status).toBe(404);
          const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } =
            await import("@/lib/share-links");
          expect(await resolveShareLinkMetadata(secondToken)).toBeNull();
          expect(await resolveShareOpenGraphImageUrl(secondToken)).toBeNull();
          expect((await changeProfile("public")).status).toBe(200);
          expect((await resolve(secondToken)).status).toBe(404);

          const [raceShare, raceProfile] = await Promise.all([
            create(),
            changeProfile("private"),
          ]);
          expect([201, 403]).toContain(raceShare.status);
          expect(raceProfile.status).toBe(200);
          expect(await db.shareLink.count({
            where: { userSave: { locationId: location.id }, revokedAt: null },
          })).toBe(0);
        } finally {
          vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        }
      },
    );

    it("blocks private shares and permanently revokes links on privacy changes", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      const creator = await createUser("private_link_creator");
      const token = await sessionFor(creator);
      const location = await saveLocation(creator, "Private link site", "public");
      const save = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: creator.id, locationId: location.id } },
      });
      const makeShare = () => createShare(
        request(`/api/locations/${location.id}/share`, token, { method: "POST" }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const getShareSettings = () => listShares(
        request(`/api/locations/${location.id}/share`, token),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const changeVisibility = (visibility: string, version: number) => updateVisibility(
        request(`/api/v1/locations/${save.id}/visibility`, token, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visibility, expectedVisibilityVersion: version }),
        }),
        { params: Promise.resolve({ id: String(save.id) }) },
      );
      const changeProfile = (profileVisibility: string) => updateProfile(
        request("/api/v1/users/me", token, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profileVisibility }),
        }),
      );
      const resolve = (shareToken: string) => resolveShare(
        request(`/api/share/${shareToken}`, token),
        { params: Promise.resolve({ token: shareToken }) },
      );
      try {
        const firstResponse = await makeShare();
        expect(firstResponse.status).toBe(201);
        const firstToken = new URL((await firstResponse.json()).shareUrl).pathname.split("/").at(-1)!;
        expect((await changeVisibility("private", 0)).status).toBe(200);
        expect((await resolve(firstToken)).status).toBe(404);
        expect(await (await getShareSettings()).json()).toMatchObject({ canCreateShare: false });
        expect((await makeShare()).status).toBe(403);
        expect((await changeVisibility("public", 1)).status).toBe(200);
        expect(await (await getShareSettings()).json()).toMatchObject({ canCreateShare: true });
        expect((await resolve(firstToken)).status).toBe(404);

        const secondResponse = await makeShare();
        expect(secondResponse.status).toBe(201);
        const secondToken = new URL((await secondResponse.json()).shareUrl).pathname.split("/").at(-1)!;
        expect((await changeProfile("private")).status).toBe(200);
        expect((await resolve(secondToken)).status).toBe(404);
        expect(await (await getShareSettings()).json()).toMatchObject({ canCreateShare: false });
        expect((await makeShare()).status).toBe(403);
        expect((await changeProfile("public")).status).toBe(200);
        expect((await resolve(secondToken)).status).toBe(404);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      }
    });

    it("allows only creators to share and reconciles legacy secondary-save links", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      const creator = await createUser("link_maker");
      const saver = await createUser("link_saver");
      const creatorToken = await sessionFor(creator);
      const saverToken = await sessionFor(saver);
      const location = await saveLocation(creator, "Secondary shared site", "public");
      const secondarySave = await db.userSave.create({
        data: { userId: saver.id, locationId: location.id, visibility: "public" },
      });
      await db.photo.create({
        data: {
          locationId: location.id, placeId: location.placeId, userId: creator.id,
          imagekitFileId: randomUUID(), imagekitFilePath: "/test/share.jpg", isPrimary: true,
        },
      });
      const makeShare = (token: string, locationId = location.id) => createShare(
        request(`/api/locations/${locationId}/share`, token, { method: "POST" }),
        { params: Promise.resolve({ id: String(locationId) }) },
      );
      const changeProfile = (profileVisibility: string) => updateProfile(
        request("/api/v1/users/me", saverToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profileVisibility }),
        }),
      );
      const resolve = (token: string) => resolveShare(request(`/api/share/${token}`), {
        params: Promise.resolve({ token }),
      });
      try {
        const creatorLink = await makeShare(creatorToken);
        const saverLink = await makeShare(saverToken);
        expect(creatorLink.status).toBe(201);
        expect(saverLink.status).toBe(403);
        const creatorShareToken = new URL((await creatorLink.json()).shareUrl).pathname.split("/").at(-1)!;
        const { createShareToken, hashShareToken } = await import("@/lib/share-links");
        const saverShareToken = createShareToken();
        await db.shareLink.create({
          data: {
            userSaveId: secondarySave.id,
            createdById: saver.id,
            tokenHash: hashShareToken(saverShareToken),
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
        const { resolveShareLinkMetadata, resolveShareOpenGraphImageUrl } = await import("@/lib/share-links");
        expect(await resolveShareLinkMetadata(saverShareToken)).not.toBeNull();
        expect(await resolveShareOpenGraphImageUrl(saverShareToken)).not.toBeNull();
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
        expect((await resolve(saverShareToken)).status).toBe(404);
        expect(await resolveShareLinkMetadata(saverShareToken)).toBeNull();
        expect(await resolveShareOpenGraphImageUrl(saverShareToken)).toBeNull();
        const settings = await listShares(
          request(`/api/locations/${location.id}/share`, saverToken),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
        expect((await settings.json()).canCreateShare).toBe(false);
        expect((await makeShare(saverToken)).status).toBe(403);
        expect((await resolve(creatorShareToken)).status).toBe(200);
        const independent = await saveLocation(saver, "Independent same place", "public");
        await db.location.update({
          where: { id: independent.id },
          data: { placeId: location.placeId },
        });
        expect((await makeShare(saverToken, independent.id)).status).toBe(201);
        expect((await changeProfile("private")).status).toBe(200);
        expect((await changeProfile("public")).status).toBe(200);
        expect((await resolve(saverShareToken)).status).toBe(404);

        const legacyToken = createShareToken();
        const legacyLink = await db.shareLink.create({
          data: {
            userSaveId: secondarySave.id,
            createdById: saver.id,
            tokenHash: hashShareToken(legacyToken),
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
        const creatorSave = await db.userSave.findUniqueOrThrow({
          where: { userId_locationId: { userId: creator.id, locationId: location.id } },
        });
        const mismatchedToken = createShareToken();
        const mismatchedLink = await db.shareLink.create({
          data: {
            userSaveId: creatorSave.id, createdById: saver.id,
            tokenHash: hashShareToken(mismatchedToken),
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        expect((await resolve(legacyToken)).status).toBe(200);
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
        expect((await resolve(legacyToken)).status).toBe(404);
        expect((await resolve(mismatchedToken)).status).toBe(404);
        expect(await resolveShareLinkMetadata(mismatchedToken)).toBeNull();
        expect(await resolveShareOpenGraphImageUrl(mismatchedToken)).toBeNull();
        const reconcile = () => execFileSync("psql", [
          databaseUrl!, "-v", "ON_ERROR_STOP=1", "-f",
          path.resolve("scripts/reconcile-private-location-shares.sql"),
        ], { encoding: "utf8" });
        reconcile();
        expect((await db.shareLink.findUniqueOrThrow({ where: { id: legacyLink.id } })).revokedAt).not.toBeNull();
        expect((await db.shareLink.findUniqueOrThrow({ where: { id: mismatchedLink.id } })).revokedAt).not.toBeNull();
        expect(reconcile()).toMatch(/links_revoked\s*\n[-+\s]*\n\s*0/);
        expect((await resolve(legacyToken)).status).toBe(404);
        expect((await resolve(creatorShareToken)).status).toBe(200);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      }
    });

    it("reports both follow directions correctly as the relationship changes", async () => {
      const first = await createUser("follow_first");
      const second = await createUser("follow_second");
      const firstToken = await sessionFor(first);
      const secondToken = await sessionFor(second);
      const listFollowers = async () => (await getFollowers(
        request(`/api/v1/users/${first.username}/followers`, firstToken),
        { params: Promise.resolve({ username: first.username }) },
      )).json();
      const listFollowing = async (user: User, token: string) => (await getFollowing(
        request(`/api/v1/users/${user.username}/following`, token),
        { params: Promise.resolve({ username: user.username }) },
      )).json();

      await db.userFollow.create({ data: { followerId: second.id, followingId: first.id } });
      expect((await listFollowers()).followers).toEqual([
        expect.objectContaining({ id: second.id, isFollowing: false }),
      ]);
      expect((await listFollowing(first, firstToken)).following).toEqual([]);
      expect((await listFollowing(second, secondToken)).following).toEqual([
        expect.objectContaining({ id: first.id }),
      ]);

      await db.userFollow.create({ data: { followerId: first.id, followingId: second.id } });
      expect((await listFollowers()).followers).toEqual([
        expect.objectContaining({ id: second.id, isFollowing: true }),
      ]);
      expect((await listFollowing(first, firstToken)).following).toEqual([
        expect.objectContaining({ id: second.id }),
      ]);

      await db.userFollow.delete({
        where: { followerId_followingId: { followerId: first.id, followingId: second.id } },
      });
      expect((await listFollowers()).followers[0].isFollowing).toBe(false);
      expect((await listFollowing(first, firstToken)).following).toEqual([]);
    });

    it("opens legacy public shares in panels without exposing contacts to strangers", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      const creator = await createUser("legacy_panel_creator");
      const trusted = await createUser("legacy_panel_trusted");
      const stranger = await createUser("legacy_panel_stranger");
      const creatorToken = await sessionFor(creator);
      const trustedToken = await sessionFor(trusted);
      const strangerToken = await sessionFor(stranger);
      const location = await saveLocation(creator, "Legacy public panel", "public");
      await db.userFollow.create({ data: { followerId: creator.id, followingId: trusted.id } });
      await db.location.update({
        where: { id: location.id },
        data: { contacts: { create: { name: "Location manager" } } },
      });
      const created = await createShare(
        request(`/api/locations/${location.id}/share`, creatorToken, { method: "POST" }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(created.status).toBe(201);
      const token = new URL((await created.json()).shareUrl).pathname.split("/").at(-1)!;
      const get = async (viewerToken?: string) =>
        (await resolveShare(request(`/api/share/${token}`, viewerToken), {
          params: Promise.resolve({ token }),
        })).json();

      expect((await get()).share).toMatchObject({ view: "preview" });
      const { share: trustedShare } = await get(trustedToken);
      expect(trustedShare.panel).toMatchObject({
        id: location.id,
        contactPerson: "Private Contact",
      });
      expect(trustedShare.contacts).toEqual([expect.objectContaining({ name: "Location manager" })]);
      const { share: strangerShare } = await get(strangerToken);
      expect(strangerShare.panel).toMatchObject({
        id: location.id,
        contactPerson: null,
        contactPhone: null,
      });
      expect(strangerShare.contacts).toEqual([]);
      await db.userFollow.delete({
        where: { followerId_followingId: { followerId: creator.id, followingId: trusted.id } },
      });
      const { share: afterUnfollow } = await get(trustedToken);
      expect(afterUnfollow.view).toBe("full");
      expect(afterUnfollow.panel.contactPerson).toBeNull();
      expect(afterUnfollow.contacts).toEqual([]);
    });

    it("sends owners and approved followers to the details panel without exposing it in previews", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      const creator = await createUser("panel_creator");
      const follower = await createUser("panel_follower");
      const stranger = await createUser("panel_stranger");
      const creatorToken = await sessionFor(creator);
      const followerToken = await sessionFor(follower);
      const strangerToken = await sessionFor(stranger);
      const location = await saveLocation(creator, "Panel site", "following");
      const creatorSave = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: creator.id, locationId: location.id } },
      });
      await db.location.update({
        where: { id: location.id },
        data: { contacts: { create: { name: "Location manager" } } },
      });
      await db.userFollow.create({
        data: { followerId: follower.id, followingId: creator.id },
      });
      const create = await createShare(
        request(`/api/locations/${location.id}/share`, creatorToken, { method: "POST" }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(create.status).toBe(201);
      const token = new URL((await create.json()).shareUrl).pathname.split("/").at(-1)!;
      const get = async (viewerToken?: string) =>
        (await resolveShare(request(`/api/share/${token}`, viewerToken), {
          params: Promise.resolve({ token }),
        })).json();
      try {
        const { share: followerBeforeFollowBack } = await get(followerToken);
        expect(followerBeforeFollowBack.view).toBe("full");
        expect(followerBeforeFollowBack.contacts).toEqual([]);
        expect(followerBeforeFollowBack.panel.contactPerson).toBeNull();
        await db.userFollow.create({
          data: { followerId: creator.id, followingId: follower.id },
        });
        for (const viewerToken of [creatorToken, followerToken]) {
          const { share } = await get(viewerToken);
          expect(share.view).toBe("full");
          expect(share.panel).toMatchObject({ id: location.id, name: "Panel site" });
          expect(share.contacts).toEqual([expect.objectContaining({ name: "Location manager" })]);
          if (viewerToken === creatorToken) {
            expect(share.ownerSaveId).toBe(creatorSave.id);
          } else {
            expect(share).not.toHaveProperty("ownerSaveId");
          }
        }
        for (const viewerToken of [undefined, strangerToken]) {
          expect((await get(viewerToken)).code).toBe("SHARE_LINK_UNAVAILABLE");
        }
        await db.userSave.update({
          where: { userId_locationId: { userId: creator.id, locationId: location.id } },
          data: { visibility: "public" },
        });
        const { share: publicFollower } = await get(followerToken);
        expect(publicFollower.view).toBe("full");
        expect(publicFollower.contacts).toEqual([expect.objectContaining({ name: "Location manager" })]);
        expect(publicFollower.panel.id).toBe(location.id);
        const { share: publicStranger } = await get(strangerToken);
        expect(publicStranger.panel.id).toBe(location.id);
        expect(publicStranger.contacts).toEqual([]);
        expect(publicStranger.panel.contactPerson).toBeNull();
        expect(publicStranger.panel.contactPhone).toBeNull();
        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "followers" },
        });
        expect((await get(strangerToken)).share.view).toBe("preview");
        expect((await get(followerToken)).share.panel.id).toBe(location.id);
        await db.user.update({
          where: { id: creator.id },
          data: { profileVisibility: "public" },
        });
        await db.userSave.update({
          where: { userId_locationId: { userId: creator.id, locationId: location.id } },
          data: { visibility: "following" },
        });
        const { createShareToken, hashShareToken } = await import("@/lib/share-links");
        const followerSave = await db.userSave.create({
          data: { userId: follower.id, locationId: location.id, visibility: "public" },
        });
        const followerShareToken = createShareToken();
        await db.shareLink.create({
          data: {
            userSaveId: followerSave.id,
            createdById: follower.id,
            tokenHash: hashShareToken(followerShareToken),
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
        const followerShare = await resolveShare(
          request(`/api/share/${followerShareToken}`, followerToken),
          { params: Promise.resolve({ token: followerShareToken }) },
        );
        expect(followerShare.status).toBe(404);
        const ownerOnFollowerLink = await resolveShare(
          request(`/api/share/${followerShareToken}`, creatorToken),
          { params: Promise.resolve({ token: followerShareToken }) },
        );
        expect(ownerOnFollowerLink.status).toBe(404);
        await db.userFollow.delete({
          where: { followerId_followingId: { followerId: follower.id, followingId: creator.id } },
        });
        expect((await get(followerToken)).code).toBe("SHARE_LINK_UNAVAILABLE");
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      }
    });

    it("permanently revokes links created concurrently with private transitions", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      const creator = await createUser("concurrent_creator");
      const token = await sessionFor(creator);
      const location = await saveLocation(creator, "Concurrent site", "public");
      const save = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: creator.id, locationId: location.id } },
      });
      const makeShare = () => createShare(
        request(`/api/locations/${location.id}/share`, token, { method: "POST" }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      try {
        const [created, changed] = await Promise.all([
          makeShare(),
          updateVisibility(
            request(`/api/v1/locations/${save.id}/visibility`, token, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ visibility: "private", expectedVisibilityVersion: 0 }),
            }),
            { params: Promise.resolve({ id: String(save.id) }) },
          ),
        ]);
        expect(changed.status).toBe(200);
        expect([201, 403]).toContain(created.status);
        expect(await db.shareLink.count({ where: { userSaveId: save.id, revokedAt: null } })).toBe(0);
        const reopened = await updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, token, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visibility: "public", expectedVisibilityVersion: 1 }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        );
        expect(reopened.status).toBe(200);
        if (created.status === 201) {
          const shareToken = new URL((await created.json()).shareUrl).pathname.split("/").at(-1)!;
          const resolved = await resolveShare(request(`/api/share/${shareToken}`, token), {
            params: Promise.resolve({ token: shareToken }),
          });
          expect(resolved.status).toBe(404);
        }
        const [accountShare, accountChanged] = await Promise.all([
          makeShare(),
          updateProfile(request("/api/v1/users/me", token, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profileVisibility: "private" }),
          })),
        ]);
        expect(accountChanged.status).toBe(200);
        expect([201, 403]).toContain(accountShare.status);
        expect(await db.shareLink.count({ where: { userSaveId: save.id, revokedAt: null } })).toBe(0);
        if (accountShare.status === 201) {
          const shareToken = new URL((await accountShare.json()).shareUrl).pathname.split("/").at(-1)!;
          const reopenedAccount = await updateProfile(request("/api/v1/users/me", token, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profileVisibility: "public" }),
          }));
          expect(reopenedAccount.status).toBe(200);
          const resolved = await resolveShare(request(`/api/share/${shareToken}`, token), {
            params: Promise.resolve({ token: shareToken }),
          });
          expect(resolved.status).toBe(404);
        }
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
      }
    });

    it("keeps independently created locations at the same place separate", async () => {
      vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "true");
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      const firstOwner = await createUser("place_first_owner");
      const secondOwner = await createUser("place_second_owner");
      const stranger = await createUser("place_viewer");
      const first = await saveLocation(firstOwner, "First site", "public");
      const second = await saveLocation(secondOwner, "Second site", "public");
      const placeId = randomUUID();
      await db.location.updateMany({
        where: { id: { in: [first.id, second.id] } },
        data: { placeId },
      });
      await db.user.update({
        where: { id: firstOwner.id },
        data: { profileVisibility: "private" },
      });
      const { locationReadAccess } = await import("@/lib/location-read-access");
      try {
        const access = await locationReadAccess([first, second], stranger);
        expect(access.assessmentIds.has(first.id)).toBe(false);
        expect(access.assessmentIds.has(second.id)).toBe(true);
      } finally {
        vi.stubEnv("FEATURE_LOCATION_PRIVACY_CEILINGS", "false");
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
      }
    });

    it("limits profile locations by owner-following-viewer and never shares the cache", async () => {
      for (const [token, expected] of [
        [undefined, ["Owner Public"]],
        [viewerToken, ["Owner Public", "Owner Following"]],
        [reverseViewerToken, ["Owner Public"]],
        [ownerToken, ["Owner Public", "Owner Following", "Owner Private"]],
      ] as const) {
        const response = await profileLocations(token);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        const body = await response.json();
        expect(
          body.locations
            .map((save: { location: { name: string } }) => save.location.name)
            .sort(),
        ).toEqual([...expected].sort());
        expect(body.pagination.total).toBe(expected.length);
      }
    });

    it("shows owner-followed viewers' restricted saves even if they follow nobody", async () => {
      const response = await getFriendsLocations(
        request("/api/v1/locations/friends", viewerToken),
      );
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const body = await response.json();
      expect(
        body.locations
          .map((location: { name: string }) => location.name)
          .sort(),
      ).toEqual(["Owner Following", "Reverse Public"]);
      expect(
        body.locations.map((location: { id: number }) => location.id),
      ).toContain(reversePublicLocation.id);

      const noFollowsResponse = await getFriendsLocations(
        request("/api/v1/locations/friends", noFollowsToken),
      );
      const noFollowsBody = await noFollowsResponse.json();
      expect(
        noFollowsBody.locations.map(
          (location: { name: string }) => location.name,
        ),
      ).toEqual(["Owner Following"]);
    });

    it("applies the same relationship direction to search and photo metadata", async () => {
      expect(
        (await searchByLocation(followingLocation.id, viewer.id)).map(
          (u) => u.id,
        ),
      ).toContain(owner.id);
      expect(
        await searchByLocation(reverseFollowingLocation.id, viewer.id),
      ).toEqual([]);
      expect(await searchByLocation(privateLocation.id, viewer.id)).toEqual([]);

      for (const [location, token, expected] of [
        [followingLocation, viewerToken, 200],
        [followingLocation, reverseViewerToken, 404],
        [privateLocation, viewerToken, 404],
        [privateLocation, ownerToken, 200],
      ] as const) {
        const response = await getLocationPhotos(
          request(`/api/locations/${location.id}/photos`, token),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
        expect(response.status).toBe(expected);
        if (expected === 200) {
          expect(response.headers.get("cache-control")).toBe(
            "private, no-store",
          );
        }
      }
    });

    it("prevents secondary saves from broadening creator visibility across feeds and profiles", async () => {
        const fixtureIds: number[] = [];
        const newFollow = { followerId: reverseViewer.id, followingId: reverseOwner.id };
        const admin = await createUser("visibility_admin");
        await db.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
        const adminToken = await sessionFor(admin);
        const saverToken = await sessionFor(reverseOwner);
        await db.userFollow.create({ data: newFollow });
        await db.userFollow.create({ data: { followerId: admin.id, followingId: reverseOwner.id } });
        try {
          const fixture = [];
          for (const [index, visibility] of ["public", "following", "private", "missing"].entries()) {
            const location = await saveLocation(owner, `Secondary ${visibility}`, visibility === "missing" ? "private" : visibility);
            fixtureIds.push(location.id);
            await db.location.update({
              where: { id: location.id },
              data: { lat: 40, lng: -70, createdAt: new Date(2030, 0, index + 1) },
            });
            await db.userSave.create({
              data: {
                userId: reverseOwner.id,
                locationId: location.id,
                visibility: "public",
                savedAt: new Date(2030, 0, index + 1),
              },
            });
            if (visibility === "missing") {
              await db.userSave.delete({
                where: { userId_locationId: { userId: owner.id, locationId: location.id } },
              });
            }
            fixture.push(location);
          }
          const [publicSite, followingSite, privateSite, missingSite] = fixture;
          const publicFeed = async (token: string, cursor?: string) => {
            const response = await getPublicLocations(request(
              `/api/v1/locations/public?bounds=39,-71,41,-69&limit=1${cursor ? `&cursor=${cursor}` : ""}`,
              token,
            ));
            expect(response.status).toBe(200);
            return response.json();
          };
          const profile = async (token?: string, page = 1) => {
            const response = await getProfileLocations(
              request(`/api/v1/users/${reverseOwner.username}/locations?limit=1&page=${page}`, token),
              { params: Promise.resolve({ username: reverseOwner.username }) },
            );
            expect(response.status).toBe(200);
            return response.json();
          };
          const publicCount = async () => {
            const response = await getPublicProfile(
              request(`/api/v1/users/${reverseOwner.username}`),
              { params: Promise.resolve({ username: reverseOwner.username }) },
            );
            expect(response.status).toBe(200);
            return { count: (await response.json()).publicLocationCount, cache: response.headers.get("cache-control") };
          };
          const photoStatus = async (location: Location, token: string) =>
            (await getLocationPhotos(request(`/api/locations/${location.id}/photos`, token), {
              params: Promise.resolve({ id: String(location.id) }),
            })).status;

          vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
          expect((await publicCount()).count).toBe(5);
          expect((await publicFeed(viewerToken)).locations[0].id).toBe(missingSite.id);
          expect(await photoStatus(privateSite, viewerToken)).toBe(200);
          expect((await searchByLocation(privateSite.id, viewer.id)).map((user) => user.id)).toContain(reverseOwner.id);

          vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
          expect(await publicCount()).toEqual({ count: 2, cache: "private, no-store" });
          const publicPage = await publicFeed(reverseViewerToken);
          expect(publicPage.locations.map((location: { id: number }) => location.id)).toEqual([publicSite.id]);
          expect(publicPage.hasMore).toBe(true);
          const publicNext = await publicFeed(reverseViewerToken, publicPage.nextCursor);
          expect(publicNext.locations.map((location: { id: number }) => location.id)).toEqual([publicSite.id]);
          expect(publicNext.hasMore).toBe(false);
          const friendsResponse = await getFriendsLocations(
            request("/api/v1/locations/friends?bounds=39,-71,41,-69&limit=1", viewerToken),
          );
          const friends = await friendsResponse.json();
          expect(friends.locations.map((location: { id: number }) => location.id)).toEqual([publicSite.id]);
          expect(friends.hasMore).toBe(false);

          const anonymousProfile = await profile();
          expect(anonymousProfile.pagination.total).toBe(2);
          expect(anonymousProfile.locations[0].location.id).toBe(publicSite.id);
          const approvedProfile = await profile(reverseViewerToken);
          expect(approvedProfile.pagination.total).toBe(4);
          expect(approvedProfile.locations[0].location.id).toBe(followingSite.id);
          expect((await profile(reverseViewerToken, 2)).locations[0].location.id).toBe(publicSite.id);
          const adminProfile = await profile(adminToken);
          expect(adminProfile.pagination.total).toBe(6);
          expect(adminProfile.locations[0].location.id).toBe(missingSite.id);
          expect(await photoStatus(privateSite, saverToken)).toBe(404);
          expect(await photoStatus(followingSite, reverseViewerToken)).toBe(200);
          expect(await searchByLocation(privateSite.id, viewer.id)).toEqual([]);
          expect((await searchByLocation(publicSite.id, viewer.id)).map((user) => user.id)).toContain(reverseOwner.id);
          expect((await createShare(
            request(`/api/locations/${privateSite.id}/share`, saverToken, { method: "POST" }),
            { params: Promise.resolve({ id: String(privateSite.id) }) },
          )).status).toBe(404);

          await db.userFollow.delete({ where: { followerId_followingId: { followerId: reverseViewer.id, followingId: owner.id } } });
          expect((await profile(reverseViewerToken)).pagination.total).toBe(3);
          expect(await photoStatus(followingSite, reverseViewerToken)).toBe(404);
          await db.userFollow.create({ data: { followerId: reverseViewer.id, followingId: owner.id } });
          expect((await profile(reverseViewerToken)).pagination.total).toBe(4);
          expect(await photoStatus(followingSite, reverseViewerToken)).toBe(200);
        } finally {
          cookieToken = null;
          await db.userFollow.upsert({
            where: { followerId_followingId: { followerId: reverseViewer.id, followingId: owner.id } },
            create: { followerId: reverseViewer.id, followingId: owner.id },
            update: {},
          });
          await db.userFollow.deleteMany({ where: newFollow });
          await db.location.deleteMany({ where: { id: { in: fixtureIds } } });
          vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
        }
    });

    it("applies approved-follower access to profile, friends, search, photos and shares", async () => {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      const { createShareToken, hashShareToken } = await import("@/lib/share-links");
      const creatorSave = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: owner.id, locationId: followingLocation.id } },
      });
      const token = createShareToken();
      await db.shareLink.create({
        data: {
          tokenHash: hashShareToken(token),
          userSaveId: creatorSave.id,
          createdById: owner.id,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      await db.siteAssessment.create({
        data: { locationId: followingLocation.id, lighting: "Follower lighting" },
      });
      await db.userSave.create({
        data: { userId: reverseViewer.id, locationId: followingLocation.id, visibility: "private" },
      });
      const assertAccess = async (sessionToken: string, userId: number, allowed: boolean) => {
        const profile = await (await profileLocations(sessionToken)).json();
        const names = profile.locations.map((save: { location: { name: string } }) => save.location.name);
        expect(names.includes(followingLocation.name)).toBe(allowed);
        const friends = await (
          await getFriendsLocations(request("/api/v1/locations/friends", sessionToken))
        ).json();
        expect(friends.locations.some((location: { id: number }) => location.id === followingLocation.id)).toBe(allowed);
        expect((await searchByLocation(followingLocation.id, userId)).some((user) => user.id === owner.id)).toBe(allowed);
        const photos = await getLocationPhotos(
          request(`/api/locations/${followingLocation.id}/photos`, sessionToken),
          { params: Promise.resolve({ id: String(followingLocation.id) }) },
        );
        expect(photos.status).toBe(allowed ? 200 : 404);
        const access = await getAssessmentAccess(
          request(`/api/locations/${followingLocation.id}/assessment-access?source=friend&saver=${owner.id}`, sessionToken),
          { params: Promise.resolve({ id: String(followingLocation.id) }) },
        );
        expect(access.status).toBe(allowed ? 200 : 404);
        expect(access.headers.get("cache-control")).toBe("private, no-store");
        if (allowed) {
          const value = await access.json();
          expect(value.siteAssessment.lighting).toBe("Follower lighting");
          expect(value).not.toHaveProperty("contactPerson");
        }
        if (userId === reverseViewer.id) {
          const savedAccess = await getAssessmentAccess(
            request(`/api/locations/${followingLocation.id}/assessment-access?source=user`, sessionToken),
            { params: Promise.resolve({ id: String(followingLocation.id) }) },
          );
          expect(savedAccess.status).toBe(allowed ? 200 : 404);
          if (allowed) expect((await savedAccess.json()).contactPerson).toBe("Private Contact");
        }
        const response = await resolveShare(request(`/api/share/${token}`, sessionToken), {
          params: Promise.resolve({ token }),
        });
        expect(response.status).toBe(allowed ? 200 : 404);
        if (!allowed) {
          expect((await response.json()).code).toBe("SHARE_LINK_UNAVAILABLE");
          return;
        }
        const { share } = await response.json();
        expect(share.view).toBe("full");
        expect(share.siteAssessment.lighting).toBe("Follower lighting");
        expect(share.contactPerson).toBeNull();
      };

      try {
        await db.userFollow.deleteMany({
          where: { followerId: reverseViewer.id, followingId: owner.id },
        });
        const followResponse = await requestFollow(
          request(`/api/v1/users/${owner.username}/follow`, reverseViewerToken, {
            method: "POST",
            headers: { "X-Follow-Approval": "pending-v1" },
          }),
          { params: Promise.resolve({ username: owner.username }) },
        );
        expect(followResponse.status).toBe(201);
        const pending = await db.followRequest.findUniqueOrThrow({
          where: { requesterId_recipientId: { requesterId: reverseViewer.id, recipientId: owner.id } },
        });
        await assertAccess(reverseViewerToken, reverseViewer.id, false);
        await assertAccess(viewerToken, viewer.id, false);
        const approvalResponse = await resolveFollowRequest(
          request(`/api/v1/users/me/follow-requests/${pending.id}`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "approve" }),
          }),
          { params: Promise.resolve({ id: String(pending.id) }) },
        );
        expect(approvalResponse.status).toBe(200);
        await assertAccess(reverseViewerToken, reverseViewer.id, true);
        const removalResponse = await removeFollower(
          request(`/api/v1/users/me/followers/${reverseViewer.username}`, ownerToken, { method: "DELETE" }),
          { params: Promise.resolve({ username: reverseViewer.username }) },
        );
        expect(removalResponse.status).toBe(200);
        await assertAccess(reverseViewerToken, reverseViewer.id, false);
      } finally {
        await db.followRequest.deleteMany({
          where: { requesterId: reverseViewer.id, recipientId: owner.id },
        });
        await db.userFollow.upsert({
          where: { followerId_followingId: { followerId: reverseViewer.id, followingId: owner.id } },
          create: { followerId: reverseViewer.id, followingId: owner.id },
          update: {},
        });
        await db.siteAssessment.deleteMany({ where: { locationId: followingLocation.id } });
        await db.userSave.deleteMany({ where: { userId: reverseViewer.id, locationId: followingLocation.id } });
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
        vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
        vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      }
    });

    it("rechecks saved and social assessment access and redacts contacts", async () => {
      vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
      vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
      const location = await saveLocation(owner, "Revalidation site", "public");
      await db.userSave.create({
        data: { userId: viewer.id, locationId: location.id, visibility: "private" },
      });
      await db.siteAssessment.create({
        data: { locationId: location.id, lighting: "Rechecked lighting" },
      });
      const access = (source: string, saver?: number) =>
        getAssessmentAccess(
          request(`/api/locations/${location.id}/assessment-access?source=${source}${saver ? `&saver=${saver}` : ""}`, viewerToken),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
      const follow = { followerId: viewer.id, followingId: owner.id };
      try {
        const saved = await access("user");
        expect(saved.status).toBe(200);
        const initial = await saved.json();
        expect(initial.siteAssessment.lighting).toBe("Rechecked lighting");
        expect(initial.contactPerson).toBeNull();
        expect((await access("public", owner.id)).status).toBe(200);
        expect((await access("public", viewer.id)).status).toBe(404);
        expect((await access("friend", owner.id)).status).toBe(404);
        expect((await access("unknown")).status).toBe(400);

        await db.userFollow.create({ data: follow });
        expect((await (await access("user")).json()).contactPerson).toBe("Private Contact");
        expect((await access("friend", owner.id)).status).toBe(200);
        await db.userFollow.deleteMany({ where: follow });
        expect((await (await access("user")).json()).contactPerson).toBeNull();
        expect((await access("friend", owner.id)).status).toBe(404);
        await db.userSave.update({
          where: { userId_locationId: { userId: owner.id, locationId: location.id } },
          data: { visibility: "following" },
        });
        expect((await access("public", owner.id)).status).toBe(404);
        expect((await access("user")).status).toBe(404);
      } finally {
        await db.userFollow.deleteMany({ where: follow });
        await db.location.delete({ where: { id: location.id } });
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
        vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
      }
    });

    it("shows a separate public assessment only while the creator's save is public", async () => {
      const location = await saveLocation(owner, "Public assessment site", "public");
      const creatorSave = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: owner.id, locationId: location.id } },
      });
      await db.userSave.create({
        data: { userId: viewer.id, locationId: location.id, visibility: "public", caption: "Secondary private caption" },
      });
      await db.location.update({
        where: { id: location.id },
        data: {
          address: "100 River Road",
          details: "Private details",
          siteAssessment: { create: { lighting: "Public daylight", lodging: "Nearby rooms" } },
          contacts: { create: { name: "Restricted contact" } },
          photos: {
            create: [
              { placeId: location.placeId, userId: owner.id, imagekitFileId: randomUUID(), imagekitFilePath: "/test/public-primary.jpg", isPrimary: true },
              { placeId: location.placeId, userId: owner.id, imagekitFileId: randomUUID(), imagekitFilePath: "/test/private-extra.jpg", isPrimary: false },
            ],
          },
        },
      });
      const page = (id = String(location.id)) =>
        publicAssessmentPage({ params: Promise.resolve({ id }) });
      try {
        expect(publicAssessmentMetadata.robots).toEqual({ index: false, follow: false });
        await expect(page()).rejects.toThrow("NOT_FOUND");
        cookieToken = null;
        vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "true");
        for (const id of ["0", "-1", "1.0", "999999999999999999999", "invalid"]) {
          await expect(page(id)).rejects.toThrow("NOT_FOUND");
        }
        expect(renderToStaticMarkup(await page())).toContain("Checking location access");
        const publicRead = async () => getPublicAssessment(
          request(`/api/site-assessment/public/${location.id}`),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
        const publicResponse = await publicRead();
        expect(publicResponse.status).toBe(200);
        expect(publicResponse.headers.get("cache-control")).toBe("private, no-store");
        const html = JSON.stringify(await publicResponse.json());
        expect(html).toContain("Public assessment site");
        expect(html).toContain("100 River Road");
        expect(html).toContain("Public daylight");
        expect(html).toContain("Nearby rooms");
        expect(html).toContain("public-primary.jpg");
        for (const restricted of [
          "Private Contact", "555-0100", "Restricted contact",
          "Private details", "Secondary private caption", "private-extra.jpg",
        ]) expect(html).not.toContain(restricted);

        await db.siteAssessment.delete({ where: { locationId: location.id } });
        expect((await (await publicRead()).json()).siteAssessment).toBeNull();
        await db.siteAssessment.create({ data: { locationId: location.id, lighting: "Public daylight" } });

        for (const visibility of ["following", "private"]) {
          await db.userSave.update({ where: { id: creatorSave.id }, data: { visibility } });
          await expect(page()).rejects.toThrow("NOT_FOUND");
          expect((await publicRead()).status).toBe(404);
        }
        await db.userSave.delete({ where: { id: creatorSave.id } });
        await expect(page()).rejects.toThrow("NOT_FOUND");
        await db.userSave.create({
          data: { userId: owner.id, locationId: location.id, visibility: "public" },
        });
        expect((await (await publicRead()).json()).siteAssessment.lighting).toBe("Public daylight");
        await db.user.update({ where: { id: owner.id }, data: { isActive: false } });
        await expect(page()).rejects.toThrow("NOT_FOUND");
        await db.user.update({ where: { id: owner.id }, data: { isActive: true, deletedAt: new Date() } });
        await expect(page()).rejects.toThrow("NOT_FOUND");
      } finally {
        cookieToken = null;
        vi.stubEnv("FEATURE_SITE_ASSESSMENT_READS", "false");
        await db.user.update({ where: { id: owner.id }, data: { isActive: true, deletedAt: null } });
        await db.location.delete({ where: { id: location.id } });
      }
    });

    it("retires legacy share pages and requires an owner to mint a capability", async () => {
      const sharedParams = (location: Location) => ({
        params: Promise.resolve({ id: String(location.id) }),
      });

      cookieToken = null;
      const legacySharedMarkup = renderToStaticMarkup(
        await sharedPage(sharedParams(publicLocation)),
      );
      expect(legacySharedMarkup).toContain("Share link unavailable");
      expect(legacySharedMarkup).not.toContain(publicLocation.name);
      expect(
        (await sharedMetadata(sharedParams(publicLocation))).robots,
      ).toEqual({ index: false, follow: false });

      for (const [token, expected] of [
        [undefined, 401],
        [viewerToken, 404],
      ] as const) {
        const response = await createShare(
          request(`/api/locations/${privateLocation.id}/share`, token, {
            method: "POST",
          }),
          { params: Promise.resolve({ id: String(privateLocation.id) }) },
        );
        expect(response.status).toBe(expected);
      }
    });

    it("creates hashed seven-day links, resolves their limited payload, and revokes them", async () => {
      const location = await saveLocation(owner, "Share link lifecycle", "public");
      const createResponse = await createShare(
        request(`/api/locations/${location.id}/share`, ownerToken, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(createResponse.status).toBe(201);
      const created = await createResponse.json();
      const shareUrl = new URL(created.shareUrl);
      const token = shareUrl.pathname.split("/").at(-1) ?? "";
      expect(shareUrl.pathname).toMatch(/^\/s\/[A-Za-z0-9_-]{22}$/);
      expect(Date.parse(created.expiresAt)).toBeGreaterThanOrEqual(
        Date.now() + 6 * 24 * 60 * 60 * 1000,
      );
      expect(Date.parse(created.expiresAt)).toBeLessThanOrEqual(
        Date.now() + 7 * 24 * 60 * 60 * 1000 + 1000,
      );

      const stored = await db.shareLink.findUniqueOrThrow({
        where: { id: created.shareId },
      });
      expect(stored.tokenHash).toBe(
        createHash("sha256").update(token).digest("hex"),
      );
      expect(stored.tokenHash).not.toBe(token);

      const listResponse = await listShares(
        request(`/api/locations/${location.id}/share`, ownerToken),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const listed = await listResponse.json();
      expect(listed.shares).toHaveLength(1);
      expect(listed.shares[0]).toMatchObject({ shareId: created.shareId });
      expect(listed.shares[0]).not.toHaveProperty("shareUrl");
      expect(listed.shares[0]).not.toHaveProperty("token");

      const resolved = await resolveShare(request(`/api/share/${token}`), {
        params: Promise.resolve({ token }),
      });
      expect(resolved.status).toBe(200);
      expect(resolved.headers.get("cache-control")).toBe("private, no-store");
      expect(resolved.headers.get("referrer-policy")).toBe("no-referrer");
      expect(resolved.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      const resolvedBody = await resolved.json();
      expect(resolvedBody).toMatchObject({
        share: {
          view: "preview",
          name: location.name,
          address: location.address,
          photos: [],
        },
      });
      for (const privateField of [
        "contactPerson",
        "contactPhone",
        "lat",
        "lng",
        "type",
        "entryPoint",
        "permitRequired",
        "siteAssessment",
        "lighting",
        "power",
        "facilities",
        "camera",
        "lodging",
      ]) {
        expect(resolvedBody.share).not.toHaveProperty(privateField);
      }
      const unavailable = await resolveShare(request("/api/share/invalid"), {
        params: Promise.resolve({ token: "invalid" }),
      });
      expect(unavailable.status).toBe(404);

      const revokeResponse = await revokeShare(
        request(
          `/api/locations/${location.id}/share/${created.shareId}`,
          ownerToken,
          { method: "DELETE" },
        ),
        {
          params: Promise.resolve({
            id: String(location.id),
            shareId: String(created.shareId),
          }),
        },
      );
      const deniedRevoke = await revokeShare(
        request(
          `/api/locations/${location.id}/share/${created.shareId}`,
          viewerToken,
          { method: "DELETE" },
        ),
        {
          params: Promise.resolve({
            id: String(location.id),
            shareId: String(created.shareId),
          }),
        },
      );
      expect(deniedRevoke.status).toBe(404);
      expect(revokeResponse.status).toBe(200);
      const revokedResolution = await resolveShare(
        request(`/api/share/${token}`),
        {
          params: Promise.resolve({ token }),
        },
      );
      expect(revokedResolution.status).toBe(404);

      const noLongerListed = await listShares(
        request(`/api/locations/${location.id}/share`, ownerToken),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect((await noLongerListed.json()).shares).toEqual([]);

      const expiredCreate = await createShare(
        request(`/api/locations/${location.id}/share`, ownerToken, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const expiredLink = await expiredCreate.json();
      const expiredToken =
        new URL(expiredLink.shareUrl).pathname.split("/").at(-1) ?? "";
      expect(expiredToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
      await db.shareLink.update({
        where: { id: expiredLink.shareId },
        data: { expiresAt: new Date(0) },
      });
      const expiredResolution = await resolveShare(
        request(`/api/share/${expiredToken}`),
        { params: Promise.resolve({ token: expiredToken }) },
      );
      expect(expiredResolution.status).toBe(404);
      await db.location.delete({ where: { id: location.id } });
    });

    it("returns signed photos without exposing stored paths or photo metadata", async () => {
      const location = await saveLocation(owner, "Shared photo", "public");
      const photo = await db.photo.create({
        data: {
          locationId: location.id,
          placeId: location.placeId,
          userId: owner.id,
          imagekitFileId: randomUUID(),
          imagekitFilePath: "/test/shared-photo.jpg",
          originalFilename: "private-name.jpg",
          caption: "Internal photo notes",
          gpsLatitude: 1,
          gpsLongitude: 1,
          isPrimary: true,
        },
      });
      const createdResponse = await createShare(
        request(`/api/locations/${location.id}/share`, ownerToken, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      const created = await createdResponse.json();
      const token = new URL(created.shareUrl).pathname.split("/").at(-1)!;
      const response = await resolveShare(request(`/api/share/${token}`), {
        params: Promise.resolve({ token }),
      });
      expect(response.status).toBe(200);
      const { share } = await response.json();
      expect(Object.keys(share).sort()).toEqual(
        [
          "view", "expiresAt", "name", "address", "photos", "productionNotes",
        ].sort(),
      );
      expect(share.expiresAt).toBe(created.expiresAt);
      expect(share.photos).toHaveLength(1);
      expect(share.photos[0]).toEqual({
        id: photo.id,
        url: expect.any(String),
        expiresAt: expect.any(String),
        isPrimary: true,
      });
      const url = new URL(share.photos[0].url);
      expect(url.searchParams.get("ik-s")).toMatch(/^[a-f0-9]{40}$/);
      const signedExpiry = Number(url.searchParams.get("ik-t")) * 1000;
      expect(signedExpiry - Date.now()).toBeGreaterThan(3_590_000);
      expect(signedExpiry - Date.now()).toBeLessThanOrEqual(3_600_000);
      expect(
        Math.abs(Date.parse(share.photos[0].expiresAt) - signedExpiry),
      ).toBeLessThan(1000);
      await db.location.delete({ where: { id: location.id } });
    });

    it("enforces creator visibility and contact rules across API and server-rendered share pages", async () => {
      const { createShareToken, hashShareToken } = await import("@/lib/share-links");
      const location = await saveLocation(owner, "Share privacy matrix", "following");
      await db.location.update({
        where: { id: location.id },
        data: {
          address: "100 River Road",
          productionNotes: "Approved preview notes",
          details: "Restricted location details",
          siteAssessment: { create: { lighting: "Assessment lighting" } },
          contacts: { create: { name: "Restricted contact" } },
        },
      });
      await db.photo.createMany({
        data: [true, false].map((isPrimary) => ({
          locationId: location.id,
          placeId: location.placeId,
          userId: owner.id,
          imagekitFileId: randomUUID(),
          imagekitFilePath: isPrimary ? "/test/main.jpg" : "/test/extra.jpg",
          isPrimary,
        })),
      });
      const saver = await db.userSave.create({
        data: { userId: viewer.id, locationId: location.id, visibility: "public" },
      });
      const token = createShareToken();
      await db.shareLink.create({
        data: {
          userSaveId: saver.id,
          createdById: viewer.id,
          tokenHash: hashShareToken(token),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const admin = await createUser("admin");
      await db.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
      const adminToken = await sessionFor(admin);
      await db.userFollow.create({
        data: { followerId: viewer.id, followingId: owner.id },
      });
      const previousFlag = process.env.FEATURE_SITE_ASSESSMENT_READS;
      process.env.FEATURE_SITE_ASSESSMENT_READS = "true";
      const get = async (viewerToken?: string) =>
        (await resolveShare(request(`/api/share/${token}`, viewerToken), {
          params: Promise.resolve({ token }),
        })).json();
      try {
        for (const sessionToken of [undefined, reverseViewerToken, adminToken]) {
          expect((await get(sessionToken)).code).toBe("SHARE_LINK_UNAVAILABLE");
        }
        for (const sessionToken of [viewerToken, ownerToken]) {
          const { share } = await get(sessionToken);
          expect(share.view).toBe("full");
          expect(share.photos).toHaveLength(2);
          expect(share.siteAssessment.lighting).toBe("Assessment lighting");
          expect(share.contacts[0].name).toBe("Restricted contact");
          expect(share.contactPerson).toBe("Private Contact");
        }
        cookieToken = null;
        const anonymousPage = await sharePage({ params: Promise.resolve({ token }) });
        expect(isValidElement<{ token: string }>(anonymousPage)).toBe(true);
        if (!isValidElement<{ token: string }>(anonymousPage)) throw new Error("Missing share page");
        expect(anonymousPage.props.token).toBe(token);
        expect(anonymousPage.props).not.toHaveProperty("location");
        cookieToken = viewerToken;
        const trustedPage = await sharePage({ params: Promise.resolve({ token }) });
        expect(isValidElement<{ token: string }>(trustedPage)).toBe(true);
        if (!isValidElement<{ token: string }>(trustedPage)) throw new Error("Missing share page");
        expect(trustedPage.props.token).toBe(token);
        expect(trustedPage.props).not.toHaveProperty("location");

        await db.userSave.update({
          where: { userId_locationId: { userId: owner.id, locationId: location.id } },
          data: { visibility: "public" },
        });
        const { share: publicShare } = await get(reverseViewerToken);
        expect(publicShare.view).toBe("full");
        expect(publicShare.siteAssessment.lighting).toBe("Assessment lighting");
        expect(publicShare.contactPerson).toBeNull();
        expect(publicShare.contacts).toEqual([]);
        process.env.FEATURE_SITE_ASSESSMENT_READS = "false";
        const { share: flagOff } = await get(viewerToken);
        expect(flagOff.view).toBe("full");
        expect(flagOff).not.toHaveProperty("siteAssessment");

        await db.userSave.update({
          where: { userId_locationId: { userId: owner.id, locationId: location.id } },
          data: { visibility: "private" },
        });
        expect((await get(viewerToken)).code).toBe("SHARE_LINK_UNAVAILABLE");
        await db.userSave.delete({
          where: { userId_locationId: { userId: owner.id, locationId: location.id } },
        });
        expect((await get(viewerToken)).code).toBe("SHARE_LINK_UNAVAILABLE");
        expect((await get(ownerToken)).code).toBe("SHARE_LINK_UNAVAILABLE");

        await db.user.update({ where: { id: admin.id }, data: { termsVersion: null } });
        const termsResponse = await resolveShare(request(`/api/share/${token}`, adminToken), {
          params: Promise.resolve({ token }),
        });
        expect(termsResponse.status).toBe(403);
        cookieToken = adminToken;
        const termsPage = await sharePage({ params: Promise.resolve({ token }) });
        if (!isValidElement<{ token: string }>(termsPage)) throw new Error("Missing share page");
        expect(termsPage.props).not.toHaveProperty("location");
      } finally {
        cookieToken = null;
        await db.userFollow.deleteMany({
          where: { followerId: viewer.id, followingId: owner.id },
        });
        if (previousFlag === undefined) delete process.env.FEATURE_SITE_ASSESSMENT_READS;
        else process.env.FEATURE_SITE_ASSESSMENT_READS = previousFlag;
      }
    });

    it("does not grant access or reveal protected fields to invalid sessions", async () => {
      const inactiveToken = await sessionFor(viewer, false);
      const deletedToken = await sessionFor(viewer);
      await db.session.delete({ where: { token: deletedToken } });
      const expiredToken = await sessionFor(viewer);
      await db.session.update({
        where: { token: expiredToken },
        data: { expiresAt: new Date(0) },
      });
      const mismatchedToken = jwt.sign({ userId: viewer.id }, testSecret, {
        expiresIn: "1h",
        jwtid: randomUUID(),
      });
      await db.session.create({
        data: {
          token: mismatchedToken,
          userId: owner.id,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      for (const token of [
        inactiveToken,
        deletedToken,
        expiredToken,
        mismatchedToken,
      ]) {
        const response = await profileLocations(token);
        const body = await response.json();
        expect(
          body.locations.map(
            (save: { location: { name: string } }) => save.location.name,
          ),
        ).toEqual(["Owner Public"]);
        expect(JSON.stringify(body)).not.toContain("Private Contact");
        expect(JSON.stringify(body)).not.toContain("Private Entrance");
      }
    });

    it("surfaces session-validation failures instead of returning personalized data", async () => {
      const sessionLookup = vi
        .spyOn(db.session, "findFirst")
        .mockRejectedValueOnce(new Error("Database unavailable"));
      try {
        const response = await profileLocations(viewerToken);
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({
          code: "SERVICE_UNAVAILABLE",
        });
      } finally {
        sessionLookup.mockRestore();
      }
    });

    it("rejects legacy values instead of silently applying them", async () => {
      const save = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: publicLocation.id },
      });
      for (const value of ["unlisted", "followers", "unknown"]) {
        const response = await updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ visibility: value }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        );
        expect(response.status).toBe(400);
      }
      expect(
        (await db.userSave.findUniqueOrThrow({ where: { id: save.id } }))
          .visibility,
      ).toBe("public");
      const response = await updateVisibility(
        request(`/api/v1/locations/${save.id}/visibility`, ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visibility: "following",
            expectedVisibilityVersion: save.visibilityVersion,
          }),
        }),
        { params: Promise.resolve({ id: String(save.id) }) },
      );
      expect(response.status).toBe(200);
      expect(
        (await db.userSave.findUniqueOrThrow({ where: { id: save.id } }))
          .visibility,
      ).toBe("following");
    });

    it("reports the active visibility policy and rejects stale policy updates", async () => {
      const location = await saveLocation(owner, "Policy confirmation", "private");
      const save = await db.userSave.findUniqueOrThrow({
        where: { userId_locationId: { userId: owner.id, locationId: location.id } },
      });
      const listPolicy = async () => {
        const response = await listShares(
          request(`/api/locations/${location.id}/share`, ownerToken),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        return (await response.json()).visibilityPolicy;
      };
      const changeVisibility = (expectedVisibilityPolicy?: string) =>
        updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              visibility: "following",
              expectedVisibilityVersion: save.visibilityVersion,
              ...(expectedVisibilityPolicy && { expectedVisibilityPolicy }),
            }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        );
      try {
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
        expect(await listPolicy()).toBe("people_i_follow");
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "true");
        expect(await listPolicy()).toBe("followers");
        vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "true");
        expect(await listPolicy()).toBe("approved_followers");
        const stale = await changeVisibility("people_i_follow");
        expect(stale.status).toBe(409);
        expect((await stale.json()).code).toBe("VISIBILITY_POLICY_CHANGED");
        expect((await db.userSave.findUniqueOrThrow({ where: { id: save.id } })).visibility).toBe("private");
        const invalid = await changeVisibility("invalid");
        expect(invalid.status).toBe(400);
        expect((await invalid.json()).code).toBe("INVALID_VISIBILITY_POLICY");
        const updated = await changeVisibility("approved_followers");
        expect(updated.status).toBe(200);
        expect((await updated.json()).visibility).toBe("following");
      } finally {
        vi.stubEnv("FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS", "false");
        vi.stubEnv("FEATURE_FOLLOW_APPROVAL", "false");
        await db.location.delete({ where: { id: location.id } });
      }
    });

    it("creates saves with the selected visibility and defaults to private", async () => {
      for (const [visibility, expected] of [
        ["following", "following"],
        [undefined, "private"],
      ] as const) {
        const response = await createLocation(
          request("/api/locations", ownerToken, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              placeId: randomUUID(),
              name: "New location",
              address: "Test address",
              lat: 1,
              lng: 1,
              visibility,
            }),
          }),
        );
        expect(response.status).toBe(201);
        expect((await response.json()).userSave).toMatchObject({
          visibility: expected,
          visibilityVersion: 0,
        });
      }

      const invalid = await createLocation(
        request("/api/locations", ownerToken, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            placeId: randomUUID(),
            name: "Invalid location",
            address: "Test address",
            lat: 1,
            lng: 1,
            visibility: "unlisted",
          }),
        }),
      );
      expect(invalid.status).toBe(400);
      expect(
        await db.location.count({ where: { name: "Invalid location" } }),
      ).toBe(0);
    });

    it("updates an existing save through the location editing endpoint", async () => {
      const location = await saveLocation(owner, "Edit visibility", "private");
      const save = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: location.id },
      });
      const response = await updateLocation(
        request(`/api/locations/${location.id}`, ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visibility: "following",
            expectedVisibilityVersion: 0,
            expectedUserSaveId: save.id,
          }),
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(response.status).toBe(200);
      expect((await response.json()).userSave.visibility).toBe("following");
      expect(
        (
          await db.userSave.findFirstOrThrow({
            where: { userId: owner.id, locationId: location.id },
          })
        ).visibility,
      ).toBe("following");
    });

    for (const endpoint of ["location", "visibility"] as const) {
      async function patchSave(
        locationId: number,
        saveId: number,
        body: Record<string, unknown>,
      ) {
        const path =
          endpoint === "location"
            ? `/api/locations/${locationId}`
            : `/api/v1/locations/${saveId}/visibility`;
        return (endpoint === "location" ? updateLocation : updateVisibility)(
          request(path, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(endpoint === "location" && { expectedUserSaveId: saveId }),
              ...body,
            }),
          }),
          {
            params: Promise.resolve({
              id: String(endpoint === "location" ? locationId : saveId),
            }),
          },
        );
      }

      it(`${endpoint}: rejects missing/invalid versions without modifying any fields`, async () => {
        const location = await saveLocation(owner, "Precondition", "private");
        const save = await db.userSave.findFirstOrThrow({
          where: { userId: owner.id, locationId: location.id },
        });
        for (const version of [
          undefined,
          null,
          -1,
          0.5,
          "0",
          true,
          {},
          Number.MAX_SAFE_INTEGER + 1,
        ]) {
          const response = await patchSave(location.id, save.id, {
            visibility: "public",
            expectedVisibilityVersion: version,
            name: "Must not change",
            caption: "Must not change",
          });
          expect(response.status).toBe(version === undefined ? 428 : 400);
          expect(await response.json()).toMatchObject({
            code:
              version === undefined
                ? "VISIBILITY_VERSION_REQUIRED"
                : "INVALID_VISIBILITY_VERSION",
          });
        }
        for (const version of [2_147_483_648, Number.MAX_SAFE_INTEGER]) {
          expect(
            (
              await patchSave(location.id, save.id, {
                visibility: "public",
                expectedVisibilityVersion: version,
              })
            ).status,
          ).toBe(409);
        }
        expect(
          await db.location.findUniqueOrThrow({ where: { id: location.id } }),
        ).toEqual(location);
        expect(
          await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
        ).toEqual(save);
      });

      it(`${endpoint}: rejects a timed-out replay and stale writes, including same-value writes`, async () => {
        const location = await saveLocation(owner, "Retry", "private");
        const save = await db.userSave.findFirstOrThrow({
          where: { userId: owner.id, locationId: location.id },
        });
        const first = await patchSave(location.id, save.id, {
          visibility: "public",
          expectedVisibilityVersion: 0,
        });
        expect(first.status).toBe(200);
        const firstBody = await first.json();
        expect(
          endpoint === "location" ? firstBody.userSave : firstBody,
        ).toMatchObject({
          visibility: "public",
          visibilityVersion: 1,
        });
        const replay = await patchSave(location.id, save.id, {
          visibility: "public",
          expectedVisibilityVersion: 0,
        });
        expect(replay.status).toBe(409);
        expect(await replay.json()).toMatchObject({
          code: "VISIBILITY_CONFLICT",
        });
        // An explicit retry uses the version freshly fetched by the client.
        const refreshed = await db.userSave.findUniqueOrThrow({
          where: { id: save.id },
        });
        expect(
          (
            await patchSave(location.id, save.id, {
              visibility: "private",
              expectedVisibilityVersion: refreshed.visibilityVersion,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await patchSave(location.id, save.id, {
              visibility: "public",
              expectedVisibilityVersion: 1,
            })
          ).status,
        ).toBe(409);
        expect(
          await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
        ).toMatchObject({
          visibility: "private",
          visibilityVersion: 2,
        });
      });

      it(`${endpoint}: treats an exhausted Int version as a conflict without overflow`, async () => {
        const location = await saveLocation(
          owner,
          "Exhausted version",
          "private",
        );
        const save = await db.userSave.findFirstOrThrow({
          where: { userId: owner.id, locationId: location.id },
        });
        const exhausted = await db.userSave.update({
          where: { id: save.id },
          data: { visibilityVersion: 2_147_483_647 },
        });
        const response = await patchSave(location.id, save.id, {
          visibility: "public",
          expectedVisibilityVersion: 2_147_483_647,
          name: "Must not change",
          caption: "Must not change",
        });
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          code: "VISIBILITY_CONFLICT",
        });
        expect(
          await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
        ).toEqual(exhausted);
        expect(
          await db.location.findUniqueOrThrow({ where: { id: location.id } }),
        ).toEqual(location);
      });

      it(`${endpoint}: an older in-flight request cannot overwrite a newer committed privacy change`, async () => {
        const location = await saveLocation(owner, "Out of order", "following");
        const save = await db.userSave.findFirstOrThrow({
          where: { userId: owner.id, locationId: location.id },
        });
        let resume!: () => void;
        let reached!: () => void;
        const paused = new Promise<void>((resolve) => {
          reached = resolve;
        });
        const barrier = new Promise<void>((resolve) => {
          resume = resolve;
        });
        // Delay only the older request after its real database read. The newer
        // request commits first; no ORM writes or transactions are mocked.
        const delaySnapshot = async <T>(snapshot: T) => {
          reached();
          await barrier;
          return snapshot;
        };
        const locationRead = db.location.findUnique.bind(db.location);
        const saveRead = db.userSave.findUnique.bind(db.userSave);
        const read =
          endpoint === "location"
            ? vi
                .spyOn(db.location, "findUnique")
                .mockImplementationOnce(((args) =>
                  locationRead(args).then(
                    delaySnapshot,
                  )) as typeof db.location.findUnique)
            : vi
                .spyOn(db.userSave, "findUnique")
                .mockImplementationOnce(((args) =>
                  saveRead(args).then(
                    delaySnapshot,
                  )) as typeof db.userSave.findUnique);
        let older: Promise<Response> | undefined;
        try {
          older = patchSave(location.id, save.id, {
            visibility: "public",
            expectedVisibilityVersion: 0,
            name: "Stale name",
          });
          await paused;
          expect(
            (
              await patchSave(location.id, save.id, {
                visibility: "private",
                expectedVisibilityVersion: 0,
              })
            ).status,
          ).toBe(200);
          resume();
          expect((await older).status).toBe(409);
          expect(
            await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
          ).toMatchObject({
            visibility: "private",
            visibilityVersion: 1,
          });
          expect(
            (
              await db.location.findUniqueOrThrow({
                where: { id: location.id },
              })
            ).name,
          ).toBe("Out of order");
        } finally {
          resume();
          await older;
          read.mockRestore();
        }
      });
    }

    it("rolls back all location and save metadata on a visibility conflict", async () => {
      const location = await saveLocation(owner, "Atomic rollback", "private");
      const save = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: location.id },
      });
      const response = await updateLocation(
        request(`/api/locations/${location.id}`, ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visibility: "public",
            expectedVisibilityVersion: 1,
            expectedUserSaveId: save.id,
            name: "Must roll back",
            address: "Must roll back",
            details: "Must roll back",
            caption: "Must roll back",
            tags: ["rollback"],
            isFavorite: true,
            color: "#123456",
            personalRating: 5,
          }),
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "VISIBILITY_CONFLICT",
      });
      expect(
        await db.location.findUniqueOrThrow({ where: { id: location.id } }),
      ).toEqual(location);
      expect(
        await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
      ).toEqual(save);

      const metadataOnly = await updateLocation(
        request(`/api/locations/${location.id}`, ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ caption: "Metadata only" }),
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(metadataOnly.status).toBe(200);
      expect((await metadataOnly.json()).userSave).toMatchObject({
        caption: "Metadata only",
        visibilityVersion: 0,
      });
    });

    it("allows exactly one competing write across the two endpoints", async () => {
      const location = await saveLocation(
        owner,
        "Competing writes",
        "following",
      );
      const save = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: location.id },
      });
      const responses = await Promise.all([
        updateLocation(
          request(`/api/locations/${location.id}`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              visibility: "public",
              expectedVisibilityVersion: 0,
              expectedUserSaveId: save.id,
              name: "Winner's name",
            }),
          }),
          { params: Promise.resolve({ id: String(location.id) }) },
        ),
        updateVisibility(
          request(`/api/v1/locations/${save.id}/visibility`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              visibility: "private",
              expectedVisibilityVersion: 0,
            }),
          }),
          { params: Promise.resolve({ id: String(save.id) }) },
        ),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 409,
      ]);
      expect(
        await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
      ).toMatchObject({
        visibility: responses[0].status === 200 ? "public" : "private",
        visibilityVersion: 1,
      });
      expect(
        (await db.location.findUniqueOrThrow({ where: { id: location.id } }))
          .name,
      ).toBe(
        responses[0].status === 200 ? "Winner's name" : "Competing writes",
      );
    });

    it("requires a valid save identity before a location visibility write", async () => {
      const location = await saveLocation(
        owner,
        "Identity precondition",
        "private",
      );
      const save = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: location.id },
      });
      for (const expectedUserSaveId of [
        undefined,
        null,
        0,
        -1,
        0.5,
        "1",
        false,
        {},
        Number.MAX_SAFE_INTEGER + 1,
      ]) {
        const response = await updateLocation(
          request(`/api/locations/${location.id}`, ownerToken, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              visibility: "public",
              expectedVisibilityVersion: 0,
              expectedUserSaveId,
              name: "Must not change",
              caption: "Must not change",
            }),
          }),
          { params: Promise.resolve({ id: String(location.id) }) },
        );
        expect(response.status).toBe(
          expectedUserSaveId === undefined ? 428 : 400,
        );
        expect(await response.json()).toMatchObject({
          code:
            expectedUserSaveId === undefined
              ? "USER_SAVE_ID_REQUIRED"
              : "INVALID_USER_SAVE_ID",
        });
      }
      expect(
        await db.location.findUniqueOrThrow({ where: { id: location.id } }),
      ).toEqual(location);
      expect(
        await db.userSave.findUniqueOrThrow({ where: { id: save.id } }),
      ).toEqual(save);
    });

    it("does not apply an old save's version-zero visibility choice to its replacement", async () => {
      const location = await saveLocation(owner, "Recreated save", "private");
      const oldSave = await db.userSave.findFirstOrThrow({
        where: { userId: owner.id, locationId: location.id },
      });
      const delayedBody = {
        visibility: "public",
        expectedVisibilityVersion: oldSave.visibilityVersion,
        expectedUserSaveId: oldSave.id,
        name: "Stale name",
        caption: "Stale caption",
        isFavorite: true,
      };
      await db.userSave.delete({ where: { id: oldSave.id } });
      const replacement = await db.userSave.create({
        data: {
          userId: owner.id,
          locationId: location.id,
          visibility: "private",
        },
      });
      expect(replacement.id).not.toBe(oldSave.id);
      expect(replacement.visibilityVersion).toBe(0);
      const response = await updateLocation(
        request(`/api/locations/${location.id}`, ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(delayedBody),
        }),
        { params: Promise.resolve({ id: String(location.id) }) },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "VISIBILITY_CONFLICT",
      });
      expect(
        await db.location.findUniqueOrThrow({ where: { id: location.id } }),
      ).toEqual(location);
      expect(
        await db.userSave.findUniqueOrThrow({ where: { id: replacement.id } }),
      ).toEqual(replacement);
    });

    it("rejects obsolete account-wide updates while preserving other privacy settings", async () => {
      const legacy = await updateProfile(
        request("/api/v1/users/me", ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            showSavedLocations: "private",
            showLocation: false,
          }),
        }),
      );
      expect(legacy.status).toBe(400);
      expect(await legacy.json()).toMatchObject({ code: "SETTING_REMOVED" });
      expect(
        (await db.user.findUniqueOrThrow({ where: { id: owner.id } }))
          .showLocation,
      ).toBe(true);

      const current = await updateProfile(
        request("/api/v1/users/me", ownerToken, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ showLocation: false }),
        }),
      );
      expect(current.status).toBe(200);
      expect(
        (await db.user.findUniqueOrThrow({ where: { id: owner.id } }))
          .showLocation,
      ).toBe(false);
    });
  },
);
