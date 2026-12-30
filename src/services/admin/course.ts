'use server'

import { requireAdmin } from "@/src/lib/auth-guard";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { clearShowcaseCache } from "@/src/lib/public-cache";
import { deleteFromCloudinary, fileToBuffer, uploadToCloudinary } from "@/src/utils/server_functions";
import { getFirstErrorFromFieldSubmission, sluggify } from "@/src/utils/client_functions";
import { CreateCourseValidation } from "@/src/validations/CourseValidation";
import { paginate } from "@/src/utils/pagination";
import { Course } from "@prisma/client";

export const fetchAllCourses = async (page: number = 1, pageSize: number = 20, searchTerm?: string) => {
    await requireAdmin();
    const result = await paginate<Course>(prisma.course, {
        page,
        pageSize,
        search: searchTerm,
        searchFields: ['title'],
        where: { deletedAt: null },
        include: {
            category: true,
            courseModules: {
                where: {
                    deletedAt: null,
                },
                include: {
                    moduleComponents: {
                        where: {
                            deletedAt: null,
                        }
                    }
                }
            }
        },
    });

    if (!result.success || !result.data?.length) {
        return result;
    }

    const courseIds = result.data.map((c) => c.id);
    const enrolledCounts = await prisma.student.groupBy({
        by: ['courseId'],
        where: {
            courseId: { in: courseIds },
            deletedAt: null,
        },
        _count: { id: true },
    });

    const countByCourseId = Object.fromEntries(
        enrolledCounts.map((row) => [row.courseId, row._count.id])
    );

    const dataWithEnrolled = result.data.map((course) => ({
        ...course,
        enrolledCount: countByCourseId[course.id] ?? 0,
    }));

    return {
        ...result,
        data: dataWithEnrolled,
    };
}

export const fetchActiveCourses = async () => {
    await requireAdmin();
    try {
        const courses = await prisma.course.findMany({
            where: {
                isActive: true,
                deletedAt: null,
            },
            orderBy: {
                createdAt: 'desc',
            },
            include: {
                category: true,
                courseModules: {
                    where: {
                        deletedAt: null,
                    },
                    include: {
                        moduleComponents: {
                            where: {
                                deletedAt: null,
                            }
                        }
                    }
                }
            },
        });

        return {
            success: true,
            message: 'Success',
            courses,
        }
    } catch (error) {
        console.log(error);
        return {
            success: false,
            message: 'Something went wrong',
            courses: []
        }
    }
}

export const createCourse = async (unsafeData: z.infer<typeof CreateCourseValidation>) => {
    await requireAdmin();
    const { success, data, error } = CreateCourseValidation.safeParse(unsafeData);

    if (!success) {
        return {
            success: false,
            message: getFirstErrorFromFieldSubmission(error.flatten().fieldErrors),
        }
    }

    // Convert files to buffers
    if (!data.thumbnail || !data.banner) {
        throw new Error('Thumbnail and banner images are required.');
    }

    const thumbnailBuffer = await fileToBuffer(data.thumbnail);
    const bannerBuffer = await fileToBuffer(data.banner);

    // Upload to Cloudinary
    const [thumbnailUpload, bannerUpload] = await Promise.all([
        uploadToCloudinary(thumbnailBuffer, 'courses/thumbnails'),
        uploadToCloudinary(bannerBuffer, 'courses/banners'),
    ]);

    try {
        const course = await prisma.course.create({
            data: {
                title: data.title,
                slug: sluggify(data.title),
                description: data.description,
                isActive: data.isActive,
                categoryId: data.categoryId,
                originalFee: data.originalFee,
                discountedFee: data.discountedFee,
                thumbnail: thumbnailUpload.url,
                thumbnailPublicId: thumbnailUpload.publicId,
                banner: bannerUpload.url,
                bannerPublicId: bannerUpload.publicId,
                previewVideo: data.previewVideo,
                isFree: data.isFree,
                hasCertificate: data.hasCertificate,
                seoTitle: data.seoTitle,
                seoDescription: data.seoDescription,
                seoKeywords: data.seoKeywords,
                whoIsCourseFor: data.whoIsCourseFor,
                telegramLink: data.telegramLink,
                updatedAt: new Date(),
            }
        });

        if (course == null) {
            return {
                success: false,
                message: 'Something went wrong. Please try',
            }
        }

        return {
            success: true,
            message: 'Course has been created successfully.',
            course,
        }
    }
    catch (error) {
        console.log(error);

        if (thumbnailUpload) await deleteFromCloudinary(thumbnailUpload.publicId);
        if (bannerUpload) await deleteFromCloudinary(bannerUpload.publicId);

        return {
            success: false,
            message: 'Something went wrong, we could not create the course. Please try again.'
        }
    }
}

