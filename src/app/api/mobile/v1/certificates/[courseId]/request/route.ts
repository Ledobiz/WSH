import { NextRequest } from "next/server";
import * as z from "zod";
import { submitCertificateRequestForUser } from "@/src/lib/certificates";
import { CERTIFICATE_LIMITS } from "@/src/utils/certificate";
import { MobileError, handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { uploadedAssetSchema } from "@/src/lib/mobile/uploads";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ courseId: string }> };

const bodySchema = z.object({
    /** Required the first time; the name can't change afterwards. */
    name: z.string().max(CERTIFICATE_LIMITS.nameMax * 2).optional(),
    signature: uploadedAssetSchema.optional(),
    files: z.array(uploadedAssetSchema).min(1).max(CERTIFICATE_LIMITS.maxFiles),
});

/**
 * POST /api/mobile/v1/certificates/:courseId/request — Request a certificate (12b), or
 * re-submit after "needs changes". Same rules as the website, which checks every upload.
 */
export const POST = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user } = await requireMobileUser(req);
    const { courseId } = await params;
    const body = await readBody(req, bodySchema);

    const result = await submitCertificateRequestForUser(user.id, { courseId, ...body });
    if (!result.success) {
        const code = "needsReview" in result && result.needsReview ? "review_required" : "request_refused";
        throw new MobileError(code === "review_required" ? 409 : 400, code, result.message);
    }
    return ok({ message: result.message }, 201);
});
