import { createRemoteJWKSet, jwtVerify } from "jose";
import type { User } from "@prisma/client";
import prisma from "@/src/lib/prisma";
import { clearShowcaseCache } from "@/src/lib/public-cache";
import { getUserByEmail, getUserByUid, createNewStudent } from "@/src/services/user";
import { verifyPassword } from "@/src/utils/server_functions";

// Server-only account checks shared by the website's sign-in actions and the mobile
// app's API. Deliberately NOT a 'use server' file: nothing here may be called from a
// browser directly. The callers decide how to start a session (cookie or app token).

// Google verifies ID tokens with rotating public keys; jose fetches & caches them.
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const googleJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export type AccountResult =
    | { ok: true; user: User; name: string }
    | { ok: false; error: string };

/** The user fields that are safe to send to a browser or the app (no password hash or reset token). */
export const toPublicUser = (user: User, name = user.name ?? "") => ({
    id: user.id,
    name,
    email: user.email,
    image: user.image ?? null,
    phone: user.phone ?? null,
    uid: user.uid ?? null,
    role: user.role,
    country: user.country ?? null,
    state: user.state ?? null,
    city: user.city ?? null,
    gender: user.gender,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
});

/** Email + password check, with the website's exact error messages. */
export const verifyEmailPassword = async (email: string, password: string): Promise<AccountResult> => {
    const user = await getUserByEmail(email);

    if (user == null || !user.password) {
        return { ok: false, error: "Invalid login credentials" };
    }

    if (!(await verifyPassword(password, user.password))) {
        return { ok: false, error: "Invalid login credentials" };
    }

    if (!user.name) {
        return { ok: false, error: "User account is missing required information" };
    }

    return { ok: true, user, name: user.name };
};

/**
 * Verifies a Google ID token and finds or creates the account for it.
 *
 * Account linking: we look the user up by Google id first, then by verified email. That
 * second step is what lets students who originally registered with email + password sign
 * in with Google — their existing account is found by email and the Google id is attached
 * to it, so it's the same account either way. Brand-new emails create a fresh student.
 *
 * `audiences` are the OAuth client ids the token may be issued to (web, Android, iOS).
 */
export const resolveGoogleAccount = async (idToken: string, audiences: string[]): Promise<AccountResult> => {
    if (!idToken || typeof idToken !== "string") {
        return { ok: false, error: "Missing Google credential" };
    }

    // 1. Verify the token's signature, audience and issuer with Google's public keys.
    let payload: Record<string, unknown>;
    try {
        const verified = await jwtVerify(idToken, googleJwks, {
            issuer: GOOGLE_ISSUERS,
            audience: audiences,
        });
        payload = verified.payload as Record<string, unknown>;
    } catch (error) {
        console.log("resolveGoogleAccount: token verification failed", error);
        return { ok: false, error: "Could not verify your Google sign-in. Please try again." };
    }

    const sub = typeof payload.sub === "string" ? payload.sub : null;
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : null;
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";
    const picture = typeof payload.picture === "string" ? payload.picture : null;
    const googleName = typeof payload.name === "string" ? payload.name : null;

    if (!sub || !email) {
        return { ok: false, error: "Your Google account did not return an email." };
    }

    // Only trust the email for account linking if Google says it's verified.
    if (!emailVerified) {
        return { ok: false, error: "Your Google email is not verified, so we can't link it to an account." };
    }

    try {
        // 2. Resolve the account: by Google id, then by email (links existing accounts).
        let user = await getUserByUid(sub);

        if (!user) {
            const existingByEmail = await getUserByEmail(email);

            if (existingByEmail) {
                // Existing account (including email/password students) — attach Google id.
                user = await prisma.user.update({
                    where: { id: existingByEmail.id },
                    data: {
                        uid: sub,
                        image: existingByEmail.image ?? picture,
                        name: existingByEmail.name ?? googleName,
                    },
                });
                clearShowcaseCache();
            } else {
                // No account yet — create a fresh student.
                user = await createNewStudent({
                    name: googleName ?? email.split("@")[0],
                    email,
                    image: picture,
                    uid: sub,
                });
            }
        }

        if (!user) {
            return { ok: false, error: "We couldn't sign you in. Please try again." };
        }

        return { ok: true, user, name: user.name ?? googleName ?? email.split("@")[0] };
    } catch (error) {
        console.log("resolveGoogleAccount error:", error);
        return { ok: false, error: "Something went wrong during Google sign-in. Please try again." };
    }
};

/**
 * Deletes a student's account without removing what they gave the website: reviews,
 * practicals, certificates, enrollments and payments all stay.
 *
 * The account can never be signed into again: the email gets ".deleted-<time>.invalid"
 * added (".invalid" is a reserved domain, so no mail can reach anyone at that address),
 * and the password, Google link and reset token are cleared. The original email is then
 * free, so the person can sign up again with it later, as a new account.
 * Every phone signed in to the account is signed out at once.
 */
export const deleteAccountForUser = async (userId: string) => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, deletedAt: true } });
    if (!user || user.deletedAt) return { deleted: false as const };

    const now = new Date();
    const suffix = `.deleted-${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}.invalid`;
    // The column holds 191 characters; very long addresses lose their end to fit the suffix.
    const email = user.email.slice(0, 191 - suffix.length) + suffix;

    await prisma.$transaction([
        prisma.user.update({
            where: { id: userId },
            data: { email, password: null, uid: null, token: null, isActive: false, deletedAt: now },
        }),
        prisma.mobileDevice.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now, refreshTokenHash: null, previousRefreshTokenHash: null },
        }),
    ]);
    return { deleted: true as const };
};
