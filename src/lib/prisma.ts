import { PrismaClient } from "@prisma/client";
import { IMAGEKIT_URL_ENDPOINT } from "@/lib/storage";
import { resolveProfileImage } from "@/lib/storage/profile-images";

function createPrismaClient() {
  return new PrismaClient().$extends({
    name: "profile-image-urls",
    result: {
      user: {
        avatar: {
          needs: { avatar: true },
          compute: (user) =>
            resolveProfileImage(user.avatar, IMAGEKIT_URL_ENDPOINT),
        },
        bannerImage: {
          needs: { bannerImage: true },
          compute: (user) =>
            resolveProfileImage(user.bannerImage, IMAGEKIT_URL_ENDPOINT),
        },
      },
    },
  });
}

export type TransactionClient = Omit<
  ReturnType<typeof createPrismaClient>,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

const globalForPrisma = globalThis as unknown as {
  profileImagePrisma: ReturnType<typeof createPrismaClient> | undefined;
};

export const prisma = globalForPrisma.profileImagePrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.profileImagePrisma = prisma;
}

export default prisma;
