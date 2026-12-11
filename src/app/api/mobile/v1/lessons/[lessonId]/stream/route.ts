import { NextRequest } from "next/server";
import { signBunnyHlsUrl, signVideoUrl } from "@/src/lib/bunny_token";
import { MobileError, handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ lessonId: string }> };

const EMBED_TTL_SECONDS = 6 * 60 * 60;

/**
 * POST /api/mobile/v1/lessons/:lessonId/stream — a signed address to play this lesson.
 * `hls` is for the app's own player; until Bunny CDN token authentication is set up
 * (BUNNY_CDN_*), it returns `embed`, the same signed player page the website uses.
 */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const lesson = await findOwnLesson(user.id, (await params).lessonId);

    if (lesson.type !== "video") throw new MobileError(400, "not_a_video", "This lesson is not a video.");
    if (!lesson.vimeoVideoUrl) throw new MobileError(404, "video_missing", "This video isn't available yet.");

    const hls = signBunnyHlsUrl(lesson.vimeoVideoUrl);
    if (hls) return ok({ type: "hls", url: hls.url, expiresAt: hls.expiresAt });

    return ok({
        type: "embed",
        url: signVideoUrl(lesson.vimeoVideoUrl, lesson.bunnyLibraryId, EMBED_TTL_SECONDS),
        expiresAt: new Date(Date.now() + EMBED_TTL_SECONDS * 1000),
    });
});
