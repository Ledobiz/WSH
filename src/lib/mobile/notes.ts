import { Prisma } from "@prisma/client";
import { lessonCodes } from "./courses";

// Notes as the app shows them (design 11): the lesson's code and title, and the moment
// in the video the note was written at.

export const NOTE_INCLUDE = {
    course: { select: { id: true, title: true } },
    studentModuleComponent: { select: { id: true, name: true } },
} satisfies Prisma.NoteInclude;

type NoteRow = Prisma.NoteGetPayload<{ include: typeof NOTE_INCLUDE }>;

export const NOTE_MAX_LENGTH = 5000;

export function toAppNote(row: NoteRow, codes: Awaited<ReturnType<typeof lessonCodes>>) {
    const lesson = codes.get(row.studentModuleComponentId);
    return {
        id: row.id,
        clientId: row.clientId,
        courseId: row.courseId,
        courseTitle: row.course.title,
        lessonId: row.studentModuleComponentId,
        // A lesson removed from the course keeps its notes; it just has no code any more.
        lessonCode: lesson?.code ?? null,
        lessonTitle: lesson?.title ?? row.studentModuleComponent.name,
        positionSeconds: row.positionSeconds,
        text: row.note,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}
