import { NextRequest } from "next/server";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { removeDeviceDownloads } from "@/src/lib/mobile/downloads";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ deviceId: string }> };

/**
 * DELETE /api/mobile/v1/devices/:deviceId — forget a phone's saved lessons. For another
 * phone this also signs it out, freeing its download slot; this phone stays signed in.
 */
export const DELETE = handle(async (req: NextRequest, { params }: Ctx) => {
    const { user, device } = await requireMobileUser(req);
    return ok(await removeDeviceDownloads(user.id, (await params).deviceId, device.id));
});
