 

import prisma from "@/src/lib/prisma";
import { verifyCertificateAsset } from "@/src/lib/certificate-assets";
import {
    CERTIFICATE_LIMITS,
    certificateIdPrefix,
    normalizeCertificateName,
    UploadedAsset,
    validateCertificateName,
} from "@/src/utils/certificate";

// Server-only certificate rules, shared by the website's certificate actions and the
// mobile API. Not a 'use server' file: these take a user id, so they must never be
// callable from a browser. Unexpected errors are thrown; callers report them.

// A course is eligible for a certificate when the student is enrolled and the
// course offers one. Completion on the platform is NOT required: some students
// took the class on Telegram. Admins judge eligibility from the practicals.
// The student must also have reviewed the course (any review status counts).
const hasReviewedCourse = async (userId: string, courseId: string) =>
    Boolean(await prisma.studentReview.findFirst({ where: { userId, courseId }, select: { id: true } }));

const eligibleEnrollmentWhere = (userId: string) => ({
    userId,
    deletedAt: null,
    course: { hasCertificate: true, deletedAt: null },
});

/** The student's certificate-eligible enrollments and the state of each request. */
/**
 * Public certificate check: the approved certificate with this printed ID, or null. Only the
 * printed details come back (name on the certificate, course, date), nothing about the account.
 */
export const findCertificateByCode = async (code: string) => {
    const prefix = certificateIdPrefix(code);
    if (!prefix) return null;
    const matches = await prisma.certificateRequest.findMany({
        where: { id: { startsWith: prefix }, status: "approved" },
        select: { id: true, certificateName: true, approvedAt: true, course: { select: { title: true } } },
        take: 2,
    });
    // Two matches would make the ID ambiguous; with 48 bits that shouldn't happen.
    if (matches.length !== 1) return null;
    const [c] = matches;
    return { name: c.certificateName, courseTitle: c.course.title, issuedAt: c.approvedAt };
};

export const getCertificatesForUser = async (userId: string) => {
    const enrollments = await prisma.student.findMany({
        where: eligibleEnrollmentWhere(userId),
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            createdAt: true,
            lecturesCompleted: true,
            course: { select: { id: true, title: true, thumbnail: true } },
            certificateRequest: {
                select: {
                    id: true,
                    status: true,
                    certificateName: true,
                    signatureUrl: true,
                    rejectionReason: true,
                    attempt: true,
                    submittedAt: true,
                    reviewedAt: true,
                    approvedAt: true,
                },
            },
        },
    });

    const reviewed = new Set(
        (await prisma.studentReview.findMany({ where: { userId: userId }, select: { courseId: true } })).map((r) => r.courseId),
    );

    return {
        success: true,
        message: "Success",
        certificates: enrollments.map((e) => ({
            courseId: e.course.id,
            hasReview: reviewed.has(e.course.id),
            courseTitle: e.course.title,
            thumbnail: e.course.thumbnail,
            enrolledAt: e.createdAt.toISOString(),
            completed: e.lecturesCompleted,
            request: e.certificateRequest
                ? {
                    ...e.certificateRequest,
                    submittedAt: e.certificateRequest.submittedAt.toISOString(),
                    reviewedAt: e.certificateRequest.reviewedAt?.toISOString() ?? null,
                    approvedAt: e.certificateRequest.approvedAt?.toISOString() ?? null,
                }
                : null,
        })),
    };
};

export interface SubmitCertificateInput {
    courseId: string;
    name?: string;               // required on first submission; ignored afterwards
    signature?: UploadedAsset;   // required on first submission; optional on re-submission
    files: UploadedAsset[];
}

const toFileRow = (file: UploadedAsset, attempt: number) => ({
    url: file.secureUrl,
    publicId: file.publicId,
    resourceType: file.resourceType,
    bytes: Number.isFinite(Number(file.bytes)) ? Math.round(Number(file.bytes)) : null,
    attempt,
});

/** Submits (or, after a rejection, re-submits) the student's certificate request. */
export const submitCertificateRequestForUser = async (userId: string, input: SubmitCertificateInput) => {
    const enrollment = await prisma.student.findFirst({
        where: { ...eligibleEnrollmentWhere(userId), courseId: input.courseId },
        select: { id: true, courseId: true, certificateRequest: true },
    });

    if (!enrollment) {
        return { success: false, message: "You can request a certificate only for courses that offer one." };
    }

    if (!(await hasReviewedCourse(userId, enrollment.courseId))) {
        return { success: false, needsReview: true, message: "Please review the course before requesting your certificate." };
    }

    // Practicals
    const files = Array.isArray(input.files) ? input.files : [];
    if (files.length === 0) return { success: false, message: "Please upload at least one picture or video of your practicals." };
    if (files.length > CERTIFICATE_LIMITS.maxFiles) return { success: false, message: `You can upload up to ${CERTIFICATE_LIMITS.maxFiles} files.` };
    if (new Set(files.map((f) => f?.publicId)).size !== files.length) return { success: false, message: "The same file was added twice." };
    for (const file of files) {
        const error = verifyCertificateAsset(file, userId, "practicals");
        if (error) return { success: false, message: error };
    }

    // Signature (optional on re-submission)
    if (input.signature) {
        const error = verifyCertificateAsset(input.signature, userId, "signatures");
        if (error) return { success: false, message: error };
    }

    const existing = enrollment.certificateRequest;

    if (!existing) {
        // ---- First submission: the name is set here, permanently. ----
        const nameError = validateCertificateName(input.name ?? "");
        if (nameError) return { success: false, message: nameError };
        if (!input.signature) return { success: false, message: "Please add your signature." };

        const name = normalizeCertificateName(input.name!);

        try {
            await prisma.certificateRequest.create({
                data: {
                    studentId: enrollment.id,
                    userId: userId,
                    courseId: enrollment.courseId,
                    certificateName: name,
                    originalName: name,
                    signatureUrl: input.signature.secureUrl,
                    signaturePublicId: input.signature.publicId,
                    files: { create: files.map((f) => toFileRow(f, 1)) },
                },
            });
        } catch (error: any) {
            if (error?.code === "P2002") {
                return { success: false, message: "You have already submitted a request for this course." };
            }
            throw error;
        }

        return { success: true, message: "Your certificate request has been submitted for review." };
    }

    // ---- Re-submission: only allowed after a rejection; the name is never changed. ----
    if (existing.status === "pending") return { success: false, message: "Your request is already awaiting review." };
    if (existing.status === "approved") return { success: false, message: "Your certificate has already been approved." };

    const attempt = existing.attempt + 1;

    // Conditional update guards against a concurrent review or double submit.
    const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.certificateRequest.updateMany({
            where: { id: existing.id, status: "rejected", attempt: existing.attempt },
            data: {
                status: "pending",
                attempt,
                submittedAt: new Date(),
                reviewedAt: null,
                reviewedById: null,
                ...(input.signature
                    ? { signatureUrl: input.signature.secureUrl, signaturePublicId: input.signature.publicId }
                    : {}),
            },
        });
        if (result.count === 0) return false;

        await tx.certificateRequestFile.createMany({
            data: files.map((f) => ({ ...toFileRow(f, attempt), requestId: existing.id })),
        });
        return true;
    });

    if (!updated) return { success: false, message: "Your request changed while you were re-submitting. Please refresh and try again." };

    return { success: true, message: "Your certificate request has been re-submitted for review." };
};
