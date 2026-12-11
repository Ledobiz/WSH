import { Prisma } from "@prisma/client";

/** A review as the app shows it (designs 12a and 14). */
export const toAppReview = (r: Prisma.StudentReviewGetPayload<{ include: { course: { select: { id: true; title: true } } } }>) => ({
    id: r.id,
    courseId: r.courseId,
    courseTitle: r.course.title,
    rating: r.rating,
    comment: r.comment,
    images: r.images,
    anonymous: r.isAnonymous,
    /** Approved reviews appear on the course page. */
    published: r.isApproved,
    reply: r.reply,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
});
