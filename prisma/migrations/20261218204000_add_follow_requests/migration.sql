CREATE TABLE "follow_requests" (
    "id" SERIAL NOT NULL,
    "requesterId" INTEGER NOT NULL,
    "recipientId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follow_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "follow_requests_distinct_users_check" CHECK ("requesterId" <> "recipientId")
);

CREATE UNIQUE INDEX "follow_requests_requesterId_recipientId_key"
    ON "follow_requests"("requesterId", "recipientId");

CREATE INDEX "follow_requests_recipientId_createdAt_idx"
    ON "follow_requests"("recipientId", "createdAt");

ALTER TABLE "follow_requests" ADD CONSTRAINT "follow_requests_requesterId_fkey"
    FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "follow_requests" ADD CONSTRAINT "follow_requests_recipientId_fkey"
    FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
