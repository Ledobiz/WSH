import { NextRequest } from "next/server";
import prisma from "@/src/lib/prisma";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";

export const runtime = "nodejs";

/** POST /api/mobile/v1/notifications/read — "Mark all read" on this phone. */
export const POST = handle(async (req: NextRequest) => {
    const { device } = await requireMobileUser(req);
    const readAt = new Date();
    await prisma.mobileDevice.update({ where: { id: device.id }, data: { notificationsReadAt: readAt } });
    return ok({ readAt });
});
