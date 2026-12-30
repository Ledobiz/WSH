import { getRedis } from "@/src/lib/redis";

/**
 * Fixed-window counter in Upstash Redis. Returns false once `limit` hits within
 * `windowSeconds`. If Redis is unreachable or slow it allows the request (and logs), so an
 * outage there never locks students out of signing in.
 */
export async function withinRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    try {
        const redisKey = `ratelimit:mobile:${key}`;
        // Together, so a call cut short can't leave a counter that never expires.
        // "NX" sets the expiry only when there is none, keeping the window fixed.
        const [count] = await getRedis().multi().incr(redisKey).expire(redisKey, windowSeconds, "NX").exec<[number, number]>();
        return count <= limit;
    } catch (error) {
        console.error("[mobile] rate limit check failed, allowing request:", error);
        return true;
    }
}

export const TOO_MANY_SIGN_INS_MESSAGE = "Too many sign-in attempts. Please wait a few minutes and try again.";

/**
 * Counts one email + password attempt. The website and the app share these counters, so
 * switching between them doesn't give anyone extra guesses.
 */
export async function withinSignInLimit(ip: string, email: string): Promise<boolean> {
    const [ipOk, emailOk] = await Promise.all([
        withinRateLimit(`sign-in:ip:${ip}`, 20, 10 * 60),
        withinRateLimit(`sign-in:email:${email.toLowerCase()}`, 10, 15 * 60),
    ]);
    return ipOk && emailOk;
}
