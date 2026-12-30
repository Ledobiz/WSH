import { Prisma } from "@prisma/client";
import prisma from "@/src/lib/prisma";
import { clearReviewsCache } from "@/src/lib/public-cache";

// Server-only review rules, shared by the website's review actions and the mobile API.
// Not a 'use server' file: these take a user id, so they must never be callable from a browser.

export const REVIEW_MAX_IMAGES = 6;
const COMMENT_MAX = 2000;

const REVIEW_INCLUDE = { course: { select: { id: true, title: true, thumbnail: true } } } satisfies Prisma.StudentReviewInclude;

export type ReviewResult = {
    success: boolean;
    message: string;
    review: Prisma.StudentReviewGetPayload<{ include: typeof REVIEW_INCLUDE }> | null;
};
const failed = (message: string): ReviewResult => ({ success: false, message, review: null });

type ReviewInput = { rating: number; comment: string; anonymous: boolean };

/** Returns an error message, or the cleaned rating and comment. */
function validate(data: ReviewInput): { ok: false; error: string } | { ok: true; rating: number; comment: string } {
    const rating = Math.round(Number(data.rating));
    const comment = typeof data.comment === "string" ? data.comment.trim() : "";
    if (!(rating >= 1 && rating <= 5)) return { ok: false, error: "Please select a rating between 1 and 5." };
    if (!comment) return { ok: false, error: "Please write a review." };
    if (comment.length > COMMENT_MAX) return { ok: false, error: `Your review is too long (${COMMENT_MAX} characters max).` };
    return { ok: true, rating, comment };
}

/**
 * Checks a new review before anything is uploaded: valid rating and text, enrolled, and not
 * reviewed already. Returns the failure to send back, or what's needed to save it.
 */
export async function checkNewReview(
    userId: string,
    courseId: string,
    data: ReviewInput,
): Promise<{ failure: ReviewResult } | { failure: null; valid: { rating: number; comment: string }; studentId: string }> {
    const valid = validate(data);
    if (!valid.ok) return { failure: failed(valid.error) };

    const student = await prisma.student.findFirst({ where: { userId, courseId, deletedAt: null }, select: { id: true } });
    if (!student) return { failure: failed("You are not enrolled in this course.") };

    // Prevent duplicate reviews for the same course
    const existing = await prisma.studentReview.findFirst({ where: { userId, courseId }, select: { id: true } });
    if (existing) return { failure: failed("You have already reviewed this course. You can edit your existing review.") };

    return { failure: null, valid: { rating: valid.rating, comment: valid.comment }, studentId: student.id };
}

/** Creates the student's review of a course they're enrolled in. `imageUrls` are already uploaded. */
export async function createReviewForUser(userId: string, courseId: string, data: ReviewInput & { imageUrls: string[] }): Promise<ReviewResult> {
    const check = await checkNewReview(userId, courseId, data);
    if (check.failure) return check.failure;
    const { valid, studentId } = check;
    const student = { id: studentId };

    const review = await prisma.studentReview.create({
        data: {
            userId,
            studentId: student.id,
            courseId,
            rating: valid.rating,
            comment: valid.comment,
            images: data.imageUrls,
            isAnonymous: Boolean(data.anonymous),
        },
        include: REVIEW_INCLUDE,
    });

    await prisma.student.update({ where: { id: student.id }, data: { submittedReview: true } });

    return { success: true, message: "Review submitted! Thank you for your feedback.", review };
}

/** Updates the student's own review. `images` is the full new list of photo addresses. */
export async function updateReviewForUser(userId: string, reviewId: string, data: ReviewInput & { images: string[] }): Promise<ReviewResult> {
    const owned = await prisma.studentReview.findFirst({ where: { id: reviewId, userId }, select: { id: true } });
    if (!owned) return failed("Review not found.");

    const valid = validate(data);
    if (!valid.ok) return failed(valid.error);

    const review = await prisma.studentReview.update({
        where: { id: reviewId },
        data: { rating: valid.rating, comment: valid.comment, images: data.images, isAnonymous: Boolean(data.anonymous) },
        include: REVIEW_INCLUDE,
    });

    // The review may already be published.
    clearReviewsCache();

    return { success: true, message: "Review updated!", review };
}
