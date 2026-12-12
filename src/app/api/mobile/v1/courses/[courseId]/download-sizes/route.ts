import { NextRequest } from "next/server";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { loadEnrollment } from "@/src/lib/mobile/courses";
import { lessonSizes } from "@/src/lib/mobile/downloads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ courseId: string }> };

/**
 * GET /api/mobile/v1/courses/:courseId/download-sizes — bytes to save each video lesson at
 * Standard and HD, for the download sheet ("4 lessons · 380 MB"). Null when a lesson can't
 * be saved yet (no MP4 file on Bunny).
 */
export const GET = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const enrollment = await loadEnrollment(user.id, (await params).courseId);
    const videos = enrollment.studentModules.flatMap((m) =>
        m.studentModuleComponents.filter((c) => c.type === "video" && c.vimeoVideoUrl).map((c) => ({ id: c.id, videoId: c.vimeoVideoUrl! })),
    );
    return ok({ lessons: await lessonSizes(videos) });
});