export const updateCourse = async (id: string, unsafeData: z.infer<typeof CreateCourseValidation>) => {
    await requireAdmin();
    const { success, data, error } = CreateCourseValidation.safeParse(unsafeData);

    if (!success) {
        return {
            success: false,
            message: getFirstErrorFromFieldSubmission(error.flatten().fieldErrors),
        }
    }

    let newThumbnail: { url: string; publicId: string } | null = null;
    let newBanner: { url: string; publicId: string } | null = null;

    try {
        const course = await prisma.course.findFirst({
            where: {
                id: id,
                deletedAt: null,
            },
        });

        if (!course) {
            return {
                success: false,
                message: 'Invalid request, the category cannot be found.'
            }
        }

        // Check for uniqueness
        const alreadyExisting = await prisma.course.findFirst({
            where: {
                slug: sluggify(data.title),
                deletedAt: null,
                NOT: {
                    id: id
                }
            }
        });

        if (alreadyExisting) {
            return {
                success: false,
                message: 'Course name already exists, please choose another.',
            }
        }

        if (data.thumbnail) {
            newThumbnail = await uploadToCloudinary(
                await fileToBuffer(data.thumbnail),
                'courses/thumbnails'
            );
        }

        if (data.banner) {
            newBanner = await uploadToCloudinary(
                await fileToBuffer(data.banner),
                'courses/banners'
            );
        }

        const editCourse = await prisma.course.update({
            where: {
                id: id,
            },
            data: {
                title: data.title,
                slug: sluggify(data.title),
                description: data.description,
                isActive: data.isActive,
                categoryId: data.categoryId,
                originalFee: data.originalFee,
                discountedFee: data.discountedFee,
                thumbnail: newThumbnail ? newThumbnail.url : course.thumbnail,
                thumbnailPublicId: newThumbnail ? newThumbnail.publicId : course.thumbnailPublicId,
                banner: newBanner ? newBanner.url : course.banner,
                bannerPublicId: newBanner ? newBanner.publicId : course.bannerPublicId,
                previewVideo: data.previewVideo,
                isFree: data.isFree,
                hasCertificate: data.hasCertificate,
                seoTitle: data.seoTitle,
                seoDescription: data.seoDescription,
                seoKeywords: data.seoKeywords,
                whoIsCourseFor: data.whoIsCourseFor,
                telegramLink: data.telegramLink,
                updatedAt: new Date(),
            }
        });

        clearShowcaseCache();

        if (editCourse == null) {
            return {
                success: false,
                message: 'Something went wrong. Please try again.',
            }
        }

        // Delete old images AFTER successful DB update
        if (newThumbnail && course.thumbnailPublicId) {
            await deleteFromCloudinary(course.thumbnailPublicId);
        }

        if (newBanner && course.bannerPublicId) {
            await deleteFromCloudinary(course.bannerPublicId);
        }

        return {
            success: true,
            message: 'Course has been updated successfully',
            course: editCourse,
        }
    }
    catch (error) {
        console.log(error);

        // Rollback uploaded images if DB update fails
        if (newThumbnail) await deleteFromCloudinary(newThumbnail.publicId);
        if (newBanner) await deleteFromCloudinary(newBanner.publicId);

        return {
            success: false,
            message: 'Something went wrong. Please try again.'
        }
    }
}

export const deleteCourse = async (id: string) => {
    await requireAdmin();
    try {
        const course = await prisma.course.findFirst({
            where: {
                id: id,
                deletedAt: null,
            }
        });

        if (!course) {
            return {
                success: false,
                message: 'Course not found',
            }
        }

        // Check if course has any enrolled students
        const studentCount = await prisma.student.count({
            where: {
                courseId: id,
                deletedAt: null
            }
        });

        if (studentCount > 0) {
            return {
                success: false,
                message: `Cannot delete course. There are ${studentCount} student(s) enrolled in this course. Please remove all students before deleting the course.`,
            }
        }

        /*const thumbnailPublicId = course.thumbnailPublicId;
        const bannerPublicId = course.bannerPublicId;*/

        const deleted = await prisma.$transaction([
            prisma.course.update({
                where: { id },
                data: { deletedAt: new Date() },
            }),
            prisma.courseModule.updateMany({
                where: { courseId: id },
                data: { deletedAt: new Date() },
            }),
            prisma.moduleComponent.updateMany({
                where: {
                    courseModule: {
                        courseId: id,
                    },
                },
                data: { deletedAt: new Date() },
            }),
        ]);
        clearShowcaseCache();

        if (!deleted) {
            return {
                success: false,
                message: 'Course not deleted, please try again later.',
            }
        }

        /*if (thumbnailPublicId) await deleteFromCloudinary(thumbnailPublicId);
        if (bannerPublicId) await deleteFromCloudinary(bannerPublicId);*/

        return {
            success: true,
            message: 'Course was deleted successfully',
        }
    } catch (error) {
        console.log(error);
        return {
            success: false,
            errors: 'Something went wrong. Please try again.'
        }
    }
}