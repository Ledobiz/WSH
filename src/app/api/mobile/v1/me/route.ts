import prisma from "@/src/lib/prisma";
import { toPublicUser } from "@/src/lib/account";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { watermarkFor } from "@/src/lib/mobile/sessions";
import { DOWNLOAD_DEVICE_LIMIT, OFFLINE_DAYS } from "@/src/lib/mobile/downloads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/me — the signed-in student and the counts the Profile screen shows. */
export const GET = handle(async (req) => {
    const { user, device } = await requireMobileUser(req);

    const [notes, certificatesReady, devicesWithDownloads] = await Promise.all([
        prisma.note.count({ where: { userId: user.id } }),
        prisma.certificateRequest.count({ where: { userId: user.id, status: "approved" } }),
        prisma.mobileDevice.count({ where: { userId: user.id, revokedAt: null, downloadsEnabledAt: { not: null } } }),
    ]);

    return ok({
        user: { ...toPublicUser(user), watermark: watermarkFor(user.id) },
        device: { id: device.id, name: device.name, platform: device.platform, lastCheckInAt: device.lastCheckInAt },
        counts: {
            notes,
            certificatesReady,
            devicesWithDownloads,
            downloadDeviceLimit: DOWNLOAD_DEVICE_LIMIT,
            offlineDays: OFFLINE_DAYS,
        },
    });
});
