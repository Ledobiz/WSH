import { redisClient } from "@/src/lib/redis";

/**
 * Fixed-window counter in Upstash Redis. Returns false once `limit` hits within
 * `windowSeconds`. If Redis is unreachable it allows the request (and logs), so an
 * outage there never locks students out of signing in.
 */
export async function withinRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    try {
        const redisKey = `ratelimit:mobile:${key}`;
        const count = await redisClient.incr(redisKey);
        if (count === 1) {
            await redisClient.expire(redisKey, windowSeconds);
        }
        return count <= limit;
    } catch (error) {
        console.error("[mobile] rate limit check failed, allowing request:", error);
        return true;
    }
}
