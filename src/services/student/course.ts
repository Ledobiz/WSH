'use server'

/* eslint-disable @typescript-eslint/no-explicit-any */

import { Resend } from "resend";
import ConfirmationEmail from "@/src/components/emails/ConfirmationEmail";
import prisma from "@/src/lib/prisma";
import { render } from "@react-email/render";
import { Prisma } from "@prisma/client";
import { requireAdmin, requireSelf, requireUser, resolveActingUserId } from "@/src/lib/auth-guard";

export const ongoingCourses = async (userId: string) => {
    try {
        userId = await resolveActingUserId(userId);
        const courses = await prisma.student.findMany({
            where: {
                userId,
                deletedAt: null
            },
            orderBy: {
                createdAt: 'desc',
            },
            include: {
                course: {
                    include: {
                        category: true
                    },
                },
                studentModules: {
                    where: {
                        deletedAt: null,
                    },
                    orderBy: [
                        { sorting: { sort: 'asc', nulls: 'last' } },
                        { createdAt: 'asc' },
                    ],
                    include: {
                        studentModuleComponents: {
                            where: {
                                deletedAt: null
                            },
                            orderBy: [
                                { sorting: { sort: 'asc', nulls: 'last' } },
                                { createdAt: 'asc' },
                            ]
                        }
                    }
                }
            }
        });

        const refinedCourses = await Promise.all(
            courses.map(async (course) => ({
                ...course,
                lastLectureData: course.lastLectureId
                    ? await componentInfo(course.lastLectureId)
                    : null,
            }))
        );

        return {
            success: true,
            message: 'Success',
            courses: refinedCourses,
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

export const recentlyAddedCourses = async () => {
    try {
        const courses = await prisma.course.findMany({
            where: {
                isActive: true,
                deletedAt: null,
            },
            include: {
                category: true
            },
            orderBy: {
                createdAt: 'desc',
            }
        });

        return {
            success: true,
            message: 'Success',
            courses,
        }
    }
    catch (error) {
        console.log(error);
        return {
            success: false,
            message: 'Something went wrong',
            courses: [],
        }
    }
}

export const myLecture = async (userId?: string, courseId?: string, moduleId?: string, componentId?: string) => {
    try {
        userId = await resolveActingUserId(userId);
        const student = await prisma.student.findFirst({
            where: {
                userId,
                courseId,
                deletedAt: null
            },
            include: {
                course: true,
                studentModules: {
                    where: {
                        deletedAt: null
                    },
                    orderBy: [
                        { sorting: { sort: 'asc', nulls: 'last' } },
                        { createdAt: 'asc' },
                    ],
                    include: {
                        studentModuleComponents: {
                            where: {
                                deletedAt: null
                            },
                            orderBy: [
                                { sorting: { sort: 'asc', nulls: 'last' } },
                                { createdAt: 'asc' },
                            ]
                        }
                    }
                }
            }
        });

        if (!student) {
            return {
                success: false,
                message: 'Something went wrong',
                data: {
                    currentModuleId: null,
                    currentComponentId: null,
                    currentComponent: null,
                    currentModuleData: {},
                    allComponents: [],
                    student: {},
                    course: null,
                    nextPrevious: {},
                    lecturesCompleted: 0,
                    totalLectures: 0,
                }
            }
        }

        let currentModule = moduleId;
        let currentComponentId = componentId;
        let component = null;
        let studentModule = null;
        let lecturesCompleted = 0;
        let totalLectures = 0;
        let fetchNextComponent = false;

        if (student.lastLectureId && !moduleId && !componentId) { // No moduleId or componentId provided, fetch last accessed lecture
            // Get the component details
            const lastLectureComponent = await prisma.studentModuleComponent.findFirst({
                where: {
                    id: student.lastLectureId,
                    deletedAt: null
                }
            });

            if (lastLectureComponent) { // If the component exists, set the moduleId and componentId so that the lecture resumes from there
                moduleId = lastLectureComponent.studentModuleId;
                componentId = lastLectureComponent.id;

                // Check if this lecture has been completed already.
                const lectureRecord = await prisma.studentLectureRecord.findFirst({
                    where: {
                        studentModuleId: moduleId,
                        studentModuleComponentId: componentId,
                        deletedAt: null
                    }
                });

                if (lectureRecord && lectureRecord.status === 'completed') {
                    fetchNextComponent = true;
                }
            }
        }

        if (!moduleId) { // Fetch the first module and its first component if moduleId is not provided
            studentModule = await prisma.studentModule.findFirst({
                where: {
                    studentId: student?.id,
                    isActive: true,
                    deletedAt: null
                },
                include: {
                    studentModuleComponents: {
                        where: {
                            deletedAt: null
                        }
                    }
                },
                orderBy: [
                    { sorting: { sort: 'asc', nulls: 'last' } },
                    { createdAt: 'asc' },
                ],
            });

            // Get the first component of the module
            if (studentModule) {
                const moduleComponent = await prisma.$queryRaw<
                    Array<{
                        id: string;
                        lectureRecordId: string | null;
                        lectureStatus: string | null;
                        [key: string]: any;
                    }>
                >(Prisma.sql`
                    SELECT smc.*, slr."id" AS "lectureRecordId", slr."status" AS "lectureStatus"
                    FROM "StudentModuleComponent" smc
                    LEFT JOIN "StudentLectureRecord" slr
                        ON slr."studentModuleComponentId" = smc."id"
                        AND slr."studentModuleId" = ${studentModule.id}
                        AND slr."deletedAt" IS NULL
                    WHERE smc."studentModuleId" = ${studentModule.id}
                        AND smc."deletedAt" IS NULL
                    ORDER BY smc."sorting" ASC NULLS LAST, smc."createdAt" ASC
                    LIMIT 1
                `);

                if (moduleComponent.length > 0) {
                    component = moduleComponent[0];
                    currentComponentId = component.id;
                }

                currentModule = studentModule.id;
            }
        }
        else {
            // Fetch the specificed module
            studentModule = await prisma.studentModule.findFirst({
                where: {
                    id: moduleId,
                    studentId: student?.id,
                    isActive: true,
                    deletedAt: null
                },
                orderBy: {
                    createdAt: 'asc'
                },
            });

            // Get the first component of the module
            if (studentModule) {
                const moduleComponent = await prisma.$queryRaw<
                    Array<{
                        id: string;
                        lectureRecordId: string | null;
                        lectureStatus: string | null;
                        [key: string]: any;
                    }>
                >(Prisma.sql`
                    SELECT smc.*, slr."id" AS "lectureRecordId", slr."status" AS "lectureStatus"
                    FROM "StudentModuleComponent" smc
                    LEFT JOIN "StudentLectureRecord" slr
                        ON slr."studentModuleComponentId" = smc."id"
                        AND slr."studentModuleId" = ${studentModule.id}
                        AND slr."deletedAt" IS NULL
                    WHERE smc."studentModuleId" = ${studentModule.id}
                        AND smc."id" = ${componentId}
                        AND smc."deletedAt" IS NULL
                    ORDER BY smc."createdAt" ASC
                    LIMIT 1
                `);

                if (moduleComponent.length > 0) {
                    component = moduleComponent[0];
                    currentComponentId = component.id;
                }

                currentModule = studentModule.id;
            }
        }

        // If the last accessed lecture was completed, auto-advance to the next lecture
        if (fetchNextComponent && currentModule && currentComponentId) {
            const np = await getNextAndPreviousComponents(currentModule, currentComponentId, student.id);
            if (np?.nextComponent) {
                const targetModuleId = np.nextModule || currentModule;
                const targetComponentId = np.nextComponent;

                const targetStudentModule = await prisma.studentModule.findFirst({
                    where: {
                        id: targetModuleId,
                        studentId: student.id,
                        isActive: true,
                        deletedAt: null,
                    },
                    orderBy: {
                        createdAt: 'asc'
                    },
                });

                if (targetStudentModule) {
                    const targetComponent = await prisma.$queryRaw<
                        Array<{
                            id: string;
                            lectureRecordId: string | null;
                            lectureStatus: string | null;
                            [key: string]: any;
                        }>
                    >(Prisma.sql`
                        SELECT smc.*, slr."id" AS "lectureRecordId", slr."status" AS "lectureStatus"
                        FROM "StudentModuleComponent" smc
                        LEFT JOIN "StudentLectureRecord" slr
                            ON slr."studentModuleComponentId" = smc."id"
                            AND slr."studentModuleId" = ${targetStudentModule.id}
                            AND slr."deletedAt" IS NULL
                        WHERE smc."studentModuleId" = ${targetStudentModule.id}
                            AND smc."id" = ${targetComponentId}
                            AND smc."deletedAt" IS NULL
                        ORDER BY smc."createdAt" ASC
                        LIMIT 1
                    `);

                    if (targetComponent.length > 0) {
                        component = targetComponent[0];
                        currentComponentId = targetComponent[0].id;
                        currentModule = targetStudentModule.id;
                        studentModule = targetStudentModule;
                    }
                }
            }
        }

        // Record the last lecture accessed by the student
        await prisma.student.update({
            where: { id: student?.id },
            data: { lastLectureId: currentComponentId }
        });

        const modulesAndComponents = [];

        for (const mod of student?.studentModules || []) {
            const moduleComponents = await lectureModuleComponent(mod.id) as any[];

            modulesAndComponents.push({
                ...mod,
                components: moduleComponents
            });
        }

        // Count completed lectures from the modulesAndComponents
        for (const mod of modulesAndComponents) {
            for (const comp of mod.components) {
                totalLectures += 1;

                if (comp.lectureStatus === 'completed') {
                    lecturesCompleted += 1;
                }
            }
        }

        // Self-repair: progress shows 100% but the enrollment was never flagged.
        if (totalLectures > 0 && lecturesCompleted === totalLectures && !student.lecturesCompleted) {
            try {
                if (await syncCourseCompletion(student.id)) student.lecturesCompleted = true;
            } catch (error) {
                console.log('Error repairing course completion flag:', error);
            }
        }

        return {
            success: true,
            message: 'Success',
            data: {
                currentModuleId: currentModule,
                currentComponentId,
                currentComponent: component,
                currentModuleData: studentModule,
                modulesAndComponents,
                student,
                course: student?.course || null,
                lecturesCompleted,
                totalLectures,
                nextPrevious: await getNextAndPreviousComponents(currentModule ?? '', currentComponentId ?? '', student.id)
            }
        }
    }
    catch (error) {
        console.log('Error fetching lecture:', error);
        return {
            success: false,
            message: 'Something went wrong',
            data: {
                currentModuleId: null,
                currentComponentId: null,
                currentComponent: null,
                currentModuleData: {},
                allComponents: [],
                student: {},
                course: null,
                lecturesCompleted: 0,
                totalLectures: 0,
                nextPrevious: {}
            }
        }
    }
}

export const lectureIsComplete = async (studentModuleId: string, studentModuleComponentId: string) => {
    try {
        const user = await requireUser();
        const ownLecture = await prisma.studentModuleComponent.findFirst({
            where: {
                id: studentModuleComponentId,
                studentModuleId,
                deletedAt: null,
                student: { userId: user.id, deletedAt: null },
            },
            select: { id: true },
        });
        if (!ownLecture) {
            return {
                success: false,
                message: 'Failed to mark lecture as complete. Please try again.'
            }
        }

        // Insert or update the lecture record
        await prisma.studentLectureRecord.upsert({
            where: {
                studentModuleId_studentModuleComponentId: {
                    studentModuleId,
                    studentModuleComponentId
                }
            },
            update: {
                status: 'completed'
            },
            create: {
                studentModuleId,
                studentModuleComponentId,
                status: 'completed'
            }
        });

        // Flag the course as completed in the same request, so it can't be lost
        // if the browser never makes a follow-up call. Best-effort: the lecture
        // itself is already saved, and myLecture repairs the flag on next load.
        try {
            const mod = await prisma.studentModule.findUnique({ where: { id: studentModuleId }, select: { studentId: true } });
            if (mod) await syncCourseCompletion(mod.studentId);
        } catch (error) {
            console.log('Error syncing course completion:', error);
        }

        return {
            success: true,
            message: 'Lecture marked as complete successfully.'
        };
    } catch (error) {
        console.log('Error marking lecture as complete:', error);
        return {
            success: false,
            message: 'Failed to mark lecture as complete. Please try again.'
        }
    }
}

// Server-only: called from Inngest, which has no session. Never import this into client code.
export const populateCourseContentForStudent = async (userId: string, courseId: string) => {
    try {
        const student = await prisma.student.findFirst({
            where: {
                userId,
                courseId,
                deletedAt: null
            }
        });

        if (!student) {
            console.log(`Student with User ID ${userId} is not enrolled in course with ID ${courseId}.`);
            return;
        }

        if (student.courseContentAssigned) {
            console.log(`Course content already assigned to student with User ID ${userId} for course ID ${courseId}.`);
            return {
                success: false,
                message: `Course content already assigned to student with User ID ${userId} for course ID ${courseId}.`
            }
        }

        const modules = await prisma.courseModule.findMany({
            where: {
                courseId,
                isActive: true,
                deletedAt: null
            },
            include: {
                moduleComponents: {
                    where: {
                        isActive: true,
                        deletedAt: null
                    }
                }
            }
        });

        await prisma.$transaction(async (tx) => {
            for (const currentModule of modules) {
                const studentModule = await tx.studentModule.create({
                    data: {
                        studentId: student.id,
                        courseModuleId: currentModule.id,
                        name: currentModule.name,
                        description: currentModule.description,
                        sorting: currentModule.sorting,
                        totalDuration: currentModule.totalDuration,
                    }
                });

                // Populate the component of the module to the student.
                for (const component of currentModule.moduleComponents) {
                    await tx.studentModuleComponent.create({
                        data: {
                            studentId: student.id,
                            studentModuleId: studentModule.id,
                            moduleComponentId: component.id,
                            name: component.name,
                            description: component.description,
                            type: component.type,
                            vimeoVideoUrl: component.vimeoVideoUrl,
                            bunnyLibraryId: component.bunnyLibraryId,
                            embedVideoUrl: component.embedVideoUrl,
                            fileName: component.fileName,
                            fileNamePublicId: component.fileNamePublicId,
                            isPrerequisite: component.isPrerequisite,
                            isFree: component.isFree,
                            sorting: component.sorting,
                            duration: component.duration,
                        }
                    });
                }
            }
        });

        await prisma.student.update({
            where: { id: student.id },
            data: { courseContentAssigned: true }
        });

        return {
            success: true,
            message: 'Course contents have been populated for the student successfully.'
        }
    } catch (error) {
        console.log('Error populating course content for student:', error);

        return {
            success: false,
            message: 'Failed to populate course contents for the student. Please try again.'
        }
    }
}

// Server-only: called from Inngest, which has no session. Never import this into client code.
export const sendCourseConfirmationEmail = async (userId: string, courseId: string) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId }
        });

        const course = await prisma.course.findUnique({
            where: { id: courseId }
        });

        if (user && course) {
            const resend = new Resend(process.env.RESEND_API_KEY!);

            const emailHtml = await render(
                ConfirmationEmail({
                    studentName: user.name || 'Student',
                    courseName: course.title
                })
            );

            const { error } = await resend.emails.send({
                from: 'Women Skills Hub <support@womenskillshub.com>',
                to: user.email,
                subject: 'Welcome Aboard! Your Course Enrolment is Confirmed',
                html: emailHtml,
            });

            if (error) {
                console.log('Error sending course confirmation email:', error);
                return {
                    success: false,
                    message: 'Failed to send course confirmation email.'
                }
            }

            return {
                success: true,
                message: 'Course confirmation email sent successfully.'
            }
        }
        return {
            success: false,
            message: 'User or Course not found.'
        }
    } catch (error) {
        console.log('Error sending course confirmation email:', error);

        return {
            success: false,
            message: 'Failed to send course confirmation email.'
        }
    }
}

