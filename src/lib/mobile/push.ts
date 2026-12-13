import prisma from "@/src/lib/prisma";

// Sends phone notifications through OneSignal, which hands them to Apple and Google.
// https://documentation.onesignal.com/reference/push-notification

const ONESIGNAL_URL = "https://api.onesignal.com/notifications?c=push";
/** OneSignal takes up to 20,000 subscription ids per message; smaller batches fail less at once. */
const BATCH = 2000;

export type PushMessage = {
    title: string;
    body: string;
    /** Read by the app when the notification is tapped, e.g. { href: "/notifications" }. */
    data?: Record<string, unknown>;
};

/** OneSignal subscription ids are UUIDs. */
export const isPushSubscriptionId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export const pushConfigured = () => Boolean(process.env.ONESIGNAL_APP_ID && process.env.ONESIGNAL_REST_API_KEY);

/**
 * Pushes one message to every phone that is signed in and has pushes turned on.
 * Subscriptions OneSignal reports as unknown or unsubscribed are forgotten.
 */
export async function pushToAllAppPhones(message: PushMessage): Promise<{ sent: number; failed: number }> {
    const devices = await prisma.mobileDevice.findMany({
        where: { revokedAt: null, pushSubscriptionId: { not: null }, user: { deletedAt: null, isActive: true } },
        select: { pushSubscriptionId: true },
    });
    const ids = [...new Set(devices.map((d) => d.pushSubscriptionId!).filter(isPushSubscriptionId))];
    if (!ids.length) return { sent: 0, failed: 0 };
    if (!pushConfigured()) {
        console.error("[push] ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY are not set; nothing was pushed.");
        return { sent: 0, failed: ids.length };
    }

    let sent = 0;
    let failed = 0;
    const gone: string[] = [];
    for (let i = 0; i < ids.length; i += BATCH) {
        const batch = ids.slice(i, i + BATCH);
        const result = await sendBatch(batch, message);
        if (!result.ok) {
            failed += batch.length;
            continue;
        }
        sent += batch.length - result.invalid.length;
        failed += result.invalid.length;
        gone.push(...result.invalid);
    }
    if (gone.length) {
        await prisma.mobileDevice.updateMany({ where: { pushSubscriptionId: { in: gone } }, data: { pushSubscriptionId: null, pushUpdatedAt: new Date() } });
    }
    return { sent, failed };
}

async function sendBatch(ids: string[], message: PushMessage): Promise<{ ok: boolean; invalid: string[] }> {
    try {
        const res = await fetch(ONESIGNAL_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Key ${process.env.ONESIGNAL_REST_API_KEY}` },
            body: JSON.stringify({
                app_id: process.env.ONESIGNAL_APP_ID,
                target_channel: "push",
                include_subscription_ids: ids,
                headings: { en: message.title },
                contents: { en: message.body },
                data: message.data ?? {},
                android_accent_color: "FF6A1B9A",
            }),
        });
        const json = (await res.json().catch(() => null)) as { id?: string; errors?: unknown } | null;
        // Some ids not reachable: { errors: { invalid_player_ids: [...] } } (still sent to the rest).
        const errors = json?.errors;
        const invalid = errors && !Array.isArray(errors) && typeof errors === "object" ? ((errors as { invalid_player_ids?: string[] }).invalid_player_ids ?? []) : [];
        // No one reachable at all: { errors: ["All included players are not subscribed"] }.
        if (Array.isArray(errors) && !json?.id && errors.some((e) => /not subscribed/i.test(String(e)))) return { ok: true, invalid: ids };
        if (!res.ok) {
            console.error("[push] OneSignal refused the message:", res.status, JSON.stringify(errors ?? null).slice(0, 300));
            return { ok: false, invalid: [] };
        }
        return { ok: true, invalid: invalid.filter((id) => ids.includes(id)) };
    } catch (e) {
        console.error("[push] could not reach OneSignal:", e);
        return { ok: false, invalid: [] };
    }
}
