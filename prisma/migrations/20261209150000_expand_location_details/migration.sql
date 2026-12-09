-- Expand without rewriting or truncating existing location details.
ALTER TABLE "locations" ALTER COLUMN "details" TYPE VARCHAR(2000);
