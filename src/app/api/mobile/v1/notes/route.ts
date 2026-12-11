import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { findOwnLesson, lessonCodes } from "@/src/lib/mobile/courses";
import { NOTE_INCLUDE, NOTE_MAX_LENGTH, toAppNote } from "@/src/lib/mobile/notes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/notes?courseId=&q= — My notes (11), newest first. */
export const GET = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const courseId = req.nextUrl.searchParams.get("courseId") || undefined;
    const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 100) || undefined;

    const [rows, codes] = await Promise.all([
        prisma.note.findMany({
            where: {
                userId: user.id,
                ...(courseId ? { courseId } : {}),
                ...(q ? { note: { contains: q, mode: "insensitive" as const } } : {}),
            },
            orderBy: { updatedAt: "desc" },
            take: 500,
            include: NOTE_INCLUDE,
        }),
        lessonCodes(user.id),
    ]);
    return ok({ notes: rows.map((r) => toAppNote(r, codes)) });
});

const createSchema = z.object({
    lessonId: z.string().min(1).max(191),
    text: z.string().trim().min(1).max(NOTE_MAX_LENGTH),
    positionSeconds: z.number().int().min(0).max(24 * 60 * 60).optional(),
    /** The app's own id for the note, so a retried upload is saved once. */
    clientId: z.string().trim().min(8).max(100).optional(),
});

/** POST /api/mobile/v1/notes — "Add note" in the Player. Safe to retry with the same clientId. */
export const POST = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const body = await readBody(req, createSchema);
    const lesson = await findOwnLesson(user.id, body.lessonId);
    const student = await prisma.student.findUniqueOrThrow({ where: { id: lesson.studentModule.studentId }, select: { courseId: true } });

    // Scoped to this student, so another account's clientId can never collide or leak.
    const clientId = body.clientId ? `${user.id}:${body.clientId}` : null;
    const existing = clientId ? await prisma.note.findUnique({ where: { clientId }, include: NOTE_INCLUDE }) : null;

    const row = existing ?? await prisma.note.create({
        data: {
            userId: user.id,
            courseId: student.courseId,
            studentModuleComponentId: lesson.id,
            note: body.text,
            positionSeconds: body.positionSeconds ?? null,
            clientId,
        },
        include: NOTE_INCLUDE,
    }).catch(async (error) => {
        // Two retries racing: the other one saved it.
        if (clientId && error instanceof Error && "code" in error && error.code === "P2002") {
            return prisma.note.findUniqueOrThrow({ where: { clientId }, include: NOTE_INCLUDE });
        }
        throw error;
    });

    return ok({ note: toAppNote(row, await lessonCodes(user.id, student.courseId)) }, existing ? 200 : 201);
});
