import { metric } from "@vercel/functions";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  approvedFollowerLocationAccessEnabled,
  locationPrivacyCeilingsEnabled,
} from "@/lib/location-visibility";
import type { BoundsFilter } from "@/lib/api-middleware";
import type { PublicUser } from "@/types/user";

type LocationViewer = Pick<PublicUser, "id" | "isAdmin"> | null;

export async function visibleCreatorLocationIds(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: LocationViewer,
): Promise<Set<number>> {
  const ids = new Set<number>();
  for (let offset = 0; offset < locations.length; offset += 500) {
    const batch = locations.slice(offset, offset + 500);
    if (viewer) {
      const access = await locationReadAccess(batch, viewer);
      for (const id of access.assessmentIds) ids.add(id);
    } else {
      const saves = await prisma.userSave.findMany({
        where: {
          visibility: "public",
          ...(locationPrivacyCeilingsEnabled() && {
            user: { profileVisibility: "public" },
          }),
          OR: batch.map((location) => ({
            locationId: location.id,
            userId: location.createdBy,
          })),
        },
        select: { locationId: true },
      });
      for (const save of saves) ids.add(save.locationId);
    }
  }
  return ids;
}

function creatorAccessSql(viewer: LocationViewer, publicOnly = false) {
  if (locationPrivacyCeilingsEnabled()) {
    const publicOnlyAccess = Prisma.sql`EXISTS (
      SELECT 1 FROM "user_saves" AS creator_save
      JOIN "users" AS creator ON creator."id" = creator_save."userId"
      WHERE creator_save."locationId" = location."id"
        AND creator_save."userId" = location."createdBy"
        AND creator_save."visibility" = 'public'
        AND creator."profileVisibility" = 'public'
    )`;
    if (publicOnly || !viewer) return publicOnlyAccess;
    return Prisma.sql`(
      location."createdBy" = ${viewer.id}
      OR EXISTS (
        SELECT 1 FROM "user_saves" AS creator_save
        JOIN "users" AS creator ON creator."id" = creator_save."userId"
        WHERE creator_save."locationId" = location."id"
          AND creator_save."userId" = location."createdBy"
          AND creator."profileVisibility" IN ('public', 'followers')
          AND creator_save."visibility" IN ('public', 'following')
          AND (
            (creator."profileVisibility" = 'public' AND creator_save."visibility" = 'public')
            OR EXISTS (
              SELECT 1 FROM "user_follows" AS creator_follow
              WHERE creator_follow."followingId" = location."createdBy"
                AND creator_follow."followerId" = ${viewer.id}
            )
          )
      )
    )`;
  }
  const publicSave = Prisma.sql`EXISTS (
    SELECT 1 FROM "user_saves" AS creator_save
    WHERE creator_save."locationId" = location."id"
      AND creator_save."userId" = location."createdBy"
      AND creator_save."visibility" = 'public'
  )`;
  if (publicOnly || !viewer) return publicSave;
  return Prisma.sql`(
    ${viewer.isAdmin} OR location."createdBy" = ${viewer.id}
    OR ${publicSave}
    OR EXISTS (
      SELECT 1 FROM "user_saves" AS creator_save
      JOIN "user_follows" AS creator_follow
        ON creator_follow."followingId" = location."createdBy"
        AND creator_follow."followerId" = ${viewer.id}
      WHERE creator_save."locationId" = location."id"
        AND creator_save."userId" = location."createdBy"
        AND creator_save."visibility" = 'following'
    )
  )`;
}

function saverAccountAccessSql(viewer: LocationViewer, publicOnly = false) {
  if (!locationPrivacyCeilingsEnabled()) return Prisma.sql`TRUE`;
  const publicAccount = Prisma.sql`EXISTS (
    SELECT 1 FROM "users" AS saver
    WHERE saver."id" = saved."userId" AND saver."profileVisibility" = 'public'
  )`;
  if (publicOnly || !viewer) return publicAccount;
  return Prisma.sql`(
    saved."userId" = ${viewer.id}
    OR ${publicAccount}
    OR EXISTS (
      SELECT 1 FROM "users" AS saver
      JOIN "user_follows" AS saver_follow ON saver_follow."followingId" = saver."id"
      WHERE saver."id" = saved."userId"
        AND saver."profileVisibility" = 'followers'
        AND saver_follow."followerId" = ${viewer.id}
    )
  )`;
}

