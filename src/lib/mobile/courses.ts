import { Prisma } from "@prisma/client";
import prisma from "@/src/lib/prisma";
import { MobileError } from "./http";

// Builds the course, module and lesson data the student app shows. Everything is read
// from the student's own copy of the course (StudentModule / StudentModuleComponent),
// with the same ordering and "deleted" rules as the website's lecture page.

const order = [{ sorting: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] satisfies
    Prisma.StudentModuleOrderByWithRelationInput[];

const ENROLLMENT_INCLUDE = {
    course: { include: { category: true } },
    certificateRequest: { select: { status: true, rejectionReason: true, approvedAt: true } },
    studentModules: {
        where: { deletedAt: null },
        orderBy: order,
        include: {
            studentModuleComponents: {
                where: { deletedAt: null },
                orderBy: order,
                include: {
                    studentLectureRecords: {
                        where: { deletedAt: null },
                        select: { status: true, positionSeconds: true, completedAt: true, didYouUnderstand: true },
                    },
                },
            },
        },
    },
} satisfies Prisma.StudentInclude;

type Enrollment = Prisma.StudentGetPayload<{ include: typeof ENROLLMENT_INCLUDE }>;

export type LessonKind = "video" | "file";
export type LessonStatus = "completed" | "current" | "available";

export type AppLesson = {
    id: string;
    /** "3.2" = module 3, lesson 2 */
    code: string;
    title: string;
    kind: LessonKind;
    /** For files: pdf, word, spreadsheet or file. */
    fileType: string | null;
    minutes: number | null;
    status: LessonStatus;
    positionSeconds: number | null;
    watchedPct: number | null;
    minutesLeft: number | null;
    understood: boolean;
};

export type AppModule = { id: string; number: number; title: string; lessons: AppLesson[] };

export type CertificateState =
    | { kind: "needs_review" }
    | { kind: "ready" }
    | { kind: "pending" }
    | { kind: "needs_changes"; reason: string }
    | { kind: "approved"; approvedOn: string };

/** Enrollments of a student, newest first, with everything the course screens need. */
export async function loadEnrollments(userId: string, where: Prisma.StudentWhereInput = {}) {
    return prisma.student.findMany({
        where: { userId, deletedAt: null, course: { deletedAt: null }, ...where },
        orderBy: { createdAt: "desc" },
        include: ENROLLMENT_INCLUDE,
    });
}

export async function loadEnrollment(userId: string, courseId: string) {
    const [enrollment] = await loadEnrollments(userId, { courseId });
    if (!enrollment) throw new MobileError(404, "course_not_found", "You are not enrolled in this course.");
    return enrollment;
}

/** Courses this student has reviewed (any review status counts, as on the website). */
export async function reviewedCourseIds(userId: string) {
    const rows = await prisma.studentReview.findMany({ where: { userId }, select: { courseId: true } });
    return new Set(rows.map((r) => r.courseId));
}

const isCompleted = (records: { status: string }[]) => records.some((r) => r.status === "completed");

/**
 * Builds modules and lessons. The "current" lesson is where the student picks up:
 * their last opened lesson if unfinished, otherwise the next unfinished one after it,
 * otherwise the first unfinished lesson in the course.
 */
export function buildModules(enrollment: Enrollment) {
    const flat: { lessonId: string; done: boolean }[] = [];
    for (const mod of enrollment.studentModules) {
        for (const c of mod.studentModuleComponents) flat.push({ lessonId: c.id, done: isCompleted(c.studentLectureRecords) });
    }

    const lastIndex = enrollment.lastLectureId ? flat.findIndex((l) => l.lessonId === enrollment.lastLectureId) : -1;
    let current = lastIndex >= 0 && !flat[lastIndex].done ? flat[lastIndex] : undefined;
    if (!current && lastIndex >= 0) current = flat.slice(lastIndex + 1).find((l) => !l.done);
    if (!current) current = flat.find((l) => !l.done);

    const modules: AppModule[] = enrollment.studentModules.map((mod, mi) => ({
        id: mod.id,
        number: mi + 1,
        title: mod.name,
        lessons: mod.studentModuleComponents.map((c, ci) => {
            const record = c.studentLectureRecords[0];
            const done = isCompleted(c.studentLectureRecords);
            const seconds = c.duration ? c.duration * 60 : null;
            const position = record?.positionSeconds ?? null;
            const watchedPct = !done && seconds && position ? Math.min(99, Math.round((position / seconds) * 100)) : null;
            return {
                id: c.id,
                code: `${mi + 1}.${ci + 1}`,
                title: c.name,
                kind: c.type === "video" ? "video" : "file",
                fileType: c.type === "video" ? null : c.type,
                minutes: c.duration ?? null,
                status: done ? "completed" : c.id === current?.lessonId ? "current" : "available",
                positionSeconds: position,
                watchedPct,
                minutesLeft: !done && seconds && position ? Math.max(1, Math.ceil((seconds - position) / 60)) : null,
                understood: record?.didYouUnderstand ?? false,
            } satisfies AppLesson;
        }),
    }));

    const total = flat.length;
    const completed = flat.filter((l) => l.done).length;
    return {
        modules,
        progress: { completed, total, pct: total ? Math.round((completed / total) * 100) : 0 },
        currentLessonId: current?.lessonId ?? null,
    };
}

/** Same rules as the website's Certificates page. null when the course has no certificate. */
export function certificateState(enrollment: Enrollment, reviewed: boolean): CertificateState | null {
    if (!enrollment.course.hasCertificate) return null;
    const request = enrollment.certificateRequest;
    if (request?.status === "approved") return { kind: "approved", approvedOn: (request.approvedAt ?? new Date()).toISOString() };
    if (request?.status === "rejected") return { kind: "needs_changes", reason: request.rejectionReason ?? "" };
    if (request?.status === "pending") return { kind: "pending" };
    return reviewed ? { kind: "ready" } : { kind: "needs_review" };
}

/** The latest lesson completion date, used as "Completed 26 Nov". */
const completedOn = (enrollment: Enrollment) => {
    let latest: Date | null = null;
    for (const mod of enrollment.studentModules) {
        for (const c of mod.studentModuleComponents) {
            for (const r of c.studentLectureRecords) {
                if (r.completedAt && (!latest || r.completedAt > latest)) latest = r.completedAt;
            }
        }
    }
    return latest?.toISOString() ?? null;
};

/** One course as the app shows it. `withModules` adds the full lesson list (course screen). */
export function toAppCourse(enrollment: Enrollment, reviewed: Set<string>, withModules = false) {
    const { modules, progress, currentLessonId } = buildModules(enrollment);
    const current = currentLessonId
        ? modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleNumber: m.number, moduleTitle: m.title }))).find((l) => l.id === currentLessonId)
        : undefined;
    const course = enrollment.course;
    const hasReview = reviewed.has(course.id);

    return {
        id: course.id,
        enrollmentId: enrollment.id,
        title: course.title,
        slug: course.slug,
        category: course.category?.name ?? null,
        thumbnail: course.thumbnail ?? null,
        telegramUrl: course.telegramLink ?? null,
        completed: enrollment.lecturesCompleted,
        completedOn: enrollment.lecturesCompleted ? completedOn(enrollment) : null,
        progress,
        currentLesson: current
            ? {
                id: current.id,
                code: current.code,
                title: current.title,
                kind: current.kind,
                moduleNumber: current.moduleNumber,
                moduleTitle: current.moduleTitle,
                minutesLeft: current.minutesLeft,
            }
            : null,
        hasReview,
        certificate: certificateState(enrollment, hasReview),
        ...(withModules ? { modules } : {}),
    };
}

