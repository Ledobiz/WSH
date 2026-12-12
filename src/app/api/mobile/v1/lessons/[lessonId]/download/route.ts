import { NextRequest } from "next/server";
import * as z from "zod";
import { MobileError, handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson } from "@/src/lib/mobile/courses";
import { startDownload } from "@/src/lib/mobile/downloads";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ lessonId: string }> };

const bodySchema = z.object({ quality: z.enum(["standard", "hd"]).default("standard") });

/**
 * POST /api/mobile/v1/lessons/:lessonId/download — a 10-minute address to save this lesson
 * on the phone, plus a fresh offline licence. 409 `device_limit` (with the phones) when two
 * other phones already hold saved lessons.
 */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user, device } = await requireMobileUser(req);
    const { quality } = await readBody(req, bodySchema);
    const lesson = await findOwnLesson(user.id, (await params).lessonId);
    if (lesson.type !== "video") throw new MobileError(400, "not_a_video", "Only video lessons can be saved.");

    if (!(await withinRateLimit(`download:${device.id}`, 300, 60 * 60))) {
        throw new MobileError(429, "too_many_attempts", "Too many downloads at once. Please wait a little and try again.");
    }
    return ok(await startDownload(user.id, device, lesson, quality));
});
