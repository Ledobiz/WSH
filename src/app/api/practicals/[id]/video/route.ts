import { NextRequest } from "next/server";
import { publishedPracticalSource } from "@/src/lib/practical-media";

export const runtime = "nodejs";

/** The most one request returns. Players ask for the next part by themselves. */
const MAX_PART_BYTES = 2 * 1024 * 1024;

/**
 * True for a video player on our own pages. Opening the address in a tab, "Save link as" and
 * ordinary download tools are refused. This deters copying; like any video that plays in a
 * browser, it can't stop someone who fakes these headers or records the screen.
 */
function isOurPlayer(req: NextRequest) {
    const dest = req.headers.get("sec-fetch-dest");
    if (dest) return dest === "video" && req.headers.get("sec-fetch-site") === "same-origin";

    // Older Safari sends no Sec-Fetch headers, and iPhones may load video through a system player.
    if (/^AppleCoreMedia\//.test(req.headers.get("user-agent") ?? "")) return true;
    try {
        return new URL(req.headers.get("referer") ?? "").host === req.headers.get("host");
    } catch {
        return false;
    }
}

/** The requested range, shortened to MAX_PART_BYTES, or null if it isn't a single valid range. */
function partOf(range: string | null) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "");
    if (!match || (!match[1] && !match[2])) return null;
    if (!match[1]) return `bytes=-${Math.min(Number(match[2]), MAX_PART_BYTES)}`;
    const start = Number(match[1]);
    const last = start + MAX_PART_BYTES - 1;
    return `bytes=${start}-${match[2] ? Math.min(Number(match[2]), last) : last}`;
}

/** GET /api/practicals/<id>/video — plays a published practical, a part at a time. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const range = partOf(req.headers.get("range"));
    if (!isOurPlayer(req) || !range) return new Response("This video can only be watched on the website.", { status: 403 });

    try {
        const source = await publishedPracticalSource((await params).id);
        if (!source?.isVideo) return new Response("Not found", { status: 404 });

        const upstream = await fetch(source.url, { headers: { Range: range }, cache: "no-store", signal: req.signal });
        if (upstream.status !== 206 && upstream.status !== 416) {
            await upstream.body?.cancel();
            return new Response("Not available", { status: 502 });
        }

        const headers = new Headers({
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, no-store",
            "Content-Disposition": "inline",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
        });
        for (const name of ["content-type", "content-length", "content-range"]) {
            const value = upstream.headers.get(name);
            if (value) headers.set(name, value);
        }
        return new Response(upstream.body, { status: upstream.status, headers });
    } catch (error) {
        // The visitor closed the video or skipped ahead.
        if (req.signal.aborted) return new Response(null, { status: 499 });
        console.error("[practicals] video failed:", error);
        return new Response("Not available", { status: 502 });
    }
}
