import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.SITE_ASSESSMENT_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("site assessment (isolated PostgreSQL)", () => {
  let db: PrismaClient;
  let userId: number | undefined;

  beforeAll(async () => {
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
  });

  afterAll(async () => {
    try {
      if (userId !== undefined) {
        await db.user.delete({ where: { id: userId } });
      }
    } finally {
      await db?.$disconnect();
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
});
