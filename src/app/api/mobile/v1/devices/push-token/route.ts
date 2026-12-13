import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { handle, MobileError, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { isPushSubscriptionId } from "@/src/lib/mobile/push";

export const runtime = "nodejs";

const bodySchema = z.object({
    /** This phone's OneSignal push subscription id, or null while pushes are off. */
    subscriptionId: z.string().trim().max(64).nullable(),
});

/**
 * POST /api/mobile/v1/devices/push-token — saves this phone's OneSignal push subscription.
 * A phone pushes only for the account signed in on it, so the subscription is taken off any
 * other account that had it (e.g. someone else signed in on this phone before).
 */
export const POST = handle(async (req: NextRequest) => {
    const { device } = await requireMobileUser(req);
    const { subscriptionId } = await readBody(req, bodySchema);
    if (subscriptionId !== null && !isPushSubscriptionId(subscriptionId)) throw new MobileError(400, "invalid_push_subscription", "That isn't a push subscription this app makes.");

    const now = new Date();
    await prisma.$transaction([
        ...(subscriptionId
            ? [prisma.mobileDevice.updateMany({ where: { pushSubscriptionId: subscriptionId, id: { not: device.id } }, data: { pushSubscriptionId: null, pushUpdatedAt: now } })]
            : []),
        prisma.mobileDevice.update({ where: { id: device.id }, data: { pushSubscriptionId: subscriptionId, pushUpdatedAt: now } }),
    ]);
    return ok({ pushEnabled: subscriptionId !== null });
});
