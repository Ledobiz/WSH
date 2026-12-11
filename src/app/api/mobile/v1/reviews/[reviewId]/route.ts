import { NextRequest } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { REVIEW_MAX_IMAGES, updateReviewForUser } from "@/src/lib/reviews";
import { MobileError, handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { toAppReview } from "@/src/lib/mobile/reviews";
import { uploadedAssetSchema, verifyUploads } from "@/src/lib/mobile/uploads";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ reviewId: string }> };

const bodySchema = z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(2000),
    anonymous: z.boolean().default(false),
    /** Photos already on the review that should stay. */
    keepImages: z.array(z.string()).max(REVIEW_MAX_IMAGES).default([]),
    newImages: z.array(uploadedAssetSchema).max(REVIEW_MAX_IMAGES).default([]),
});

/** PATCH /api/mobile/v1/reviews/:reviewId — edit the student's own review. */
export const PATCH = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const { reviewId } = await params;
    const body = await readBody(req, bodySchema);

    const current = await prisma.studentReview.findFirst({ where: { id: reviewId, userId: user.id }, select: { images: true } });
    if (!current) throw new MobileError(404, "review_not_found", "Review not found.");

    // Only photos the review already has can be kept; anything else must be a verified upload.
    if (body.keepImages.some((url) => !current.images.includes(url))) {
        throw new MobileError(400, "invalid_upload", "One of the photos isn't part of this review.");
    }
    verifyUploads(body.newImages, user.id, "reviews");
    const images = [...body.keepImages, ...body.newImages.map((i) => i.secureUrl)];
    if (images.length > REVIEW_MAX_IMAGES) throw new MobileError(400, "too_many_images", `You can add up to ${REVIEW_MAX_IMAGES} photos.`);

    const result = await updateReviewForUser(user.id, reviewId, { rating: body.rating, comment: body.comment, anonymous: body.anonymous, images });
    if (!result.review) throw new MobileError(400, "invalid_request", result.message);
    return ok({ review: toAppReview(result.review), message: result.message });
});
