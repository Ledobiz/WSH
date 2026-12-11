import * as z from "zod";
import { MobileError, clientIp, handle, ok, readBody } from "@/src/lib/mobile/http";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";
import { refreshSession } from "@/src/lib/mobile/sessions";

export const runtime = "nodejs";

const bodySchema = z.object({
    refreshToken: z.string().min(20).max(200),
    deviceId: z.string().trim().min(8).max(191),
});

/** POST /api/mobile/v1/auth/refresh — swap a refresh token for a new access + refresh pair. */
export const POST = handle(async (req) => {
    const body = await readBody(req, bodySchema);

    if (!(await withinRateLimit(`refresh:ip:${clientIp(req)}`, 120, 10 * 60))) {
        throw new MobileError(429, "too_many_attempts", "Too many requests. Please wait a moment and try again.");
    }

    return ok(await refreshSession(body.refreshToken, body.deviceId));
});
