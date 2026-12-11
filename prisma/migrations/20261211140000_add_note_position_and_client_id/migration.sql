-- AlterTable
ALTER TABLE "Note" ADD COLUMN     "clientId" VARCHAR(191),
ADD COLUMN     "positionSeconds" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Note_clientId_key" ON "Note"("clientId");

-- CreateIndex
CREATE INDEX "Note_userId_courseId_idx" ON "Note"("userId", "courseId");

