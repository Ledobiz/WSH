-- AlterTable
ALTER TABLE "MobileDevice" ADD COLUMN     "pushSubscriptionId" VARCHAR(64),
ADD COLUMN     "pushUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "MobileAnnouncement" (
    "id" VARCHAR(191) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "sentById" VARCHAR(191),
    "pushSent" INTEGER NOT NULL DEFAULT 0,
    "pushFailed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MobileAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MobileAnnouncement_createdAt_idx" ON "MobileAnnouncement"("createdAt");

-- CreateIndex
CREATE INDEX "MobileAnnouncement_deletedAt_idx" ON "MobileAnnouncement"("deletedAt");

-- CreateIndex
CREATE INDEX "MobileDevice_pushSubscriptionId_idx" ON "MobileDevice"("pushSubscriptionId");

-- AddForeignKey
ALTER TABLE "MobileAnnouncement" ADD CONSTRAINT "MobileAnnouncement_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

