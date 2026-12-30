import * as z from "zod";
import { MobileError, clientIp, handle, ok, readBody } from "@/src/lib/mobile/http";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";
import { sendPasswordCode } from "@/src/lib/mobile/password-reset";

export const runtime = "nodejs";

const bodySchema = z.object({
    email: z.email().transform((value) => value.trim()),
});

/**
 * POST /api/mobile/v1/auth/password/forgot — emails a 6-digit code for choosing a new password.
 * The answer is the same whether or not the email has an account.
 */
export const POST = handle(async (req) => {
    const { email } = await readBody(req, bodySchema);

    const [ipOk, emailOk] = await Promise.all([
        withinRateLimit(`password-code:ip:${clientIp(req)}`, 10, 60 * 60),
        withinRateLimit(`password-code:email:${email.toLowerCase()}`, 3, 15 * 60),
    ]);
    if (!ipOk || !emailOk) {
        throw new MobileError(429, "too_many_attempts", "Too many codes asked for. Please wait a few minutes and try again.");
    }

    await sendPasswordCode(email);
    return ok({ sent: true });
});
