import crypto from "crypto";
import type { MobileDevice, MobileDownloadQuality } from "@prisma/client";
import prisma from "@/src/lib/prisma";
import { redisClient } from "@/src/lib/redis";
import { signBunnyVideoFile } from "@/src/lib/bunny_token";
import { MobileError } from "./http";

// Offline downloads for the student app (Phase 3 of MOBILE_API_PLAN.md).
// A lesson is saved from Bunny's MP4 fallback files. Only DOWNLOAD_DEVICE_LIMIT phones per
// student may hold saved lessons, and they keep playing offline for OFFLINE_DAYS after the
// phone last checked in. The check-in answer is signed so the app can trust it offline.

export const DOWNLOAD_DEVICE_LIMIT = 2;
export const OFFLINE_DAYS = 60;
/** A download address works for 10 minutes; the app asks for a new one if it needs to. */
const DOWNLOAD_URL_TTL_SECONDS = 10 * 60;
const SIZE_CACHE_SECONDS = 7 * 24 * 60 * 60;

/** Bunny's MP4 files, best first. A video only has the sizes up to its own resolution. */
const MP4_FILES: Record<MobileDownloadQuality, string[]> = {
    standard: ["play_480p.mp4", "play_360p.mp4", "play_240p.mp4"],
    hd: ["play_720p.mp4", "play_480p.mp4", "play_360p.mp4", "play_240p.mp4"],
};

/** Size in bytes of one MP4 file, or null if Bunny doesn't have it. Cached per video. */
async function mp4Bytes(videoId: string, file: string): Promise<number | null> {
    const key = `bunny:mp4bytes:${videoId}:${file}`;
    try {
        const cached = await redisClient.get<number>(key);
        if (typeof cached === "number") return cached > 0 ? cached : null;
    } catch {
        // Redis is a cache only; carry on without it.
    }

    const signed = signBunnyVideoFile(videoId, file, 60);
    if (!signed) throw new MobileError(503, "downloads_unavailable", "Downloads aren't available yet. Please try again later.");
    const res = await fetch(signed.url, { method: "HEAD" }).catch(() => null);
    // Only a clear answer is cached; a network hiccup is asked again next time.
    if (!res || (res.status !== 200 && res.status !== 404)) return null;
    const bytes = res.status === 200 ? Number(res.headers.get("content-length")) || 0 : 0;

    await redisClient.set(key, bytes, { ex: SIZE_CACHE_SECONDS }).catch(() => {});
    return bytes > 0 ? bytes : null;
}

/** The file a lesson downloads at this quality: the best one Bunny has, with its size. */
export async function pickMp4(videoId: string, quality: MobileDownloadQuality) {
    for (const file of MP4_FILES[quality]) {
        const bytes = await mp4Bytes(videoId, file);
        if (bytes) return { file, bytes };
    }
    return null;
}

/** Every MP4 file either quality may use, each checked once. */
const ALL_MP4_FILES = [...new Set([...MP4_FILES.hd, ...MP4_FILES.standard])];

/**
 * Download sizes of several lessons at both qualities, a few lessons at a time. A lesson's
 * files are all checked at once (the same answer pickMp4 gives, without waiting on each
 * missing size in turn), so the download sheet isn't kept waiting on a long course.
 */
