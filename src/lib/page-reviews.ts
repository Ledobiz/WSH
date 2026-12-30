import type { PublicReview } from "@/src/lib/public-showcase";
import { getTopReviews } from "@/src/services/website/showcase";

const WAIT_MS = 5000;

/**
 * The testimonials for a page rendered on the server. A slow database must not hold up the
 * page or a deployment, so after a few seconds this gives up with an empty list, and the
 * carousel asks for them from the browser instead.
 */
export async function topReviewsForPage(): Promise<PublicReview[]> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const giveUp = new Promise<PublicReview[]>((resolve) => {
        timer = setTimeout(() => {
            console.warn("[showcase] reviews took too long, rendering the page without them");
            resolve([]);
        }, WAIT_MS);
    });
    try {
        return await Promise.race([getTopReviews(10), giveUp]);
    } finally {
        clearTimeout(timer);
    }
}