export const getUserProgressCounts = async (userId: string) => {
    try {
        userId = await resolveActingUserId(userId);
        const coursesCount = await prisma.student.count({
            where: {
                userId,
                deletedAt: null,
            }
        });

        const lecturesCompletedCount = await prisma.studentLectureRecord.count({
            where: {
                status: 'completed',
                deletedAt: null,
                studentModule: {
                    deletedAt: null,
                    student: {
                        userId,
                        deletedAt: null,
                    }
                }
            }
        });

        return {
            success: true,
            message: 'Success',
            data: {
                coursesCount,
                lecturesCompletedCount,
            }
        };
    } catch (error) {
        console.log('Error fetching user progress counts:', error);
        return {
            success: false,
            message: 'Failed to fetch progress counts',
            data: {
                coursesCount: 0,
                lecturesCompletedCount: 0,
            }
        };
    }
}

export const courseLectureIsCompleted = async (userId: string, courseId: string) => {
    try {
        userId = await resolveActingUserId(userId);
        const student = await prisma.student.findFirst({
            where: {
                userId,
                courseId,
                deletedAt: null
            }
        });

        if (!student) {
            return {
                success: false,
                message: 'Student not found for the given course.'
            };
        }

        // Kept for existing callers; the flag is now also set server-side in lectureIsComplete.
        await syncCourseCompletion(student.id);

        return {
            success: true,
            message: 'Lecture completion status updated successfully.'
        };
    }
    catch (error) {
        console.log('Error updating lecture completion status:', error);
        return {
            success: false,
            message: 'Failed to update lecture completion status.'
        };
    }
}