export async function lessonSizes(lessons: { id: string; videoId: string }[]) {
    const result: { id: string; standard: number | null; hd: number | null }[] = [];
    const queue = [...lessons];
    const worker = async () => {
        for (let lesson = queue.shift(); lesson; lesson = queue.shift()) {
            const videoId = lesson.videoId;
            const found = new Map(await Promise.all(ALL_MP4_FILES.map(async (file) => [file, await mp4Bytes(videoId, file)] as const)));
            const best = (quality: MobileDownloadQuality) => MP4_FILES[quality].map((file) => found.get(file)).find((bytes) => bytes) ?? null;
            result.push({ id: lesson.id, standard: best("standard"), hd: best("hd") });
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const order = new Map(lessons.map((l, i) => [l.id, i]));
    return result.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** The student's signed-in phones, with what each has saved. */
export async function listDevices(userId: string, currentDeviceRowId: string) {
    const devices = await prisma.mobileDevice.findMany({
        where: { userId, revokedAt: null },
        orderBy: { lastSeenAt: "desc" },
        include: { downloads: { where: { deletedAt: null }, select: { bytes: true } } },
    });
    return devices.map((d) => ({
        id: d.id,
        name: d.name,
        platform: d.platform,
        current: d.id === currentDeviceRowId,
        hasDownloads: d.downloadsEnabledAt !== null,
        lessons: d.downloads.length,
        bytes: d.downloads.reduce((n, x) => n + (x.bytes ?? 0), 0),
        lastSeenAt: d.lastSeenAt,
    }));
}

/** Refuses a third phone: saving lessons is limited, signing in isn't. */
export async function assertDownloadSlot(userId: string, device: MobileDevice) {
    if (device.downloadsEnabledAt) return;
    const others = await prisma.mobileDevice.count({
        where: { userId, revokedAt: null, downloadsEnabledAt: { not: null }, id: { not: device.id } },
    });
    if (others >= DOWNLOAD_DEVICE_LIMIT) {
        throw new MobileError(
            409,
            "device_limit",
            `You can save lessons on ${DOWNLOAD_DEVICE_LIMIT} phones. Remove one to save lessons on this phone.`,
            { limit: DOWNLOAD_DEVICE_LIMIT, devices: (await listDevices(userId, device.id)).filter((d) => d.hasDownloads) },
        );
    }
}

/**
 * A signed statement of how long this phone may play saved lessons offline. The app checks
 * the signature with the matching public key, so the date can't be edited on the phone.
 */
export function signLicence(userId: string, device: MobileDevice, checkedInAt: Date) {
    const raw = process.env.MOBILE_LICENCE_PRIVATE_KEY;
    if (!raw) throw new MobileError(503, "downloads_unavailable", "Downloads aren't available yet. Please try again later.");
    const key = crypto.createPrivateKey({ key: Buffer.from(raw, "base64"), format: "der", type: "pkcs8" });

    const validUntil = new Date(checkedInAt.getTime() + OFFLINE_DAYS * 24 * 60 * 60 * 1000);
    const payload = JSON.stringify({
        v: 1,
        userId,
        deviceId: device.deviceId,
        checkedInAt: checkedInAt.toISOString(),
        validUntil: validUntil.toISOString(),
    });
    const signature = crypto.sign(null, Buffer.from(payload), key).toString("base64");
    return { payload, signature, validUntil };
}

/**
 * Records a check-in: the offline clock restarts and the phone gets a fresh licence. A phone
 * that still holds saved lessons but lost its place (it was removed, then signed in again)
 * must take a free place first, so removing a phone can't be undone by signing back in.
 */
export async function checkIn(userId: string, device: MobileDevice, holdsLessons: boolean) {
    if (holdsLessons) await assertDownloadSlot(userId, device);
    const now = new Date();
    const updated = await prisma.mobileDevice.update({
        where: { id: device.id },
        data: { lastCheckInAt: now, ...(holdsLessons && !device.downloadsEnabledAt ? { downloadsEnabledAt: now } : {}) },
    });
    return signLicence(userId, updated, now);
}

/** A short-lived address to save one lesson, after checking the phone may hold downloads. */
export async function startDownload(userId: string, device: MobileDevice, lesson: { id: string; vimeoVideoUrl: string | null }, quality: MobileDownloadQuality) {
    if (!lesson.vimeoVideoUrl) throw new MobileError(404, "video_missing", "This video isn't available yet.");
    await assertDownloadSlot(userId, device);

    const mp4 = await pickMp4(lesson.vimeoVideoUrl, quality);
    if (!mp4) throw new MobileError(404, "download_unavailable", "This lesson can't be saved yet. You can still watch it online.");
    const signed = signBunnyVideoFile(lesson.vimeoVideoUrl, mp4.file, DOWNLOAD_URL_TTL_SECONDS)!;

    const now = new Date();
    await prisma.$transaction([
        prisma.mobileDownload.upsert({
            where: { mobileDeviceId_studentModuleComponentId: { mobileDeviceId: device.id, studentModuleComponentId: lesson.id } },
            create: { mobileDeviceId: device.id, studentModuleComponentId: lesson.id, quality, bytes: mp4.bytes },
            update: { quality, bytes: mp4.bytes, deletedAt: null },
        }),
        prisma.mobileDevice.update({
            where: { id: device.id },
            data: { downloadsEnabledAt: device.downloadsEnabledAt ?? now, lastCheckInAt: now },
        }),
    ]);

    return {
        url: signed.url,
        expiresAt: signed.expiresAt,
        bytes: mp4.bytes,
        quality,
        licence: signLicence(userId, device, now),
    };
}

/**
 * Which of the lessons a phone says it has saved the student may still keep. Lessons that were
 * removed, or whose course the student lost, come back as revoked; the app deletes those files.
 * Records for lessons the phone no longer has are closed too.
 */
export async function reconcileDownloads(userId: string, device: MobileDevice, savedLessonIds: string[]) {
    const allowed = await prisma.studentModuleComponent.findMany({
        where: {
            id: { in: savedLessonIds },
            deletedAt: null,
            studentModule: { deletedAt: null },
            student: { userId, deletedAt: null, course: { deletedAt: null } },
        },
        select: { id: true },
    });
    const keep = new Set(allowed.map((l) => l.id));
    const revokedLessonIds = savedLessonIds.filter((id) => !keep.has(id));

    await prisma.$transaction([
        prisma.mobileDownload.updateMany({
            where: { mobileDeviceId: device.id, deletedAt: null, studentModuleComponentId: { notIn: [...keep] } },
            data: { deletedAt: new Date() },
        }),
        // Lessons the phone still has count again (e.g. after it was removed and signed back in).
        prisma.mobileDownload.updateMany({
            where: { mobileDeviceId: device.id, deletedAt: { not: null }, studentModuleComponentId: { in: [...keep] } },
            data: { deletedAt: null },
        }),
    ]);
    return revokedLessonIds;
}

/**
 * Removes a phone's saved lessons. Another phone is also signed out, which frees its slot;
 * this phone stays signed in ("Delete all downloads").
 */
export async function removeDeviceDownloads(userId: string, deviceRowId: string, currentDeviceRowId: string) {
    const device = await prisma.mobileDevice.findFirst({ where: { id: deviceRowId, userId, revokedAt: null } });
    if (!device) throw new MobileError(404, "device_not_found", "That phone isn't signed in any more.");
    const now = new Date();
    const isThisPhone = device.id === currentDeviceRowId;
    await prisma.$transaction([
        prisma.mobileDownload.updateMany({ where: { mobileDeviceId: device.id, deletedAt: null }, data: { deletedAt: now } }),
        prisma.mobileDevice.update({
            where: { id: device.id },
            data: isThisPhone
                ? { downloadsEnabledAt: null }
                : { downloadsEnabledAt: null, revokedAt: now, refreshTokenHash: null, previousRefreshTokenHash: null },
        }),
    ]);
    return { signedOut: !isThisPhone };
}
