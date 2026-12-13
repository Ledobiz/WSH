// Cloudflare Turnstile: the "I'm not a robot" check on the website's public forms (sign in,
// sign up, forgot and reset password, contact us). The form gets a token from the widget
// (components/website/Turnstile.tsx) and sends it with the form; this checks it with
// Cloudflare before the form's action does anything.
//
// Deliberately NOT a "use server" module, so it can't be called from the browser.
//
// Keys: TURNSTILE_SECRET_KEY here and NEXT_PUBLIC_TURNSTILE_SITE_KEY for the widget, from the
// Cloudflare dashboard (Turnstile > the site's widget). Until the secret is set the check is
// skipped, so the forms keep working while the keys are added.

import { headers } from "next/headers";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const CAPTCHA_FAILED_MESSAGE = "Please complete the security check and try again.";

let warned = false;

/**
 * True if the token is a fresh pass from the widget for this action (e.g. "login").
 * Each token can be checked once, so a form needs a new one for every submit.
 */
export async function verifyTurnstile(token: unknown, action: string): Promise<boolean> {
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
        if (!warned) console.log("[turnstile] TURNSTILE_SECRET_KEY is not set: the forms' security check is off");
        warned = true;
        return true;
    }
    if (typeof token !== "string" || !token || token.length > 2048) return false;

    const h = await headers();
    const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined;

    try {
        const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
        const res = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(8000) });
        const result = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
        if (!result.success) {
            console.log("[turnstile] check failed:", result["error-codes"]?.join(", "));
            return false;
        }
        // A token made for another form doesn't count.
        return !result.action || result.action === action;
    } catch (error) {
        // Cloudflare itself unreachable: let real people through rather than lock everyone out.
        console.log("[turnstile] couldn't reach Cloudflare, letting the form through:", error);
        return true;
    }
}
