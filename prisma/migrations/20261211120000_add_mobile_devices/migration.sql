-- CreateEnum
CREATE TYPE "MobilePlatform" AS ENUM ('ios', 'android');

-- CreateTable
CREATE TABLE "MobileDevice" (
    "id" VARCHAR(191) NOT NULL,
    "userId" VARCHAR(191) NOT NULL,
    "deviceId" VARCHAR(191) NOT NULL,
    "name" VARCHAR(191) NOT NULL,
    "platform" "MobilePlatform" NOT NULL,
    "appVersion" VARCHAR(32),
    "refreshTokenHash" VARCHAR(64),
    "previousRefreshTokenHash" VARCHAR(64),
    "refreshTokenRotatedAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "downloadsEnabledAt" TIMESTAMP(3),
    "lastCheckInAt" TIMESTAMP(3),
    "notificationsReadAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MobileDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MobileDevice_refreshTokenHash_key" ON "MobileDevice"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "MobileDevice_previousRefreshTokenHash_idx" ON "MobileDevice"("previousRefreshTokenHash");

-- CreateIndex
CREATE INDEX "MobileDevice_revokedAt_idx" ON "MobileDevice"("revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MobileDevice_userId_deviceId_key" ON "MobileDevice"("userId", "deviceId");

-- AddForeignKey
ALTER TABLE "MobileDevice" ADD CONSTRAINT "MobileDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

