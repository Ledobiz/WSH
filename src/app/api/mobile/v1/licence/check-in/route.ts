import * as z from "zod";
import { handle, ok, readBody, requireMobileUser } from "@/src/lib/mobile/http";
import { checkIn, reconcileDownloads } from "@/src/lib/mobile/downloads";

export const runtime = "nodejs";

const bodySchema = z.object({ savedLessonIds: z.array(z.string().max(191)).max(5000).default([]) });

/**
 * POST /api/mobile/v1/licence/check-in — the phone is online: restart its offline clock.
 * Returns a signed licence (how long saved lessons may play offline) and the saved lessons
 * the student no longer has access to, which the app deletes. 409 `device_limit` when the
 * phone holds lessons but two other phones already have the places.
 */
export const POST = handle(async (req) => {
    const { user, device } = await requireMobileUser(req);
    const { savedLessonIds } = await readBody(req, bodySchema);
    const ids = [...new Set(savedLessonIds)];
    const revokedLessonIds = await reconcileDownloads(user.id, device, ids);
    const holdsLessons = ids.length > revokedLessonIds.length;
    return ok({ licence: await checkIn(user.id, device, holdsLessons), revokedLessonIds });
});
