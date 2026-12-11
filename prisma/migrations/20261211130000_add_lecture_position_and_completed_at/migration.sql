-- AlterTable
ALTER TABLE "StudentLectureRecord" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "positionSeconds" INTEGER;

-- Backfill: lessons completed before this column existed get their last update time,
-- the closest record of when they were finished.
UPDATE "StudentLectureRecord" SET "completedAt" = "updatedAt" WHERE "status" = 'completed' AND "completedAt" IS NULL;

-- CreateIndex
CREATE INDEX "StudentLectureRecord_completedAt_idx" ON "StudentLectureRecord"("completedAt");
