import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { clearShowcaseCache } from "@/src/lib/public-cache";
import { toPublicUser } from "@/src/lib/account";
import { handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { uploadedAssetSchema, verifyUploads } from "@/src/lib/mobile/uploads";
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

const optionalText = (max: number) =>
    z.string().trim().max(max).transform((v) => v || null);

const profileSchema = z.object({
    name: z.string().trim().min(2, "Enter your full name.").max(100, "Keep your name under 100 characters."),
    phone: optionalText(30).refine((v) => v === null || /^[+()\d\s-]{6,30}$/.test(v), "Enter a valid phone number."),
    gender: z.enum(["male", "female"]),
    city: optionalText(100),
    state: optionalText(100),
    country: optionalText(100),
    /** A new photo uploaded through /uploads/sign (kind "avatars"); leave out to keep the current one. */
    photo: uploadedAssetSchema.optional(),
});

/**
 * PATCH /api/mobile/v1/me — the student edits her profile in the app: the same details as the
 * website's profile page (email stays as it is). Returns the updated user.
 */
export const PATCH = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const body = await readBody(req, profileSchema);
    if (body.photo) verifyUploads([body.photo], user.id, "avatars");

    const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
            name: body.name,
            phone: body.phone,
            gender: body.gender,
            city: body.city,
            state: body.state,
            country: body.country,
            ...(body.photo ? { image: body.photo.secureUrl } : {}),
        },
    });
    clearShowcaseCache();

    return ok({ user: { ...toPublicUser(updated), watermark: watermarkFor(updated.id) } });
});
