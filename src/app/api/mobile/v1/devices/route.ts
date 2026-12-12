import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { DOWNLOAD_DEVICE_LIMIT, listDevices } from "@/src/lib/mobile/downloads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/devices — the student's signed-in phones and what each has saved. */
export const GET = handle(async (req) => {
    const { user, device } = await requireMobileUser(req);
    return ok({ devices: await listDevices(user.id, device.id), limit: DOWNLOAD_DEVICE_LIMIT });
});
