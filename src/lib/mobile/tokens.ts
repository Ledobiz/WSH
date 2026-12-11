import { createHash, randomBytes } from "crypto";
import { SignJWT, jwtVerify } from "jose";

// Tokens for the student mobile app. These are separate from the website's cookie
// session: a different secret and audience, so a phone token is never accepted as a
// website cookie and the reverse.

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
// Two refreshes racing (e.g. the app waking with several requests) can present the
// token that was rotated a moment ago. Inside this window that is not treated as theft.
export const REFRESH_REUSE_GRACE_MS = 60 * 1000;

const ISSUER = "womenskillshub";
const AUDIENCE = "wsh-mobile";
const MIN_SECRET_LENGTH = 32;

let secretKey: Uint8Array | null = null;
function getSecretKey(): Uint8Array {
    if (secretKey) return secretKey;
    const secret = process.env.MOBILE_JWT_SECRET;
    if (!secret || secret.length < MIN_SECRET_LENGTH) {
        throw new Error(`MOBILE_JWT_SECRET must be set to a random value of at least ${MIN_SECRET_LENGTH} characters`);
    }
    if (secret === process.env.SESSION_SECRET || secret === process.env.NEXT_PUBLIC_APP_KEY) {
        throw new Error("MOBILE_JWT_SECRET must not reuse SESSION_SECRET or NEXT_PUBLIC_APP_KEY");
    }
    secretKey = new TextEncoder().encode(secret);
    return secretKey;
}

export type AccessClaims = {
    userId: string;
    role: "student" | "admin";
    /** MobileDevice.id (the row id, not the app's deviceId). */
    deviceRowId: string;
};

export async function signAccessToken(claims: AccessClaims) {
    const token = await new SignJWT({ role: claims.role, did: claims.deviceRowId })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(claims.userId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
        .sign(getSecretKey());
    return { token, expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000) };
}

/** Returns the claims, or null for any invalid, expired or foreign token. */
export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
    try {
        const { payload } = await jwtVerify(token, getSecretKey(), {
            algorithms: ["HS256"],
            issuer: ISSUER,
            audience: AUDIENCE,
        });
        const role = payload.role;
        if (typeof payload.sub !== "string" || typeof payload.did !== "string" || (role !== "student" && role !== "admin")) {
            return null;
        }
        return { userId: payload.sub, role, deviceRowId: payload.did };
    } catch {
        return null;
    }
}

/** A new opaque refresh token (256 random bits) and the hash to store. */
export function newRefreshToken() {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: hashRefreshToken(token), expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) };
}

export function hashRefreshToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
}
