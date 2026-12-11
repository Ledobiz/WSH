import { NextRequest } from "next/server";
import * as z from "zod";
import { REVIEW_MAX_IMAGES, createReviewForUser } from "@/src/lib/reviews";
import { MobileError, handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { toAppReview } from "@/src/lib/mobile/reviews";
import { uploadedAssetSchema, verifyUploads } from "@/src/lib/mobile/uploads";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ courseId: string }> };

const bodySchema = z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(2000),
    anonymous: z.boolean().default(false),
    images: z.array(uploadedAssetSchema).max(REVIEW_MAX_IMAGES).default([]),
});

/** POST /api/mobile/v1/courses/:courseId/review — review a course (14, and "review first" 12a). */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const { courseId } = await params;
    const body = await readBody(req, bodySchema);
    verifyUploads(body.images, user.id, "reviews");

    const result = await createReviewForUser(user.id, courseId, {
        rating: body.rating,
        comment: body.comment,
        anonymous: body.anonymous,
        imageUrls: body.images.map((i) => i.secureUrl),
    });
    if (!result.review) {
        const code = /already reviewed/i.test(result.message) ? "already_reviewed" : /not enrolled/i.test(result.message) ? "course_not_found" : "invalid_request";
        throw new MobileError(code === "already_reviewed" ? 409 : code === "course_not_found" ? 404 : 400, code, result.message);
    }
    return ok({ review: toAppReview(result.review), message: result.message }, 201);
});
