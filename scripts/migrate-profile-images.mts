import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { relativeProfileImage } from "../src/lib/storage/profile-images.ts";

type Field = "avatar" | "bannerImage";
type Candidate = {
  userId: number;
  field: Field;
  original: string;
  relative: string;
};

export function planProfileImageMigration(
  users: Array<{
    id: number;
    avatar: string | null;
    bannerImage: string | null;
  }>,
  endpoint: string,
) {
  const candidates: Candidate[] = [];
  const counts = {
    empty: 0,
    alreadyRelative: 0,
    externalOrUnrecognized: 0,
    candidates: 0,
  };
  for (const user of users) {
    for (const field of ["avatar", "bannerImage"] as const) {
      const value = user[field];
      if (!value) {
        counts.empty++;
      } else if (value.startsWith("/") && !value.startsWith("//")) {
        counts.alreadyRelative++;
      } else {
        const relative = relativeProfileImage(value, endpoint);
        if (relative === value) {
          counts.externalOrUnrecognized++;
        } else {
          counts.candidates++;
          candidates.push({
            userId: user.id,
            field,
            original: value,
            relative,
          });
        }
      }
    }
  }
  return { candidates, counts };
}

function configuration() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const targetArg = args.find((arg) => arg.startsWith("--target="));
  const confirmation = args.find((arg) => arg.startsWith("--confirm-target="));
  if (
    !targetArg ||
    !["--target=development", "--target=production"].includes(targetArg) ||
    args.some(
      (arg) => arg !== targetArg && arg !== "--apply" && arg !== confirmation,
    ) ||
    (apply && !confirmation) ||
    (!apply && confirmation)
  ) {
    throw new Error(
      "Use --target=development|production; add --apply --confirm-target=<fingerprint> after reviewing the dry run.",
    );
  }

  const databaseUrl = process.env.DATABASE_URL;
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT;
  if (!databaseUrl || !endpoint) {
    throw new Error("DATABASE_URL and IMAGEKIT_URL_ENDPOINT are required.");
  }
  const database = new URL(databaseUrl);
  const imageKit = new URL(endpoint);
  if (
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    imageKit.protocol !== "https:" ||
    imageKit.username ||
    imageKit.password ||
    imageKit.search ||
    imageKit.hash
  ) {
    throw new Error("Invalid database URL or ImageKit endpoint.");
  }
  const identity = `${database.hostname.replace("-pooler.", ".")}:${database.port || "5432"}${database.pathname}`;
  const fingerprint = createHash("sha256")
    .update(identity)
    .digest("hex")
    .slice(0, 12);
  if (apply && confirmation !== `--confirm-target=${fingerprint}`) {
    throw new Error(
      "Database fingerprint does not match the reviewed dry run.",
    );
  }
  return {
    databaseUrl,
    endpoint,
    target: targetArg.slice("--target=".length),
    fingerprint,
    apply,
  };
}

async function main() {
  const config = configuration();
  const db = new PrismaClient({ datasourceUrl: config.databaseUrl });
  try {
    const users = await db.user.findMany({
      select: { id: true, avatar: true, bannerImage: true },
    });
    const { candidates, counts } = planProfileImageMigration(
      users,
      config.endpoint,
    );

    let updated = 0;
    let conflicts = 0;
    if (config.apply) {
      await db.$transaction(async (tx) => {
        for (const candidate of candidates) {
          const result = await tx.user.updateMany({
            where: {
              id: candidate.userId,
              [candidate.field]: candidate.original,
            },
            data: { [candidate.field]: candidate.relative },
          });
          if (result.count === 1) updated++;
          else conflicts++;
        }
      });
    }

    console.log(
      JSON.stringify(
        {
          target: config.target,
          databaseFingerprint: config.fingerprint,
          mode: config.apply ? "apply" : "dry-run",
          users: users.length,
          counts,
          ...(config.apply ? { updated, conflicts } : {}),
        },
        null,
        2,
      ),
    );
    if (conflicts) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.endsWith("/migrate-profile-images.mts")) {
  main().catch((error: unknown) => {
    if (error instanceof Error && error.name === "Error") {
      console.error("Profile image migration failed:", error.message);
    } else {
      console.error(
        "Profile image migration failed:",
        error instanceof Error ? error.name : "unknown error",
      );
    }
    process.exitCode = 1;
  });
}
