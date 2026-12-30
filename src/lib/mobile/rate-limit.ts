import { Redis } from "@upstash/redis";

/** The longest one check may hold up a request, retry included. */
const TIMEOUT_MS = 1000;

/**
 * Separate from the shared `redisClient`, whose default retries take over 4 seconds to give
 * up. That suits website sessions, but here it would stall every sign-in during an outage.
 */
const rateLimitRedis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
    retry: { retries: 1, backoff: () => 50 },
    // A function, so each call gets its own timer and a timeout throws.
    signal: () => AbortSignal.timeout(TIMEOUT_MS),
});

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
        const [count] = await rateLimitRedis.multi().incr(redisKey).expire(redisKey, windowSeconds, "NX").exec<[number, number]>();
        return count <= limit;
    } catch (error) {
        console.error("[mobile] rate limit check failed, allowing request:", error);
        return true;
    }
}
