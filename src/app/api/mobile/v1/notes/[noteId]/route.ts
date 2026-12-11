import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { MobileError, handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { lessonCodes } from "@/src/lib/mobile/courses";
import { NOTE_INCLUDE, NOTE_MAX_LENGTH, toAppNote } from "@/src/lib/mobile/notes";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ noteId: string }> };

const ownNote = async (userId: string, noteId: string) => {
    const note = await prisma.note.findFirst({ where: { id: noteId, userId }, select: { id: true, courseId: true } });
    if (!note) throw new MobileError(404, "note_not_found", "This note no longer exists.");
    return note;
};

const editSchema = z.object({ text: z.string().trim().min(1).max(NOTE_MAX_LENGTH) });

/** PATCH /api/mobile/v1/notes/:noteId — edit the text of the student's own note. */
export const PATCH = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const note = await ownNote(user.id, (await params).noteId);
    const body = await readBody(req, editSchema);

    const row = await prisma.note.update({ where: { id: note.id }, data: { note: body.text }, include: NOTE_INCLUDE });
    return ok({ note: toAppNote(row, await lessonCodes(user.id, note.courseId)) });
});

/** DELETE /api/mobile/v1/notes/:noteId */
export const DELETE = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const note = await ownNote(user.id, (await params).noteId);
    await prisma.note.deleteMany({ where: { id: note.id, userId: user.id } });
    return ok({ deleted: true });
});