export const saveCourseReview = async (
    userId: string,
    courseId: string,
    studentId: string,
    ratingData: { rating: number; review: string; anonymous: boolean }
) => {
    try {
        if (!userId || !courseId || !studentId) {
            throw new Error('Missing identifiers for saving review');
        }
        userId = await requireSelf(userId);
        const ownEnrollment = await prisma.student.findFirst({
            where: { id: studentId, userId, courseId, deletedAt: null },
            select: { id: true },
        });
        if (!ownEnrollment) {
            throw new Error('Enrollment does not belong to the signed-in student');
        }

        // One review per enrollment (the Reviews page applies the same rule).
        const existing = await prisma.studentReview.findFirst({ where: { studentId }, select: { id: true } });
        if (existing) {
            await prisma.student.updateMany({ where: { id: studentId, submittedReview: false }, data: { submittedReview: true } });
            return {
                success: false,
                alreadyReviewed: true,
                message: 'You have already reviewed this course.',
            };
        }

        await prisma.$transaction(async (tx) => {
            await tx.studentReview.create({
                data: {
                    userId,
                    studentId,
                    courseId,
                    rating: ratingData.rating,
                    comment: ratingData.review,
                    isAnonymous: ratingData.anonymous,
                },
            });

            await tx.student.update({
                where: { id: studentId },
                data: { submittedReview: true },
            });
        });

        return {
            success: true,
            message: 'Course review saved successfully.',
        };
    } catch (error) {
        console.log('Error saving course review:', error);
        return {
            success: false,
            message: 'Failed to save course review.',
        };
    }
}

