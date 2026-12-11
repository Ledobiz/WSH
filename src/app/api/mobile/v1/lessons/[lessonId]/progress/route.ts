import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { syncCourseCompletion } from "@/src/lib/course-progress";
import { handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ lessonId: string }> };

const bodySchema = z.object({
    completed: z.boolean().optional(),
    positionSeconds: z.number().int().min(0).max(24 * 60 * 60).optional(),
    understood: z.boolean().optional(),
    suggestion: z.string().trim().max(1000).optional(),
    /** When it happened on the phone; answers made offline are sent later. */
    at: z.iso.datetime().optional(),
});

/**
 * POST /api/mobile/v1/lessons/:lessonId/progress — watch position, completion and the
 * "Did you understand this lesson?" answer. Safe to repeat: a completed lesson stays
 * completed and keeps its first completion date, so offline answers can be replayed.
 */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const lesson = await findOwnLesson(user.id, (await params).lessonId);
    const body = await readBody(req, bodySchema);

    const now = new Date();
    const happenedAt = body.at ? new Date(Math.min(new Date(body.at).getTime(), now.getTime())) : now;
    const key = { studentModuleId: lesson.studentModule.id, studentModuleComponentId: lesson.id };

    const existing = await prisma.studentLectureRecord.findUnique({
        where: { studentModuleId_studentModuleComponentId: key },
        select: { status: true, completedAt: true },
    });
    const alreadyCompleted = existing?.status === "completed";
    const completing = body.completed === true && !alreadyCompleted;

    const data = {
        status: alreadyCompleted || completing ? ("completed" as const) : ("ongoing" as const),
        ...(completing ? { completedAt: existing?.completedAt ?? happenedAt } : {}),
        ...(body.positionSeconds !== undefined ? { positionSeconds: body.positionSeconds } : {}),
        ...(body.understood !== undefined ? { didYouUnderstand: body.understood } : {}),
        ...(body.suggestion !== undefined ? { suggestion: body.suggestion || null } : {}),
        deletedAt: null,
    };

    const record = await prisma.studentLectureRecord.upsert({
        where: { studentModuleId_studentModuleComponentId: key },
        update: data,
        create: { ...key, ...data },
        select: { status: true, positionSeconds: true, completedAt: true, didYouUnderstand: true },
    });

    const courseCompleted = record.status === "completed" ? await syncCourseCompletion(lesson.studentModule.studentId) : false;

    return ok({
        lessonId: lesson.id,
        status: record.status,
        positionSeconds: record.positionSeconds,
        completedAt: record.completedAt,
        understood: record.didYouUnderstand,
        courseCompleted,
    });
});
