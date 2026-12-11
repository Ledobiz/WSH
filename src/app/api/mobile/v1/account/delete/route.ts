import { NextRequest } from "next/server";
import { z } from "zod";
import { deleteAccountForUser } from "@/src/lib/account";
import { handle, MobileError, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";

export const runtime = "nodejs";

const schema = z.object({ confirm: z.literal("DELETE") });

/**
 * POST /api/mobile/v1/account/delete — Delete account (15). The student types DELETE in the
 * app. Their reviews and practicals stay on the website; see deleteAccountForUser.
 */
export const POST = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    await readBody(req, schema);
    if (user.role !== "student") {
        throw new MobileError(403, "not_allowed", "Staff accounts can't be deleted from the app.");
    }
    await deleteAccountForUser(user.id);
    return ok({ deleted: true });
});
