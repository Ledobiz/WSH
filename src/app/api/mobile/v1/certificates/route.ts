import { NextRequest } from "next/server";
import { getCertificatesForUser } from "@/src/lib/certificates";
import { CERTIFICATE_LIMITS, certificateCode, certificateVerifyPath } from "@/src/utils/certificate";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/mobile/v1/certificates — Certificates (12): every enrolled course that awards one,
 * with its request. Approved ones download from /api/certificates/:requestId/download,
 * which accepts the app's token.
 */
export const GET = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const result = await getCertificatesForUser(user.id);
    return ok({
        certificates: result.certificates.map((c) => ({
            ...c,
            downloadPath: c.request?.status === "approved" ? `/api/certificates/${c.request.id}/download` : null,
            // The printed certificate ID and the public page where anyone can check it.
            code: c.request?.status === "approved" ? certificateCode(c.request.id) : null,
            verifyPath: c.request?.status === "approved" ? certificateVerifyPath(c.request.id) : null,
        })),
        limits: CERTIFICATE_LIMITS,
    });
});
