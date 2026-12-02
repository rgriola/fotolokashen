BEGIN;

LOCK TABLE "users", "user_saves" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "user_saves"
    WHERE "visibility" NOT IN ('public', 'private', 'unlisted', 'followers', 'following')
  ) THEN
    RAISE EXCEPTION 'Location visibility migration stopped: unexpected visibility values exist. Run the visibility audit.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "users" u
    JOIN "user_saves" s ON s."userId" = u."id"
    WHERE u."showSavedLocations" <> 'public'
      AND s."visibility" IN ('public', 'following')
  ) THEN
    RAISE EXCEPTION 'Location visibility migration stopped: removing a non-public account setting could broaden access. Run the visibility audit and resolve affected saves first.';
  END IF;
END $$;

CREATE TABLE "location_visibility_migration_backup" (
  "user_save_id" INTEGER NOT NULL,
  "previous_visibility" TEXT NOT NULL,
  "backed_up_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "location_visibility_migration_backup_pkey" PRIMARY KEY ("user_save_id")
);

INSERT INTO "location_visibility_migration_backup" ("user_save_id", "previous_visibility")
SELECT "id", "visibility"
FROM "user_saves"
WHERE "visibility" IN ('unlisted', 'followers');

DO $$
DECLARE
  changed_count INTEGER;
  backup_count INTEGER;
BEGIN
  UPDATE "user_saves"
  SET "visibility" = 'private'
  WHERE "visibility" IN ('unlisted', 'followers');
  GET DIAGNOSTICS changed_count = ROW_COUNT;

  SELECT COUNT(*) INTO backup_count FROM "location_visibility_migration_backup";
  IF changed_count <> backup_count THEN
    RAISE EXCEPTION 'Location visibility migration stopped: backup and update counts differ.';
  END IF;
  RAISE NOTICE 'Backed up and converted % legacy location saves to private.', changed_count;
END $$;

ALTER TABLE "user_saves"
  ADD CONSTRAINT "user_saves_visibility_check"
  CHECK ("visibility" IN ('public', 'private', 'following'));

COMMIT;
