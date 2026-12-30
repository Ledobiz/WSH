import { NextRequest } from "next/server";
import { publishedPracticalSource } from "@/src/lib/practical-media";
import { imageLarge, imageThumb, videoPoster } from "@/src/utils/media";

export const runtime = "nodejs";

/** GET /api/practicals/<id>/image?size=thumb|large — a resized photo, or a video's first frame. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const source = await publishedPracticalSource((await params).id);
        if (!source) return new Response("Not found", { status: 404 });

        const large = req.nextUrl.searchParams.get("size") === "large";
        const url = source.isVideo ? videoPoster(source.url, large ? 960 : 480)! : large ? imageLarge(source.url) : imageThumb(source.url);

        // One format for everyone, so the shared cache never mixes them up.
        const upstream = await fetch(url, { headers: { Accept: "image/webp,image/*" }, cache: "no-store" });
        if (!upstream.ok || !upstream.body) return new Response("Not available", { status: 502 });

        return new Response(upstream.body, {
            headers: {
                "Content-Type": upstream.headers.get("content-type") ?? "image/jpeg",
                "Cache-Control": "public, max-age=600, s-maxage=600",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error) {
        console.error("[practicals] image failed:", error);
        return new Response("Not available", { status: 502 });
    }
}
