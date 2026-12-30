import { revalidateTag } from "next/cache";

// Cache for what every visitor sees: published reviews and approved practicals.
// Entries last PUBLIC_CACHE_SECONDS, and are cleared at once by the functions below.
// Anything that changes a published review or practical must call the matching one.
//
// Not a 'use server' module, so a browser can't clear the cache.

export const PUBLIC_CACHE_SECONDS = 10 * 60;
export const REVIEWS_TAG = "public-reviews";
export const PRACTICALS_TAG = "public-practicals";

function clear(tag: string) {
    try {
        // expire: 0 means the next visitor waits for fresh data instead of getting the old copy once more.
        revalidateTag(tag, { expire: 0 });
    } catch (error) {
        // The change itself is already saved, so don't report it as failed; the entry still times out.
        console.error(`[cache] could not clear ${tag}:`, error);
    }
}

/** After a review is approved, replied to, hidden, edited or deleted. */
export const clearReviewsCache = () => clear(REVIEWS_TAG);

/** After a practical is approved or deleted. */
export const clearPracticalsCache = () => clear(PRACTICALS_TAG);

/** After a change to something shown on both: a student's name or photo, or a course's title or address. */
export const clearShowcaseCache = () => {
    clearReviewsCache();
    clearPracticalsCache();
};
