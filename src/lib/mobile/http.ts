import { NextRequest, NextResponse } from "next/server";
import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { verifyAccessToken } from "./tokens";

// Shared plumbing for /api/mobile/v1 routes. Every response is
//   { ok: true, data }  or  { ok: false, error: { code, message } }
// so the app can show `message` and branch on `code`.

export class MobileError extends Error {
    /** `details` is extra data the app needs to act on the error (e.g. the phones holding downloads). */
    constructor(public status: number, public code: string, message: string, public details?: unknown) {
        super(message);
        this.name = "MobileError";
    }
}

export const ok = <T>(data: T, status = 200) => NextResponse.json({ ok: true, data }, { status });

export const fail = (status: number, code: string, message: string, details?: unknown) =>
    NextResponse.json({ ok: false, error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });

/** Wraps a handler: MobileError becomes its response, anything else a logged 500. */
export function handle<C>(fn: (req: NextRequest, ctx: C) => Promise<NextResponse>) {
    return async (req: NextRequest, ctx: C) => {
        try {
            return await fn(req, ctx);
        } catch (error) {
            if (error instanceof MobileError) return fail(error.status, error.code, error.message, error.details);
            console.error(`[mobile] ${req.method} ${req.nextUrl.pathname} failed:`, error);
            return fail(500, "server_error", "Something went wrong. Please try again.");
        }
    };
}

/** Parses the JSON body with a zod schema; a bad body is a 400 with the first problem. */
export async function readBody<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
    const raw = await req.json().catch(() => undefined);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".");
        throw new MobileError(400, "invalid_request", field ? `${field}: ${issue.message}` : "Invalid request.");
    }
    return parsed.data;
}

export const clientIp = (req: NextRequest) =>
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

/** The phone the app is running on, sent with every sign-in. */
export const deviceSchema = z.object({
    id: z.string().trim().min(8).max(191),
    name: z.string().trim().min(1).max(191),
    platform: z.enum(["ios", "android"]),
    appVersion: z.string().trim().max(32).optional(),
});

const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

/**
 * Authenticates an app request from its `Authorization: Bearer` access token. The device
 * must still be signed in and the account active, so signing out or disabling an account
 * takes effect immediately rather than when the 15-minute token expires.
 */
export async function requireMobileUser(req: NextRequest) {
    const header = req.headers.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const claims = token ? await verifyAccessToken(token) : null;
    if (!claims) throw new MobileError(401, "unauthorized", "Please sign in again.");

    const device = await prisma.mobileDevice.findFirst({
        where: { id: claims.deviceRowId, userId: claims.userId, revokedAt: null },
        include: { user: true },
    });
    if (!device) throw new MobileError(401, "session_ended", "You were signed out on this phone. Please sign in again.");
    if (!device.user.isActive || device.user.deletedAt) {
        throw new MobileError(403, "account_disabled", "This account is not active. Please contact support.");
    }

    if (Date.now() - device.lastSeenAt.getTime() > LAST_SEEN_EVERY_MS) {
        await prisma.mobileDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    }

    const { user, ...deviceRow } = device;
    return { user, device: deviceRow };
}

/**
 * For routes shared with the website: the app's signed-in student if the request carries a
 * valid app token, otherwise null (the caller then falls back to the website cookie).
 */
export async function optionalMobileUser(req: NextRequest) {
    if (!req.headers.get("authorization")?.startsWith("Bearer ")) return null;
    try {
        return (await requireMobileUser(req)).user;
    } catch {
        return null;
    }
}
