import { unstable_cache } from "next/cache";
import prisma from "@/src/lib/prisma";
import { PRACTICALS_TAG, PUBLIC_CACHE_SECONDS } from "@/src/lib/public-cache";
import { isCloudinaryUrl } from "@/src/utils/media";

// Students' practicals are shown through /api/practicals/<id>/…, so the address of the
// original file (which anyone could download) never leaves the server.

export const practicalImagePath = (id: string, size: "thumb" | "large") => `/api/practicals/${id}/image?size=${size}`;
export const practicalVideoPath = (id: string) => `/api/practicals/${id}/video`;

const findSource = unstable_cache(
    async (id: string) => {
        const file = await prisma.certificateRequestFile.findUnique({
            where: { id },
            select: {
                url: true,
                resourceType: true,
                attempt: true,
                request: { select: { status: true, attempt: true, course: { select: { deletedAt: true } } } },
            },
        });
        // Same rule as the public list: the approved submission of a course that still exists.
        if (!file || file.request.status !== "approved" || file.attempt !== file.request.attempt || file.request.course.deletedAt) return null;
        if (file.resourceType !== "image" && file.resourceType !== "video") return null;
        return { url: file.url, isVideo: file.resourceType === "video" };
    },
    ["practical-source"],
    { tags: [PRACTICALS_TAG], revalidate: PUBLIC_CACHE_SECONDS },
);

/** The original file of a published practical, or null. For server use only. */
export async function publishedPracticalSource(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const source = await findSource(id);
    return source && isCloudinaryUrl(source.url) ? source : null;
}
