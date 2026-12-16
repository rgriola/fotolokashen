-- CreateTable
CREATE TABLE "site_assessments" (
    "id" SERIAL NOT NULL,
    "locationId" INTEGER NOT NULL,
    "lighting" TEXT,
    "power" TEXT,
    "facilities" TEXT,
    "camera" TEXT,
    "parking" TEXT,
    "lodging" TEXT,
    "access" TEXT,
    "entryPoint" TEXT,
    "operatingHours" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "site_assessments_locationId_key" ON "site_assessments"("locationId");

-- AddForeignKey
ALTER TABLE "site_assessments" ADD CONSTRAINT "site_assessments_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
