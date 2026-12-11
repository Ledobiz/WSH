import * as z from "zod";
import { resolveGoogleAccount } from "@/src/lib/account";
import { MobileError, clientIp, deviceSchema, handle, ok, readBody } from "@/src/lib/mobile/http";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";
import { startSession } from "@/src/lib/mobile/sessions";

export const runtime = "nodejs";

const bodySchema = z.object({
    idToken: z.string().min(10).max(4096),
    device: deviceSchema,
});

// Google issues the app its own client ids (one per platform), alongside the web one.
const googleAudiences = () =>
    [process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID, ...(process.env.GOOGLE_MOBILE_CLIENT_IDS ?? "").split(",")]
        .map((id) => id?.trim())
        .filter((id): id is string => Boolean(id));

/** POST /api/mobile/v1/auth/google — a Google ID token from the app's native Google sign-in. */
export const POST = handle(async (req) => {
    const body = await readBody(req, bodySchema);

    if (!(await withinRateLimit(`google:ip:${clientIp(req)}`, 20, 10 * 60))) {
        throw new MobileError(429, "too_many_attempts", "Too many sign-in attempts. Please wait a few minutes and try again.");
    }

    const audiences = googleAudiences();
    if (audiences.length === 0) {
        console.log("[mobile] Google sign-in: no Google client ids are configured");
        throw new MobileError(503, "google_not_configured", "Google sign-in is not available right now.");
    }

    const result = await resolveGoogleAccount(body.idToken, audiences);
    if (!result.ok) throw new MobileError(401, "google_failed", result.error);

    return ok(await startSession(result.user, result.name, body.device));
});
