import { PrismaClient } from "@prisma/client";
import ImageKit from "imagekit";
import { auditPhotoReferences } from "./photo-media-audit-core.mjs";

function requireImageKitConfiguration(target) {
  const imageKitEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;
  if (!imageKitEndpoint) throw new Error("IMAGEKIT_URL_ENDPOINT is required");
  const endpoint = new URL(imageKitEndpoint);
  const account = endpoint.pathname.replace(/^\/|\/$/g, "");
  if (endpoint.hostname !== "ik.imagekit.io") {
    throw new Error("Unexpected ImageKit endpoint");
  }
  if (target === "test" && account === "rgriola") {
    throw new Error("The audit requires the non-production ImageKit account");
  }
  if (target === "production-read-only" && account !== "rgriola") {
    throw new Error(
      "The production audit requires the rgriola ImageKit account",
    );
  }

  if (
    !process.env.IMAGEKIT_PRIVATE_KEY ||
    !process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY
  ) {
    throw new Error("ImageKit credentials are required");
  }

  return imageKitEndpoint;
}

function requireTargetConfiguration() {
  const [targetArgument] = process.argv.slice(2);
  if (process.argv.length !== 3) {
    throw new Error(
      "Specify exactly one target: --target=test, --target=development-read-only, or --target=production-read-only",
    );
  }

  if (targetArgument === "--target=test") {
    const databaseUrl = process.env.PHOTO_MEDIA_AUDIT_DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("PHOTO_MEDIA_AUDIT_DATABASE_URL is required");
    }
    if (databaseUrl === process.env.DATABASE_URL) {
      throw new Error("The audit URL must not be the default database URL");
    }
    return {
      target: "test",
      databaseUrl,
      imageKitEndpoint: requireImageKitConfiguration("test"),
    };
  }

  if (targetArgument === "--target=development-read-only") {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL is required");
    return {
      target: "development-read-only",
      databaseUrl,
      imageKitEndpoint: requireImageKitConfiguration("production-read-only"),
    };
  }

  if (targetArgument === "--target=production-read-only") {
    const databaseUrl = process.env.PHOTO_MEDIA_AUDIT_PRODUCTION_DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("PHOTO_MEDIA_AUDIT_PRODUCTION_DATABASE_URL is required");
    }
    return {
      target: "production-read-only",
      databaseUrl,
      imageKitEndpoint: requireImageKitConfiguration("production-read-only"),
    };
  }

  throw new Error("Unknown audit target");
}

async function main() {
  const { target, databaseUrl, imageKitEndpoint } =
    requireTargetConfiguration();
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });
  const imageKit = new ImageKit({
    publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY,
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
    urlEndpoint: imageKitEndpoint,
  });
  let nextImageKitRequestAt = 0;
  const imageKitRequestIntervalMs = 250;
  const wait = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  async function getFileDetails(fileId) {
    for (let attempt = 0; ; attempt++) {
      const now = Date.now();
      const delay = Math.max(0, nextImageKitRequestAt - now);
      nextImageKitRequestAt =
        Math.max(now, nextImageKitRequestAt) + imageKitRequestIntervalMs;
      if (delay > 0) await wait(delay);

      try {
        return await imageKit.getFileDetails(fileId);
      } catch (error) {
        const statusCode =
          typeof error === "object" &&
          error !== null &&
          "$ResponseMetadata" in error &&
          typeof error.$ResponseMetadata === "object" &&
          error.$ResponseMetadata !== null &&
          "statusCode" in error.$ResponseMetadata &&
          Number.isInteger(error.$ResponseMetadata.statusCode)
            ? error.$ResponseMetadata.statusCode
            : null;

        if (statusCode === 404) return null;
        if (
          attempt < 2 &&
          (statusCode === 429 || (statusCode !== null && statusCode >= 500))
        ) {
          await wait(1000 * 2 ** attempt);
          continue;
        }
        throw error;
      }
    }
  }

  try {
    const photos = await prisma.photo.findMany({
      select: {
        id: true,
        userId: true,
        imagekitFileId: true,
        imagekitFilePath: true,
      },
    });

    const report = await auditPhotoReferences(photos, getFileDetails, 2);

    console.log(JSON.stringify({ target, ...report }, null, 2));
    if (report.counts["storage-error"]) {
      process.exitCode = 1;
    } else if (report.findings.length > 0) {
      process.exitCode = 2;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  const safeMessage =
    error instanceof Error &&
    [
      "Specify exactly one target: --target=test, --target=development-read-only, or --target=production-read-only",
      "PHOTO_MEDIA_AUDIT_DATABASE_URL is required",
      "PHOTO_MEDIA_AUDIT_PRODUCTION_DATABASE_URL is required",
      "The audit URL must not be the default database URL",
      "The audit requires the non-production ImageKit account",
      "The production audit requires the rgriola ImageKit account",
      "IMAGEKIT_URL_ENDPOINT is required",
      "Unexpected ImageKit endpoint",
      "ImageKit credentials are required",
      "DATABASE_URL is required",
      "Unknown audit target",
    ].includes(error.message)
      ? error.message
      : null;
  console.error(
    safeMessage
      ? `Photo media audit failed: ${safeMessage}`
      : "Photo media audit failed due to a database or storage error. Connection details are suppressed.",
  );
  process.exitCode = 1;
});
