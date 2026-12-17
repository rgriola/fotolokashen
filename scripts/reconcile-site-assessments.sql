-- Run only after all older location writers are drained. See the rollout plan.
BEGIN;

LOCK TABLE locations IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE site_assessments IN SHARE ROW EXCLUSIVE MODE;

WITH reconciled AS (
  INSERT INTO site_assessments (
    "locationId", parking, access, "entryPoint", "operatingHours", "updatedAt"
  )
  SELECT l.id, l.parking, l.access, l."entryPoint", l."operatingHours", CURRENT_TIMESTAMP
  FROM locations l
  WHERE l.parking IS NOT NULL
     OR l.access IS NOT NULL
     OR l."entryPoint" IS NOT NULL
     OR l."operatingHours" IS NOT NULL
     OR EXISTS (SELECT 1 FROM site_assessments a WHERE a."locationId" = l.id)
  ON CONFLICT ("locationId") DO UPDATE SET
    parking = EXCLUDED.parking,
    access = EXCLUDED.access,
    "entryPoint" = EXCLUDED."entryPoint",
    "operatingHours" = EXCLUDED."operatingHours",
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE site_assessments.parking IS DISTINCT FROM EXCLUDED.parking
     OR site_assessments.access IS DISTINCT FROM EXCLUDED.access
     OR site_assessments."entryPoint" IS DISTINCT FROM EXCLUDED."entryPoint"
     OR site_assessments."operatingHours" IS DISTINCT FROM EXCLUDED."operatingHours"
  RETURNING 1
)
SELECT count(*) AS assessments_reconciled FROM reconciled;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM locations l
    LEFT JOIN site_assessments a ON a."locationId" = l.id
    WHERE (a.id IS NULL AND (
      l.parking IS NOT NULL OR l.access IS NOT NULL
      OR l."entryPoint" IS NOT NULL OR l."operatingHours" IS NOT NULL
    )) OR (a.id IS NOT NULL AND (
      a.parking IS DISTINCT FROM l.parking
      OR a.access IS DISTINCT FROM l.access
      OR a."entryPoint" IS DISTINCT FROM l."entryPoint"
      OR a."operatingHours" IS DISTINCT FROM l."operatingHours"
    ))
  ) THEN
    RAISE EXCEPTION 'Site assessment reconciliation mismatch';
  END IF;
END $$;

COMMIT;
