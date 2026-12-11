import { NextRequest } from "next/server";
import prisma from "@/src/lib/prisma";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { toAppReview } from "@/src/lib/mobile/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/reviews — the student's own reviews, newest first. */
export const GET = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const rows = await prisma.studentReview.findMany({
        where: { userId: user.id },
        orderBy: { updatedAt: "desc" },
        include: { course: { select: { id: true, title: true } } },
    });
    return ok({ reviews: rows.map(toAppReview) });
});
