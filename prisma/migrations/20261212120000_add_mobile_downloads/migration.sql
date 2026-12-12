-- CreateEnum
CREATE TYPE "MobileDownloadQuality" AS ENUM ('standard', 'hd');

-- CreateTable
CREATE TABLE "MobileDownload" (
    "id" VARCHAR(191) NOT NULL,
    "mobileDeviceId" VARCHAR(191) NOT NULL,
    "studentModuleComponentId" VARCHAR(191) NOT NULL,
    "quality" "MobileDownloadQuality" NOT NULL,
    "bytes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MobileDownload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MobileDownload_studentModuleComponentId_idx" ON "MobileDownload"("studentModuleComponentId");

-- CreateIndex
CREATE INDEX "MobileDownload_deletedAt_idx" ON "MobileDownload"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MobileDownload_mobileDeviceId_studentModuleComponentId_key" ON "MobileDownload"("mobileDeviceId", "studentModuleComponentId");

-- AddForeignKey
ALTER TABLE "MobileDownload" ADD CONSTRAINT "MobileDownload_mobileDeviceId_fkey" FOREIGN KEY ("mobileDeviceId") REFERENCES "MobileDevice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MobileDownload" ADD CONSTRAINT "MobileDownload_studentModuleComponentId_fkey" FOREIGN KEY ("studentModuleComponentId") REFERENCES "StudentModuleComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
