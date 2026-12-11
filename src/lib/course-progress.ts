import prisma from "@/src/lib/prisma";

// Server-only course progress rules, shared by the website and the mobile API.
// Not a 'use server' file, so nothing here can be called from a browser.

/**
 * Sets Student.lecturesCompleted once every live lecture has a completed record.
 * Uses the same rules as the progress bar in myLecture (non-deleted modules and
 * components, one completed record per component), so "100%" and "Completed"
 * can no longer disagree. Never un-sets the flag. Returns true if it is set.
 */
export async function syncCourseCompletion(studentId: string): Promise<boolean> {
    const live = { deletedAt: null, studentModule: { studentId, deletedAt: null } };
    const [total, done] = await Promise.all([
        prisma.studentModuleComponent.count({ where: live }),
        prisma.studentModuleComponent.count({
            where: { ...live, studentLectureRecords: { some: { status: 'completed', deletedAt: null } } },
        }),
    ]);
    if (total === 0 || done < total) return false;
    await prisma.student.updateMany({
        where: { id: studentId, lecturesCompleted: false },
        data: { lecturesCompleted: true },
    });
    return true;
}
