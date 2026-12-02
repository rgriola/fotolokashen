import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const knownValues = new Set([
  "public",
  "private",
  "unlisted",
  "followers",
  "following",
]);

async function main() {
  const [visibilityCounts, accountCounts, potentiallyExposedSaves] =
    await Promise.all([
      prisma.userSave.groupBy({
        by: ["visibility"],
        _count: { _all: true },
        orderBy: { visibility: "asc" },
      }),
      prisma.user.groupBy({
        by: ["showSavedLocations"],
        _count: { _all: true },
        orderBy: { showSavedLocations: "asc" },
      }),
      prisma.userSave.count({
        where: {
          visibility: { in: ["public", "following"] },
          user: { showSavedLocations: { not: "public" } },
        },
      }),
    ]);

  console.log("Save visibility counts:");
  for (const row of visibilityCounts) {
    console.log(`  ${JSON.stringify(row.visibility)}: ${row._count._all}`);
  }
  console.log("Account-wide saved-location settings:");
  for (const row of accountCounts) {
    console.log(
      `  ${JSON.stringify(row.showSavedLocations)}: ${row._count._all}`,
    );
  }
  console.log(
    `Saves potentially exposed by removing the account setting: ${potentiallyExposedSaves}`,
  );
  const invalid = visibilityCounts.some(
    (row) => !knownValues.has(row.visibility),
  );
  if (invalid || potentiallyExposedSaves > 0) {
    console.error(
      "Audit failed. Resolve the reported values before migrating.",
    );
    process.exitCode = 1;
  } else {
    console.log("Audit passed. No changes were made.");
  }
}

main()
  .catch((error) => {
    console.error("Visibility audit failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