export const giveStudentNewlyAvailableLectureContents = async (userId: string, courseId: string) => {
    try {
        await requireAdmin();
        const student = await prisma.student.findFirst({
            where: {
                userId,
                courseId,
                deletedAt: null
            }
        });

        if (!student) {
            console.log(`Student with User ID ${userId} is not enrolled in course with ID ${courseId}.`);
            return {
                success: false,
                message: 'Student not found for the given course.'
            }
        }

        const modules = await prisma.courseModule.findMany({
            where: {
                courseId,
                isActive: true,
                deletedAt: null
            }
        });

        // We need to give the student any new modules or components that have been added since they enrolled.
        await prisma.$transaction(async (tx) => {
            for (const currentModule of modules) {
                let studentModule = await tx.studentModule.findFirst({
                    where: {
                        studentId: student.id,
                        courseModuleId: currentModule.id,
                        deletedAt: null
                    }
                });

                // New module added after student enrolled
                if (!studentModule) {
                    studentModule = await tx.studentModule.create({
                        data: {
                            studentId: student.id,
                            courseModuleId: currentModule.id,
                            name: currentModule.name,
                            description: currentModule.description,
                            sorting: currentModule.sorting,
                            totalDuration: currentModule.totalDuration,
                        }
                    });
                }
                else {
                    // Existing module - Let's update its details in case they have changed
                    await tx.studentModule.update({
                        where: { id: studentModule.id },
                        data: {
                            name: currentModule.name,
                            description: currentModule.description,
                            sorting: currentModule.sorting,
                            totalDuration: currentModule.totalDuration,
                        }
                    });
                }

                // Check for new components in both new and existing modules
                const moduleComponents = await tx.moduleComponent.findMany({
                    where: {
                        courseModuleId: currentModule.id,
                        isActive: true,
                        deletedAt: null
                    }
                });

                for (const component of moduleComponents) {
                    const studentModuleComponent = await tx.studentModuleComponent.findFirst({
                        where: {
                            studentId: student.id,
                            studentModuleId: studentModule.id,
                            moduleComponentId: component.id,
                            deletedAt: null
                        }
                    });

                    if (!studentModuleComponent) {
                        // New component added after student enrolled
                        await tx.studentModuleComponent.create({
                            data: {
                                studentId: student.id,
                                studentModuleId: studentModule.id,
                                moduleComponentId: component.id,
                                name: component.name,
                                description: component.description,
                                type: component.type,
                                vimeoVideoUrl: component.vimeoVideoUrl,
                                bunnyLibraryId: component.bunnyLibraryId,
                                embedVideoUrl: component.embedVideoUrl,
                                fileName: component.fileName,
                                fileNamePublicId: component.fileNamePublicId,
                                isPrerequisite: component.isPrerequisite,
                                isFree: component.isFree,
                                sorting: component.sorting,
                                duration: component.duration,
                            }
                        });
                    }
                    else {
                        // Existing component - Let's update its details in case they have changed
                        await tx.studentModuleComponent.update({
                            where: { id: studentModuleComponent.id },
                            data: {
                                name: component.name,
                                description: component.description,
                                type: component.type,
                                vimeoVideoUrl: component.vimeoVideoUrl,
                                bunnyLibraryId: component.bunnyLibraryId,
                                embedVideoUrl: component.embedVideoUrl,
                                fileName: component.fileName,
                                fileNamePublicId: component.fileNamePublicId,
                                isPrerequisite: component.isPrerequisite,
                                isFree: component.isFree,
                                sorting: component.sorting,
                                duration: component.duration,
                            }
                        });
                    }
                }
            }
        }, { timeout: 180000, maxWait: 180000 }); // 3 minutes timeout, 3 minutes max wait

        return {
            success: true,
            message: 'Newly available lecture contents have been given to the student successfully.'
        }
    } catch (error) {
        console.log('Error giving newly available lecture contents to student:', error);
        return {
            success: false,
            message: 'Failed to give newly available lecture contents to student. Please try again.'
        }
    }
}

