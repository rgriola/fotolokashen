import { metric } from "@vercel/functions";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { approvedFollowerLocationAccessEnabled } from "@/lib/location-visibility";
import type { BoundsFilter } from "@/lib/api-middleware";
import type { PublicUser } from "@/types/user";

export async function locationReadAccess(
  locations: ReadonlyArray<{ id: number; createdBy: number }>,
  viewer: Pick<PublicUser, "id" | "isAdmin">,
): Promise<{ assessmentIds: Set<number>; contactIds: Set<number> }> {
  const direction = approvedFollowerLocationAccessEnabled()
    ? "viewer-follows-creator"
    : "creator-follows-viewer";
  const startedAt = performance.now();
  try {
    const ownIds = locations
      .filter((location) => viewer.isAdmin || location.createdBy === viewer.id)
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
      WHERE (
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
      )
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
