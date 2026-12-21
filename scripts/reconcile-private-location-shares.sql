-- Run only during the approved maintenance window after older writers are drained.
BEGIN;

LOCK TABLE users, locations, user_saves, share_links IN SHARE ROW EXCLUSIVE MODE;

WITH revoked AS (
  UPDATE share_links AS link
  SET "revokedAt" = CURRENT_TIMESTAMP
  FROM user_saves AS saver
  JOIN locations AS location ON location.id = saver."locationId"
  JOIN users AS creator ON creator.id = location."createdBy"
  LEFT JOIN user_saves AS creator_save
    ON creator_save."locationId" = location.id
    AND creator_save."userId" = location."createdBy"
  WHERE link."userSaveId" = saver.id
    AND link."revokedAt" IS NULL
    AND (
      saver.visibility NOT IN ('public', 'following')
      OR creator."profileVisibility" NOT IN ('public', 'followers')
      OR creator_save.id IS NULL
      OR creator_save.visibility NOT IN ('public', 'following')
    )
  RETURNING link.id
)
SELECT count(*) AS links_revoked FROM revoked;

COMMIT;
