import { NextRequest } from "next/server";
import { MobileError, handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ lessonId: string }> };

/** GET /api/mobile/v1/lessons/:lessonId/file — the document for a PDF / Word / spreadsheet lesson. */
export const GET = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const lesson = await findOwnLesson(user.id, (await params).lessonId);

    if (lesson.type === "video") throw new MobileError(400, "not_a_file", "This lesson is a video.");
    if (!lesson.fileName) throw new MobileError(404, "file_missing", "This file isn't available yet.");

    // The website stores lesson files as their Cloudinary address, and serves them the same way.
    return ok({ url: lesson.fileName, fileType: lesson.type, title: lesson.name });
});
