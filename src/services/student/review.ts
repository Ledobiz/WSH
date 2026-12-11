'use server'

 

import prisma from "@/src/lib/prisma";
import { requireUser } from "@/src/lib/auth-guard";
import { fileToBuffer, uploadToCloudinary } from "@/src/utils/server_functions";
import { checkNewReview, createReviewForUser, updateReviewForUser } from "@/src/lib/reviews";

const uploadReviewImages = async (files: File[]): Promise<string[]> => {
    const uploaded: string[] = [];

    for (const file of files) {
        const buffer = await fileToBuffer(file);
        const result = await uploadToCloudinary(buffer, 'reviews');
        uploaded.push(result.url);
    }

    return uploaded;
};

// Enrolled courses + the user's reviews, used to drive the reviews page.
export const getReviewData = async (userId: string) => {
    try {
        const user = await requireUser();
        if (user.id !== userId) throw new Error('Not allowed');

        const [students, reviews] = await Promise.all([
            prisma.student.findMany({
                where: {
                    userId,
                    deletedAt: null,
                },
                orderBy: {
                    createdAt: 'desc',
                },
                include: {
                    course: {
                        select: {
                            id: true,
                            title: true,
                            thumbnail: true,
                        }
                    }
                }
            }),
            prisma.studentReview.findMany({
                where: {
                    userId,
                },
                orderBy: {
                    updatedAt: 'desc',
                },
                include: {
                    course: {
                        select: {
                            id: true,
                            title: true,
                            thumbnail: true,
                        }
                    }
                }
            }),
        ]);

        const enrolledCourses = students.map((student) => ({
            studentId: student.id,
            courseId: student.course.id,
            title: student.course.title,
            thumbnail: student.course.thumbnail,
            completed: student.lecturesCompleted,
        }));

        return {
            success: true,
            message: 'Success',
            enrolledCourses,
            reviews,
        };
    } catch (error) {
        console.log('Error fetching review data:', error);
        return {
            success: false,
            message: 'Failed to fetch reviews.',
            enrolledCourses: [],
            reviews: [],
        };
    }
}

export const createReview = async (
    userId: string,
    courseId: string,
    data: { rating: number; comment: string; anonymous: boolean; images: File[] }
) => {
    try {
        // Only for the signed-in student; never trust a userId from the browser.
        const user = await requireUser();
        if (user.id !== userId) {
            return { success: false, message: 'You are not allowed to do that.', review: null };
        }

        // Check the rules before uploading anything, then again inside createReviewForUser.
        const check = await checkNewReview(userId, courseId, data);
        if (check.failure) return check.failure;

        const imageUrls = data.images.length ? await uploadReviewImages(data.images) : [];
        return await createReviewForUser(userId, courseId, { ...data, imageUrls });
    } catch (error) {
        console.log('Error creating review:', error);
        return {
            success: false,
            message: 'Failed to submit review. Please try again.',
            review: null,
        };
    }
}

export const updateReview = async (
    reviewId: string,
    data: { rating: number; comment: string; anonymous: boolean; existingImages: string[]; newImages: File[] }
) => {
    try {
        const user = await requireUser();
        const owned = await prisma.studentReview.findFirst({ where: { id: reviewId, userId: user.id }, select: { id: true } });
        if (!owned) {
            return { success: false, message: 'Review not found.', review: null };
        }

        const uploaded = data.newImages.length ? await uploadReviewImages(data.newImages) : [];
        return await updateReviewForUser(user.id, reviewId, { ...data, images: [...data.existingImages, ...uploaded] });
    } catch (error) {
        console.log('Error updating review:', error);
        return {
            success: false,
            message: 'Failed to update review. Please try again.',
            review: null,
        };
    }
}

export const deleteReview = async (reviewId: string) => {
    try {
        const user = await requireUser();
        const review = await prisma.studentReview.findFirst({
            where: { id: reviewId, userId: user.id }
        });

        if (!review) {
            return {
                success: false,
                message: 'Review not found.',
            };
        }

        // Published reviews are part of the public course page and can't be removed.
        if (review.isApproved) {
            return {
                success: false,
                message: 'This review has been published and can no longer be deleted.',
            };
        }

        await prisma.$transaction(async (tx) => {
            // Re-check inside the transaction in case it was approved meanwhile.
            const { count } = await tx.studentReview.deleteMany({ where: { id: reviewId, userId: user.id, isApproved: false } });
            if (count === 0) throw new Error('REVIEW_PUBLISHED');
            await tx.student.updateMany({
                where: { userId: review.userId, courseId: review.courseId },
                data: { submittedReview: false },
            });
        });

        return {
            success: true,
            message: 'Review deleted successfully.',
        };
    } catch (error) {
        if ((error as Error)?.message === 'REVIEW_PUBLISHED') {
            return { success: false, message: 'This review has been published and can no longer be deleted.' };
        }
        console.log('Error deleting review:', error);
        return {
            success: false,
            message: 'Failed to delete review. Please try again.',
        };
    }
}