export async function visiblePublicSaveCount(userId: number): Promise<number> {
  const startedAt = performance.now();
  try {
    const rows = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*) AS count FROM "user_saves" AS saved
      JOIN "locations" AS location ON location."id" = saved."locationId"
      WHERE saved."userId" = ${userId} AND saved."visibility" = 'public'
        AND ${saverAccountAccessSql(null, true)}
        AND ${creatorAccessSql(null)}
    `;
    metric("location.profile_visibility_checks", 1, { outcome: "success" });
    return Number(rows[0].count);
  } catch (error) {
    metric("location.profile_visibility_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("location.profile_visibility_duration_ms", performance.now() - startedAt);
  }
}

export async function visibleSocialFeedPageIds(
  viewer: NonNullable<LocationViewer>,
  options: {
    feed: "public" | "friends";
    type: string | null;
    bounds: BoundsFilter | null;
    cursor: number | undefined;
    limit: number;
  },
): Promise<number[]> {
  const saverFilter = options.feed === "public"
    ? Prisma.sql`saved."visibility" = 'public'`
    : Prisma.sql`saved."userId" <> ${viewer.id}
      AND saved."visibility" IN ('public', 'following')
      AND EXISTS (
        SELECT 1 FROM "user_follows" AS saver_follow
        WHERE saver_follow."followerId" = ${viewer.id}
          AND saver_follow."followingId" = saved."userId"
      )`;
  const typeFilter = options.type
    ? Prisma.sql`AND location."type" = ${options.type}`
    : Prisma.empty;
  const bounds = options.bounds;
  const boundsFilter = bounds
    ? Prisma.sql`AND location."lat" BETWEEN ${bounds.lat.gte} AND ${bounds.lat.lte}
      AND location."lng" BETWEEN ${bounds.lng.gte} AND ${bounds.lng.lte}`
    : Prisma.empty;
  const cursorFilter = options.cursor
    ? Prisma.sql`AND (saved."savedAt", saved."id") < (
      SELECT cursor_save."savedAt", cursor_save."id"
      FROM "user_saves" AS cursor_save WHERE cursor_save."id" = ${options.cursor}
    )`
    : Prisma.empty;
  const startedAt = performance.now();
  try {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      SELECT saved."id" FROM "user_saves" AS saved
      JOIN "locations" AS location ON location."id" = saved."locationId"
      WHERE ${saverFilter}
        AND ${saverAccountAccessSql(viewer, options.feed === "public")}
        AND ${creatorAccessSql(viewer, options.feed === "public")}
        ${typeFilter} ${boundsFilter} ${cursorFilter}
      ORDER BY saved."savedAt" DESC, saved."id" DESC
      LIMIT ${options.limit}
    `;
    metric("location.social_visibility_checks", 1, { outcome: "success", feed: options.feed });
    return rows.map(({ id }) => id);
  } catch (error) {
    metric("location.social_visibility_checks", 1, { outcome: "error", feed: options.feed });
    throw error;
  } finally {
    metric("location.social_visibility_duration_ms", performance.now() - startedAt, { feed: options.feed });
  }
}

