-- No backfill: pre-existing ImageKit assets must never become cleanup candidates.
ALTER TABLE "locations" ADD COLUMN "mediaDeletionPending" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "staged_photo_uploads" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "fileId" TEXT,
    "filePath" TEXT,
    "uploadName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    CONSTRAINT "staged_photo_uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staged_photo_uploads_status_check"
      CHECK ("status" IN ('pending', 'associated', 'deleting', 'deleted'))
);
CREATE UNIQUE INDEX "staged_photo_uploads_fileId_key" ON "staged_photo_uploads"("fileId");
CREATE UNIQUE INDEX "staged_photo_uploads_filePath_key" ON "staged_photo_uploads"("filePath");
CREATE INDEX "staged_photo_uploads_status_expiresAt_nextAttemptAt_idx"
  ON "staged_photo_uploads"("status", "expiresAt", "nextAttemptAt");
