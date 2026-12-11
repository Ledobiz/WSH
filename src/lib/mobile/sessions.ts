import type { User } from "@prisma/client";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { toPublicUser } from "@/src/lib/account";
import { MobileError, deviceSchema } from "./http";
import { REFRESH_REUSE_GRACE_MS, hashRefreshToken, newRefreshToken, signAccessToken } from "./tokens";

type DeviceInput = z.infer<typeof deviceSchema>;

/** The id printed as a faint watermark on lesson videos, so leaked recordings can be traced. */
export const watermarkFor = (userId: string) => `WSH-${userId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

const assertCanSignIn = (user: User) => {
    if (!user.isActive || user.deletedAt) {
        throw new MobileError(403, "account_disabled", "This account is not active. Please contact support.");
    }
};

async function issueTokens(user: User, deviceRowId: string, refresh: ReturnType<typeof newRefreshToken>) {
    const access = await signAccessToken({ userId: user.id, role: user.role, deviceRowId });
    return {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt,
        refreshToken: refresh.token,
        refreshTokenExpiresAt: refresh.expiresAt,
    };
}

/** After a successful password or Google check: register (or re-register) this phone and issue tokens. */
export async function startSession(user: User, name: string, device: DeviceInput) {
    assertCanSignIn(user);

    const refresh = newRefreshToken();
    const fields = {
        name: device.name,
        platform: device.platform,
        appVersion: device.appVersion ?? null,
        refreshTokenHash: refresh.hash,
        previousRefreshTokenHash: null,
        refreshTokenRotatedAt: new Date(),
        refreshTokenExpiresAt: refresh.expiresAt,
        revokedAt: null,
        lastSeenAt: new Date(),
    };

    const row = await prisma.mobileDevice.upsert({
        where: { userId_deviceId: { userId: user.id, deviceId: device.id } },
        update: fields,
        create: { userId: user.id, deviceId: device.id, ...fields },
        select: { id: true },
    });

    return {
        ...(await issueTokens(user, row.id, refresh)),
        user: { ...toPublicUser(user, name), watermark: watermarkFor(user.id) },
    };
}

/**
 * Swaps a refresh token for a new pair. The old token stops working at once. Presenting
 * an already-rotated token after the grace window means it was copied, so the device is
 * signed out.
 */
export async function refreshSession(refreshToken: string, deviceId: string) {
    const hash = hashRefreshToken(refreshToken);

    const device = await prisma.mobileDevice.findUnique({
        where: { refreshTokenHash: hash },
        include: { user: true },
    });

    if (!device) {
        const reused = await prisma.mobileDevice.findFirst({
            where: { previousRefreshTokenHash: hash, deviceId, revokedAt: null },
            select: { id: true, refreshTokenRotatedAt: true },
        });
        if (reused) {
            const rotatedAgo = Date.now() - (reused.refreshTokenRotatedAt?.getTime() ?? 0);
            if (rotatedAgo <= REFRESH_REUSE_GRACE_MS) {
                // A parallel refresh already rotated it; the app should use the newer token it received.
                throw new MobileError(409, "token_rotated", "Session was just refreshed. Please retry.");
            }
            await prisma.mobileDevice.update({
                where: { id: reused.id },
                data: { revokedAt: new Date(), refreshTokenHash: null, previousRefreshTokenHash: null },
            });
        }
        throw new MobileError(401, "session_ended", "Please sign in again.");
    }

    if (device.deviceId !== deviceId || device.revokedAt || !device.refreshTokenExpiresAt || device.refreshTokenExpiresAt < new Date()) {
        throw new MobileError(401, "session_ended", "Please sign in again.");
    }
    assertCanSignIn(device.user);

    const refresh = newRefreshToken();
    // Conditional on the old hash, so two simultaneous refreshes can't both succeed.
    const { count } = await prisma.mobileDevice.updateMany({
        where: { id: device.id, refreshTokenHash: hash },
        data: {
            refreshTokenHash: refresh.hash,
            previousRefreshTokenHash: hash,
            refreshTokenRotatedAt: new Date(),
            refreshTokenExpiresAt: refresh.expiresAt,
            lastSeenAt: new Date(),
        },
    });
    if (count === 0) throw new MobileError(409, "token_rotated", "Session was just refreshed. Please retry.");

    return issueTokens(device.user, device.id, refresh);
}

/** Signs this phone out: its refresh token stops working and access tokens are refused. */
export async function endSession(deviceRowId: string) {
    await prisma.mobileDevice.update({
        where: { id: deviceRowId },
        data: { revokedAt: new Date(), refreshTokenHash: null, previousRefreshTokenHash: null },
    });
}