export const removeStudentFromCourse = async (userId: string, courseId: string) => {
    try {
        await requireAdmin();
        const student = await prisma.student.findFirst({
            where: {
                userId,
                courseId,
                deletedAt: null
            }
        });

        if (!student) {
            console.log(`Student with User ID ${userId} is not enrolled in course with ID ${courseId}.`);
            return {
                success: false,
                message: 'Student not found for the given course.'
            };
        }

        await prisma.$transaction(async (tx) => {
            // Delete the student modules and their associated module components and lecture records
            const studentModules = await tx.studentModule.findMany({
                where: {
                    studentId: student.id,
                    deletedAt: null
                }
            });

            for (const courseModule of studentModules) {
                // Delete associated lecture records
                await tx.studentLectureRecord.deleteMany({
                    where: {
                        studentModuleId: courseModule.id
                    }
                });

                // Delete associated student module components
                await tx.studentModuleComponent.deleteMany({
                    where: {
                        studentModuleId: courseModule.id
                    }
                });
            }

            // Delete student modules
            await tx.studentModule.deleteMany({
                where: {
                    studentId: student.id
                }
            });

            await tx.studentReview.deleteMany({
                where: {
                    studentId: student.id
                }
            });

            await tx.student.delete({
                where: { id: student.id }
            });
        }, { timeout: 180000, maxWait: 180000 }); // 3 minutes timeout, 3 minutes max wait

        return {
            success: true,
            message: 'Student has been removed from the course successfully.'
        };
    } catch (error) {
        console.log('Error removing student from course:', error);
        return {
            success: false,
            message: 'Failed to remove student from the course. Please try again.'
        };
    }
}

