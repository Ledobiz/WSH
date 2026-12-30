import { Redis } from "@upstash/redis";

// Redis only helps here (limits and a small cache): the site must work without it. So calls
// give up quickly, and a missing or malformed address is an ordinary error to catch, not a
// crash when this file loads.

/** The longest one call may hold up a request, retry included. */
const TIMEOUT_MS = 1000;
/** After a failure the cache helpers leave Redis alone this long, so many lookups don't each wait. */
const CACHE_PAUSE_MS = 10_000;

let client: Redis | null = null;
let cachePausedUntil = 0;

/** The shared client. Throws if the address is malformed, so call it inside a try. */
export function getRedis(): Redis {
    client ??= new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
        retry: { retries: 1, backoff: () => 50 },
        // A function, so each call gets its own timer and a timeout throws.
        signal: () => AbortSignal.timeout(TIMEOUT_MS),
    });
    return client;
}

async function tryCache<T>(run: (redis: Redis) => Promise<T>): Promise<T | null> {
    if (Date.now() < cachePausedUntil) return null;
    try {
        return await run(getRedis());
    } catch (error) {
        cachePausedUntil = Date.now() + CACHE_PAUSE_MS;
        console.error("[redis] cache unavailable, carrying on without it:", error);
        return null;
    }
}

/** A cached value, or null if there is none or Redis is unavailable. Never throws. */
export const cacheGet = <T>(key: string) => tryCache((redis) => redis.get<T>(key));

/** Remembers a value for a while. Never throws. */
export const cacheSet = async (key: string, value: string | number, seconds: number) => {
    await tryCache((redis) => redis.set(key, value, { ex: seconds }));
};
