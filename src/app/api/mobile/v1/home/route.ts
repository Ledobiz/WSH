import prisma from "@/src/lib/prisma";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { loadEnrollments, reviewedCourseIds, toAppCourse } from "@/src/lib/mobile/courses";
import { getPublicPracticals } from "@/src/services/website/showcase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** GET /api/mobile/v1/home — everything the Home screen (02 / 02b) shows. */
export const GET = handle(async (req) => {
    const { user } = await requireMobileUser(req);

    const [enrollments, reviewed, lessonsDoneThisWeek, showcase] = await Promise.all([
        loadEnrollments(user.id),
        reviewedCourseIds(user.id),
        prisma.studentLectureRecord.count({
            where: {
                status: "completed",
                deletedAt: null,
                completedAt: { gte: new Date(Date.now() - WEEK_MS) },
                studentModule: { student: { userId: user.id, deletedAt: null } },
            },
        }),
        getPublicPracticals({ pageSize: 6 }),
    ]);

    const courses = enrollments.map((e) => ({ course: toAppCourse(e, reviewed), updatedAt: e.updatedAt }));

    // The course to resume: the unfinished one the student touched most recently.
    const inProgress = courses
        .filter((c) => !c.course.completed && c.course.currentLesson)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const continueCourse = inProgress[0]?.course ?? null;

    // "Your next steps": certificates waiting on the student, then the class's Telegram group.
    const nextSteps: { kind: "certificate" | "review" | "telegram"; courseId: string; courseTitle: string; url?: string }[] = [];
    for (const { course } of courses) {
        if (course.certificate?.kind === "ready") nextSteps.push({ kind: "certificate", courseId: course.id, courseTitle: course.title });
        else if (course.certificate?.kind === "needs_review" && course.completed) nextSteps.push({ kind: "review", courseId: course.id, courseTitle: course.title });
    }
    if (continueCourse?.telegramUrl) {
        nextSteps.push({ kind: "telegram", courseId: continueCourse.id, courseTitle: continueCourse.title, url: continueCourse.telegramUrl });
    }

    return ok({
        firstName: (user.name ?? "").trim().split(/\s+/)[0] || null,
        continueCourse,
        stats: { lessonsDoneThisWeek },
        nextSteps,
        hasCourses: courses.length > 0,
        // The app shows a still picture of each practical, so a video is sent as its picture.
        practicals: showcase.practicals.map((p) => ({
            id: p.id,
            type: "image" as const,
            url: new URL(p.poster ?? p.url, req.nextUrl.origin).toString(),
            createdAt: p.createdAt,
            studentName: p.studentName,
            course: p.course,
        })),
    });
});
