ALTER TABLE "user_saves"
ADD COLUMN "visibilityVersion" INTEGER NOT NULL DEFAULT 0,
ADD CONSTRAINT "user_saves_visibilityVersion_nonnegative"
CHECK ("visibilityVersion" >= 0);