export const saveLectureNote = async (userId: string, courseId: string, studentModuleComponentId: string, studentNote: string) => {
    try {
        userId = await requireSelf(userId);
        const ownLecture = await prisma.studentModuleComponent.findFirst({
            where: { id: studentModuleComponentId, deletedAt: null, student: { userId, courseId, deletedAt: null } },
            select: { id: true },
        });
        if (!ownLecture) {
            throw new Error('Lecture does not belong to the signed-in student');
        }

        const newNote = await prisma.note.create({
            data: {
                userId,
                studentModuleComponentId,
                courseId,
                note: studentNote
            }
        })

        return {
            success: true,
            message: 'Note has been added successfully.',
            note: newNote,
        };
    } catch (error) {
        console.log('Error saving note:', error);
        return {
            success: false,
            message: 'Failed to save note. Please try again',
            note: null,
        };
    }
}

export const getAllUserNotes = async (userId: string) => {
    try {
        userId = await requireSelf(userId);
        const notes = await prisma.note.findMany({
            where: {
                userId
            },
            orderBy: {
                updatedAt: 'desc'
            },
            include: {
                course: {
                    select: {
                        id: true,
                        title: true,
                    }
                },
                studentModuleComponent: {
                    select: {
                        id: true,
                        name: true,
                        studentModuleId: true,
                    }
                }
            }
        });

        return {
            success: true,
            message: 'Success',
            notes,
        };
    } catch (error) {
        console.log('Error fetching user notes:', error);
        return {
            success: false,
            message: 'Failed to fetch notes.',
            notes: [],
        };
    }
}

