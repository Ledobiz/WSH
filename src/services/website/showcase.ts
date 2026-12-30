'use server';

// Public, read-only data for testimonials, the /reviews page and course pages.
// Everything returned here is shown to anonymous visitors, so it goes through
// the safe shapes in src/lib/public-showcase.ts.
//
// Results are cached and cleared through src/lib/public-cache.ts. The cached functions let
// errors through, so a failed query is never remembered as "no reviews".

import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import prisma from "@/src/lib/prisma";
import { PRACTICALS_TAG, PUBLIC_CACHE_SECONDS, REVIEWS_TAG } from "@/src/lib/public-cache";
import { practicalImagePath, practicalVideoPath } from "@/src/lib/practical-media";
import {
    PUBLIC_REVIEW_SELECT,
    PUBLISHED_REVIEW_WHERE,
    PublicPractical,
    PublicReview,
    publicDisplayName,
    toPublicReview,
} from "@/src/lib/public-showcase";

const clampPage = (page?: number) => Math.max(1, Math.floor(Number(page) || 1));
const clampSize = (size: number | undefined, fallback: number, max = 48) =>
    Math.max(1, Math.min(Math.floor(Number(size) || fallback), max));

const cleanSlug = (slug: unknown) => (typeof slug === "string" ? slug.slice(0, 191) : "");

const cachedTopReviews = unstable_cache(
    async (take: number) => {
        const rows = await prisma.studentReview.findMany({
            where: PUBLISHED_REVIEW_WHERE,
            orderBy: [{ rating: "desc" }, { createdAt: "desc" }],
            take,
            select: PUBLIC_REVIEW_SELECT,
        });
        return rows.map(toPublicReview);
    },
    ["top-reviews"],
    { tags: [REVIEWS_TAG], revalidate: PUBLIC_CACHE_SECONDS },
);

/** Top-rated published reviews for the testimonial carousel. */
export const getTopReviews = async (limit = 10): Promise<PublicReview[]> => {
    try {
        return await cachedTopReviews(clampSize(limit, 10, 20));
    } catch (error) {
        console.log("Error fetching top reviews:", error);
        return [];
    }
};

const cachedReviews = unstable_cache(
    async (courseSlug: string, page: number, pageSize: number) => {
        const where: Prisma.StudentReviewWhereInput = {
            ...PUBLISHED_REVIEW_WHERE,
            ...(courseSlug ? { course: { slug: courseSlug } } : {}),
        };
        const [rows, total] = await Promise.all([
            prisma.studentReview.findMany({
                where,
                orderBy: [{ rating: "desc" }, { createdAt: "desc" }],
                skip: (page - 1) * pageSize,
                take: pageSize,
                select: PUBLIC_REVIEW_SELECT,
            }),
            prisma.studentReview.count({ where }),
        ]);
        return { success: true, reviews: rows.map(toPublicReview), total, hasMore: page * pageSize < total };
    },
    ["public-reviews"],
    { tags: [REVIEWS_TAG], revalidate: PUBLIC_CACHE_SECONDS },
);

export const getPublicReviews = async (options: { courseSlug?: string; page?: number; pageSize?: number } = {}) => {
    try {
        return await cachedReviews(cleanSlug(options.courseSlug), clampPage(options.page), clampSize(options.pageSize, 12));
    } catch (error) {
        console.log("Error fetching public reviews:", error);
        return { success: false, reviews: [] as PublicReview[], total: 0, hasMore: false };
    }
};

// Practicals from APPROVED certificate requests, limited to the submission that
// was approved (earlier, rejected attempts are never shown).
const practicalsFilter = (courseSlug?: string) => Prisma.sql`
    FROM "CertificateRequestFile" f
    JOIN "CertificateRequest" r ON r.id = f."requestId"
    JOIN "Course" c ON c.id = r."courseId"
    JOIN "User" u ON u.id = r."userId"
    WHERE r.status = 'approved'
      AND f.attempt = r.attempt
      AND f."resourceType" IN ('image', 'video')
      AND c."deletedAt" IS NULL
      ${courseSlug ? Prisma.sql`AND c.slug = ${courseSlug}` : Prisma.empty}`;

const cachedPracticals = unstable_cache(
    async (courseSlug: string, page: number, pageSize: number) => {
        const [rows, countRows] = await Promise.all([
            prisma.$queryRaw<{ id: string; type: string; createdAt: Date; name: string | null; title: string; slug: string }[]>(Prisma.sql`
                SELECT f.id, f."resourceType" AS type, f."createdAt", u.name, c.title, c.slug
                ${practicalsFilter(courseSlug)}
                ORDER BY r."approvedAt" DESC NULLS LAST, f."createdAt" ASC
                LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`),
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int AS total ${practicalsFilter(courseSlug)}`),
        ]);
        const total = countRows[0]?.total ?? 0;
        const practicals: PublicPractical[] = rows.map((row) => ({
            id: row.id,
            url: row.type === "video" ? practicalVideoPath(row.id) : practicalImagePath(row.id, "large"),
            thumb: practicalImagePath(row.id, "thumb"),
            poster: row.type === "video" ? practicalImagePath(row.id, "large") : null,
            type: row.type === "video" ? "video" : "image",
            createdAt: new Date(row.createdAt).toISOString(),
            studentName: publicDisplayName(row.name),
            course: { title: row.title, slug: row.slug },
        }));
        return { success: true, practicals, total, hasMore: page * pageSize < total };
    },
    ["public-practicals"],
    { tags: [PRACTICALS_TAG], revalidate: PUBLIC_CACHE_SECONDS },
);

export const getPublicPracticals = async (options: { courseSlug?: string; page?: number; pageSize?: number } = {}) => {
    try {
        return await cachedPracticals(cleanSlug(options.courseSlug), clampPage(options.page), clampSize(options.pageSize, 12));
    } catch (error) {
        console.log("Error fetching public practicals:", error);
        return { success: false, practicals: [] as PublicPractical[], total: 0, hasMore: false };
    }
};

const cachedSummary = unstable_cache(
    async () => {
        const [agg, practicalCount, reviewCourses, practicalCourses] = await Promise.all([
            prisma.studentReview.aggregate({ where: PUBLISHED_REVIEW_WHERE, _avg: { rating: true }, _count: { _all: true } }),
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int AS total ${practicalsFilter()}`),
            prisma.course.findMany({
                where: { deletedAt: null, studentReviews: { some: PUBLISHED_REVIEW_WHERE } },
                select: { title: true, slug: true },
            }),
            prisma.$queryRaw<{ title: string; slug: string }[]>(Prisma.sql`SELECT DISTINCT c.title, c.slug ${practicalsFilter()}`),
        ]);

        const courses = new Map<string, string>();
        [...reviewCourses, ...practicalCourses].forEach((c) => courses.set(c.slug, c.title));

        return {
            averageRating: agg._avg.rating ?? 0,
            reviewCount: agg._count._all,
            practicalCount: practicalCount[0]?.total ?? 0,
            courses: [...courses].map(([slug, title]) => ({ slug, title })).sort((a, b) => a.title.localeCompare(b.title)),
        };
    },
    ["showcase-summary"],
    { tags: [REVIEWS_TAG, PRACTICALS_TAG], revalidate: PUBLIC_CACHE_SECONDS },
);

/** Headline numbers and the course filter list for the /reviews page. */
export const getShowcaseSummary = async () => {
    try {
        return await cachedSummary();
    } catch (error) {
        console.log("Error fetching showcase summary:", error);
        return { averageRating: 0, reviewCount: 0, practicalCount: 0, courses: [] as { slug: string; title: string }[] };
    }
};
