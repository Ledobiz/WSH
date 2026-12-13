import { NextRequest } from "next/server";
import * as z from "zod";
import { signCertificateUploads } from "@/src/lib/certificate-assets";
import { REVIEW_MAX_IMAGES } from "@/src/lib/reviews";
import { CERTIFICATE_LIMITS } from "@/src/utils/certificate";
import { handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";

export const runtime = "nodejs";

const MAX = { practicals: CERTIFICATE_LIMITS.maxFiles, signatures: 1, reviews: REVIEW_MAX_IMAGES, avatars: 1 } as const;

const bodySchema = z.object({
    kind: z.enum(["practicals", "signatures", "reviews", "avatars"]),
    count: z.number().int().min(1).max(CERTIFICATE_LIMITS.maxFiles),
});

/**
 * POST /api/mobile/v1/uploads/sign — signed Cloudinary uploads for practicals, a signature,
 * review photos or a profile photo. The app uploads straight to Cloudinary, so large videos never pass through
 * the website; each file goes into this student's own folder, which is checked on submit.
 */
export const POST = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const body = await readBody(req, bodySchema);
    const count = Math.min(body.count, MAX[body.kind]);
    return ok({
        uploads: signCertificateUploads(user.id, body.kind, count),
        limits: { maxImageBytes: CERTIFICATE_LIMITS.maxImageBytes, maxVideoBytes: CERTIFICATE_LIMITS.maxVideoBytes },
    });
});