export const getLectureNotes = async (userId: string, courseId: string) => {
    try {
        userId = await requireSelf(userId);
        const notes = await prisma.note.findMany({
            where: {
                userId,
                courseId
            },
            orderBy: {
                createdAt: 'asc'
            }
        });

        return {
            success: true,
            message: 'Success',
            notes,
        };
    } catch (error) {
        console.log('Error fetching lecture notes:', error);
        return {
            success: false,
            message: 'Failed to fetch notes.',
            notes: [],
        };
    }
}

export const editLectureNote = async (noteId: string, newNote: string) => {
    try {
        const user = await requireUser();
        const note = await prisma.note.findFirst({
            where: {
                id: noteId,
                userId: user.id,
            }
        });

        if (!note) {
            return {
                success: false,
                message: 'Note not found.'
            };
        }

        await prisma.note.update({
            where: { id: noteId },
            data: { note: newNote },
        });

        return {
            success: true,
            message: 'Note was updated successfully',
        }
    } catch (error) {
        console.log('Error saving lecture note', error);
        return {
            success: false,
            message: 'Failed to update lecture note',
        }
    }
}

export const deleteLectureNote = async (noteId: string) => {
    try {
        const user = await requireUser();
        const note = await prisma.note.findFirst({
            where: {
                id: noteId,
                userId: user.id,
            }
        });

        if (!note) {
            return {
                success: false,
                message: 'Note not found.'
            };
        }

        await prisma.note.delete({
            where: { id: noteId }
        });

        return {
            success: true,
            message: 'Note was deleted successfully',
        }
    } catch (error) {
        console.log('Error deleting lecture note', error);
        return {
            success: false,
            message: 'Failed to delete lecture note',
        }
    }
}

