import * as z from "zod";
import { MobileError, clientIp, handle, ok, readBody } from "@/src/lib/mobile/http";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";
import { resetPasswordWithCode } from "@/src/lib/mobile/password-reset";

export const runtime = "nodejs";

const bodySchema = z.object({
    email: z.email().transform((value) => value.trim()),
    code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the email"),
    // Same minimum as the website's change-password page.
    password: z.string().min(8, "Use at least 8 characters").max(200),
});

/** POST /api/mobile/v1/auth/password/reset — sets a new password with the emailed code. */
export const POST = handle(async (req) => {
    const { email, code, password } = await readBody(req, bodySchema);

    if (!(await withinRateLimit(`password-reset:ip:${clientIp(req)}`, 20, 15 * 60))) {
        throw new MobileError(429, "too_many_attempts", "Too many attempts. Please wait a few minutes and try again.");
    }

    await resetPasswordWithCode(email, code, password);
    return ok({ reset: true });
});