/**
 * A lesson the signed-in student may use: it must sit in their own live enrollment.
 * Anything else is a 404, so lesson ids can't be probed.
 */
export async function findOwnLesson(userId: string, lessonId: string) {
    const lesson = await prisma.studentModuleComponent.findFirst({
        where: {
            id: lessonId,
            deletedAt: null,
            studentModule: { deletedAt: null },
            student: { userId, deletedAt: null, course: { deletedAt: null } },
        },
        include: { studentModule: { select: { id: true, studentId: true } } },
    });
    if (!lesson) throw new MobileError(404, "lesson_not_found", "This lesson isn't available.");
    return lesson;
}

/** Lesson id → its code ("3.2") and title, across the student's live enrollments. */
export async function lessonCodes(userId: string, courseId?: string) {
    const modules = await prisma.studentModule.findMany({
        where: { deletedAt: null, student: { userId, deletedAt: null, ...(courseId ? { courseId } : {}) } },
        orderBy: order,
        select: {
            studentId: true,
            studentModuleComponents: { where: { deletedAt: null }, orderBy: order, select: { id: true, name: true } },
        },
    });
    const codes = new Map<string, { code: string; title: string }>();
    const moduleNumber = new Map<string, number>();
    for (const mod of modules) {
        const n = (moduleNumber.get(mod.studentId) ?? 0) + 1;
        moduleNumber.set(mod.studentId, n);
        mod.studentModuleComponents.forEach((c, i) => codes.set(c.id, { code: `${n}.${i + 1}`, title: c.name }));
    }
    return codes;
}
