import { NextRequest } from "next/server";
import prisma from "@/src/lib/prisma";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ lessonId: string }> };

/** POST /api/mobile/v1/lessons/:lessonId/open — remembers the lesson to resume, as the website's lecture page does. */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const lesson = await findOwnLesson(user.id, (await params).lessonId);

    await prisma.student.update({ where: { id: lesson.studentModule.studentId }, data: { lastLectureId: lesson.id } });
    return ok({ lessonId: lesson.id });
});