export async function visibleProfileSavePage(
  viewer: LocationViewer,
  userId: number,
  offset: number,
  limit: number,
): Promise<{ ids: number[]; total: number }> {
  const saverAccess = viewer
    ? Prisma.sql`(saved."visibility" = 'public' OR saved."userId" = ${viewer.id}
      OR (saved."visibility" = 'following' AND EXISTS (
        SELECT 1 FROM "user_follows" AS saver_follow
        WHERE saver_follow."followerId" = ${viewer.id}
          AND saver_follow."followingId" = saved."userId"
      )))`
    : Prisma.sql`saved."visibility" = 'public'`;
  const where = Prisma.sql`saved."userId" = ${userId}
    AND ${saverAccess} AND ${saverAccountAccessSql(viewer)} AND ${creatorAccessSql(viewer)}`;
  const startedAt = performance.now();
  try {
    const [rows, counts] = await prisma.$transaction([
      prisma.$queryRaw<{ id: number }[]>`
        SELECT saved."id" FROM "user_saves" AS saved
        JOIN "locations" AS location ON location."id" = saved."locationId"
        WHERE ${where}
        ORDER BY location."createdAt" DESC, saved."id" DESC
        LIMIT ${limit} OFFSET ${offset}
      `,
      prisma.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) AS count FROM "user_saves" AS saved
        JOIN "locations" AS location ON location."id" = saved."locationId"
        WHERE ${where}
      `,
    ]);
    metric("location.profile_visibility_checks", 1, { outcome: "success" });
    return { ids: rows.map(({ id }) => id), total: Number(counts[0].count) };
  } catch (error) {
    metric("location.profile_visibility_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("location.profile_visibility_duration_ms", performance.now() - startedAt);
  }
}

export async function locationReadAccess(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: Pick<PublicUser, "id" | "isAdmin">,
): Promise<{ assessmentIds: Set<number>; contactIds: Set<number> }> {
  const direction = (locationPrivacyCeilingsEnabled() || approvedFollowerLocationAccessEnabled())
    ? "viewer-follows-creator"
    : "creator-follows-viewer";
  const startedAt = performance.now();
  try {
    const ceilingEnabled = locationPrivacyCeilingsEnabled();
    const ownIds = locations
      .filter((location) => (!ceilingEnabled && viewer.isAdmin) || location.createdBy === viewer.id)
      .map((location) => location.id);
    const assessmentIds = new Set(ownIds);
    const contactIds = new Set(ownIds);
    const otherLocations = locations.filter(
      (location) => !assessmentIds.has(location.id),
    );

    if (otherLocations.length > 0) {
      const creatorSaves = await prisma.userSave.findMany({
        where: {
          OR: otherLocations.map((location) => ({
            locationId: location.id,
            userId: location.createdBy,
          })),
          visibility: { in: ["public", "following"] },
        },
        select: {
          locationId: true,
          visibility: true,
          user: {
            select: {
              profileVisibility: true,
              following:
                direction === "creator-follows-viewer"
                  ? {
                      where: { followingId: viewer.id },
                      select: { id: true },
                      take: 1,
                    }
                  : false,
              followers:
                direction === "viewer-follows-creator"
                  ? {
                      where: { followerId: viewer.id },
                      select: { id: true },
                      take: 1,
                    }
                  : false,
            },
          },
        },
      });

      for (const save of creatorSaves) {
        const trusted =
          direction === "creator-follows-viewer"
            ? save.user.following.length > 0
            : save.user.followers.length > 0;
        if (ceilingEnabled && (
          !["public", "followers"].includes(save.user.profileVisibility) ||
          (save.user.profileVisibility === "followers" && !trusted)
        )) continue;
        if (save.visibility === "public" || trusted) {
          assessmentIds.add(save.locationId);
        }
        if (trusted) contactIds.add(save.locationId);
      }
    }

    metric("location.read_access_checks", 1, { outcome: "success" });
    return { assessmentIds, contactIds };
  } catch (error) {
    metric("location.read_access_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric("location.read_access_duration_ms", performance.now() - startedAt);
  }
}

export async function visibleUserSavePageIds(
  viewer: Pick<PublicUser, "id" | "isAdmin">,
  options: {
    sort: string;
    order: "asc" | "desc";
    type: string | null;
    bounds: BoundsFilter | null;
    cursor: number | undefined;
    limit: number;
  },
): Promise<number[]> {
  const sortColumn =
    options.sort === "name"
      ? Prisma.sql`location."name"`
      : options.sort === "rating"
        ? Prisma.sql`location."rating"`
        : Prisma.sql`saved."savedAt"`;
  const order = options.order === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const typeFilter = options.type
    ? Prisma.sql`AND location."type" = ${options.type}`
    : Prisma.empty;
  const bounds = options.bounds;
  const boundsFilter = bounds
    ? Prisma.sql`AND location."lat" BETWEEN ${bounds.lat.gte} AND ${bounds.lat.lte}
                 AND location."lng" BETWEEN ${bounds.lng.gte} AND ${bounds.lng.lte}`
    : Prisma.empty;
  const cursorFilter = options.cursor
    ? Prisma.sql`AND ranked.position > COALESCE(
        (SELECT cursor_row.position FROM ranked AS cursor_row WHERE cursor_row.id = ${options.cursor}),
        9223372036854775807
      )`
    : Prisma.empty;
  const startedAt = performance.now();
  try {
    const visible = await prisma.$queryRaw<{ id: number }[]>`
      WITH ranked AS (
        SELECT saved."id", saved."locationId", location."createdBy",
          ROW_NUMBER() OVER (ORDER BY ${sortColumn} ${order}, saved."id" ${order}) AS position
        FROM "user_saves" AS saved
        JOIN "locations" AS location ON location."id" = saved."locationId"
        WHERE saved."userId" = ${viewer.id}
        ${typeFilter}
        ${boundsFilter}
      )
      SELECT ranked."id"
      FROM ranked
      JOIN "locations" AS location ON location."id" = ranked."locationId"
      WHERE ${locationPrivacyCeilingsEnabled() ? creatorAccessSql(viewer) : Prisma.sql`(
        ${viewer.isAdmin} OR ranked."createdBy" = ${viewer.id}
        OR EXISTS (
          SELECT 1
          FROM "user_saves" AS creator_save
          WHERE creator_save."locationId" = ranked."locationId"
            AND creator_save."userId" = ranked."createdBy"
            AND (
              creator_save."visibility" = 'public'
              OR (
                creator_save."visibility" = 'following'
                AND EXISTS (
                  SELECT 1
                  FROM "user_follows" AS follow
                  WHERE follow."followerId" = ${viewer.id}
                    AND follow."followingId" = ranked."createdBy"
                )
              )
            )
        )
      )`}
      ${cursorFilter}
      ORDER BY ranked.position
      LIMIT ${options.limit}
    `;
    metric("location.saved_visibility_checks", 1, { outcome: "success" });
    return visible.map(({ id }) => id);
  } catch (error) {
    metric("location.saved_visibility_checks", 1, { outcome: "error" });
    throw error;
  } finally {
    metric(
      "location.saved_visibility_duration_ms",
      performance.now() - startedAt,
    );
  }
}

export function redactLocationContacts<
  T extends { contactPerson: string | null; contactPhone: string | null },
>(location: T, canViewContacts: boolean) {
  return {
    ...location,
    contactPerson: canViewContacts ? location.contactPerson : null,
    contactPhone: canViewContacts ? location.contactPhone : null,
  };
}
