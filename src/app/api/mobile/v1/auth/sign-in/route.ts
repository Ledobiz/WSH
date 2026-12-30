import * as z from "zod";
import { verifyEmailPassword } from "@/src/lib/account";
import { MobileError, clientIp, deviceSchema, handle, ok, readBody } from "@/src/lib/mobile/http";
import { TOO_MANY_SIGN_INS_MESSAGE, withinSignInLimit } from "@/src/lib/mobile/rate-limit";
import { startSession } from "@/src/lib/mobile/sessions";

export const runtime = "nodejs";

const bodySchema = z.object({
    email: z.email().transform((value) => value.trim()),
    password: z.string().min(6).max(200),
    device: deviceSchema,
});

/** POST /api/mobile/v1/auth/sign-in — email + password, same rules as the website. */
export const POST = handle(async (req) => {
    const body = await readBody(req, bodySchema);

    if (!(await withinSignInLimit(clientIp(req), body.email))) {
        throw new MobileError(429, "too_many_attempts", TOO_MANY_SIGN_INS_MESSAGE);
    }

    const result = await verifyEmailPassword(body.email, body.password);
    if (!result.ok) throw new MobileError(401, "invalid_credentials", result.error);

    return ok(await startSession(result.user, result.name, body.device));
});
