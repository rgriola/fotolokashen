CREATE TABLE "share_links" (
    "id" SERIAL NOT NULL,
    "userSaveId" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "share_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "share_links_tokenHash_key" ON "share_links"("tokenHash");
CREATE INDEX "share_links_userSaveId_expiresAt_idx" ON "share_links"("userSaveId", "expiresAt");

ALTER TABLE "share_links"
ADD CONSTRAINT "share_links_userSaveId_fkey"
FOREIGN KEY ("userSaveId") REFERENCES "user_saves"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "share_links"
ADD CONSTRAINT "share_links_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