// Sets Student.lecturesCompleted once every live lecture has a completed record.
// Uses the same rules as the progress bar in myLecture (non-deleted modules and
// components, one completed record per component), so "100%" and "Completed"
// can no longer disagree. Never un-sets the flag. Returns true if it is set.
async function syncCourseCompletion(studentId: string): Promise<boolean> {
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

const lectureModuleComponent = async (studentModuleId: string) => {
    return await prisma.$queryRaw(Prisma.sql`
        SELECT smc.*, slr."id" AS "lectureRecordId", slr."status" AS "lectureStatus"
        FROM "StudentModuleComponent" smc
        LEFT JOIN "StudentLectureRecord" slr
            ON slr."studentModuleComponentId" = smc."id"
            AND slr."studentModuleId" = ${studentModuleId}
            AND slr."deletedAt" IS NULL
        WHERE smc."studentModuleId" = ${studentModuleId}
            AND smc."deletedAt" IS NULL
        ORDER BY smc."sorting" ASC NULLS LAST, smc."createdAt" ASC
    `);
}

const getNextAndPreviousComponents = async (
    currentModuleId: string,
    currentComponentId: string,
    studentId: string
) => {
    if (!currentModuleId || !currentComponentId) {
        return {
            previousComponent: null,
            nextComponent: null,
            previousModule: null,
            nextModule: null,
        };
    }

    // Ensure a deterministic module order (prefer sorting, fallback to createdAt)
    const allModules = await prisma.studentModule.findMany({
        where: {
            studentId,
            deletedAt: null,
            isActive: true,
        },
        orderBy: [
            { sorting: 'asc' },
            { createdAt: 'asc' },
        ],
    });

    const currentModuleIndex = allModules.findIndex(m => m.id === currentModuleId);
    if (currentModuleIndex === -1) {
        return {
            previousComponent: null,
            nextComponent: null,
            previousModule: null,
            nextModule: null,
        };
    }

    const currentModuleComponents = await lectureModuleComponent(currentModuleId) as any[];
    const currentComponentIndex = currentModuleComponents.findIndex(c => c.id === currentComponentId);

    let previousComponent = null;
    let nextComponent = null;

    // Default modules to the current module; switch only when crossing boundaries
    let previousModule: string | null = currentModuleId;
    let nextModule: string | null = currentModuleId;

    // Previous component: within current module or tail of previous module
    if (currentComponentIndex > 0) {
        // Stay within current module
        previousComponent = currentModuleComponents[currentComponentIndex - 1]?.id || null;
        previousModule = currentModuleId;
    } else if (currentModuleIndex > 0) {
        // Cross to previous module only if no previous component in current module
        previousModule = allModules[currentModuleIndex - 1]?.id || currentModuleId;
        const prevModuleComponents = await lectureModuleComponent(previousModule) as any[];
        previousComponent = prevModuleComponents[prevModuleComponents.length - 1]?.id || null;
    }

    // Next component: within current module or head of next module
    if (currentComponentIndex !== -1 && currentComponentIndex < currentModuleComponents.length - 1) {
        // Stay within current module
        nextComponent = currentModuleComponents[currentComponentIndex + 1]?.id || null;
        nextModule = currentModuleId;
    } else if (currentModuleIndex < allModules.length - 1) {
        // Cross to next module only if no next component in current module
        nextModule = allModules[currentModuleIndex + 1]?.id || currentModuleId;
        const nextModuleComponents = await lectureModuleComponent(nextModule) as any[];
        nextComponent = nextModuleComponents[0]?.id || null;
    }

    return {
        previousComponent,
        nextComponent,
        previousModule,
        nextModule,
    };
}

const componentInfo = async (componentId: string) => {
    return await prisma.studentModuleComponent.findFirst({
        where: {
            id: componentId
        }
    });
} 