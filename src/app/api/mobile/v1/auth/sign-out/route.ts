import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { endSession } from "@/src/lib/mobile/sessions";

export const runtime = "nodejs";

/** POST /api/mobile/v1/auth/sign-out — signs this phone out. The app deletes its downloads itself. */
export const POST = handle(async (req) => {
    const { device } = await requireMobileUser(req);
    await endSession(device.id);
    return ok({ signedOut: true });
});
