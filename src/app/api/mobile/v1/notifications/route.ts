import { NextRequest } from "next/server";
import prisma from "@/src/lib/prisma";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW_MS = 60 * 24 * 60 * 60 * 1000; // notifications from the last 60 days
/** Lessons added this long after the student enrolled count as "new". */
const NEW_LESSON_AFTER_MS = 60 * 60 * 1000;

type Notice = {
    id: string;
    kind: "certificate" | "changes" | "review" | "lesson" | "announcement";
    title: string;
    body: string;
    at: Date;
    unread: boolean;
    /** The app screen to open; empty for a message from the team. */
    href: string;
};

/**
 * GET /api/mobile/v1/notifications — Notifications (02c), built from data the website already
 * has: certificate decisions, finished courses not yet reviewed, lessons added to a course, and
 * messages the team sent to everyone using the app (admin "App Notifications").
 * Reminders that only the phone knows (check-ins, finished downloads) are made by the app.
 */
export const GET = handle(async (req: NextRequest) => {
    const { user, device } = await requireMobileUser(req);
    const since = new Date(Date.now() - WINDOW_MS);

    const [requests, enrollments, reviewed, announcements] = await Promise.all([
        prisma.certificateRequest.findMany({
            where: { userId: user.id, status: { in: ["approved", "rejected"] }, reviewedAt: { gte: since } },
            select: { id: true, status: true, reviewedAt: true, attempt: true, course: { select: { id: true, title: true } } },
        }),
        prisma.student.findMany({
            where: { userId: user.id, deletedAt: null, course: { deletedAt: null } },
            select: {
                id: true,
                createdAt: true,
                lecturesCompleted: true,
                course: { select: { id: true, title: true } },
                studentModuleComponents: {
                    where: { deletedAt: null, studentModule: { deletedAt: null }, createdAt: { gte: since } },
                    orderBy: { createdAt: "desc" },
                    select: { id: true, name: true, createdAt: true, studentLectureRecords: { select: { completedAt: true } } },
                },
            },
        }),
        prisma.studentReview.findMany({ where: { userId: user.id }, select: { courseId: true } }),
        prisma.mobileAnnouncement.findMany({
            where: { deletedAt: null, createdAt: { gte: since } },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: { id: true, title: true, body: true, createdAt: true },
        }),
    ]);
    const hasReview = new Set(reviewed.map((r) => r.courseId));

    const notices: Omit<Notice, "unread">[] = announcements.map((a) => ({
        id: `announcement-${a.id}`,
        kind: "announcement",
        title: a.title,
        body: a.body,
        at: a.createdAt,
        href: "",
    }));
    for (const r of requests) {
        if (r.status === "approved") {
            notices.push({ id: `cert-${r.id}-${r.attempt}`, kind: "certificate", title: "Your certificate is ready", body: `${r.course.title} was approved. Download or share it now.`, at: r.reviewedAt!, href: "/certificates" });
        } else {
            notices.push({ id: `changes-${r.id}-${r.attempt}`, kind: "changes", title: "Certificate needs changes", body: `${r.course.title}: see what to fix and re-submit.`, at: r.reviewedAt!, href: "/certificates" });
        }
    }

    for (const e of enrollments) {
        const lessons = e.studentModuleComponents;
        if (e.lecturesCompleted && !hasReview.has(e.course.id)) {
            // Dated when the last lesson was finished.
            const finished = lessons.flatMap((l) => l.studentLectureRecords.map((r) => r.completedAt)).filter(Boolean) as Date[];
            const at = finished.sort((a, b) => b.getTime() - a.getTime())[0];
            if (at) notices.push({ id: `review-${e.id}`, kind: "review", title: `How was ${e.course.title}?`, body: "You finished the course. Leave a quick review to help other students.", at, href: `/review/${e.course.id}` });
        }
        const added = lessons.filter((l) => l.createdAt.getTime() - e.createdAt.getTime() > NEW_LESSON_AFTER_MS);
        if (added.length) {
            const [latest] = added;
            notices.push({
                id: `lesson-${latest.id}`,
                kind: "lesson",
                title: added.length === 1 ? "New lesson in your course" : `${added.length} new lessons in your course`,
                body: added.length === 1 ? `${e.course.title}: "${latest.name}" was added.` : `${e.course.title}: "${latest.name}" and more were added.`,
                at: latest.createdAt,
                href: `/course/${e.course.id}`,
            });
        }
    }

    const readAt = device.notificationsReadAt?.getTime() ?? 0;
    const notifications: Notice[] = notices
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, 50)
        .map((n) => ({ ...n, unread: n.at.getTime() > readAt }));

    return ok({ notifications, unreadCount: notifications.filter((n) => n.unread).length });
});
