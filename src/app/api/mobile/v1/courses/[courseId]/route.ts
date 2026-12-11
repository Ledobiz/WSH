import { NextRequest } from "next/server";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { loadEnrollment, reviewedCourseIds, toAppCourse } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/courses/:courseId — the Course screen (04) and lesson list (05b). */
export const GET = handle(async (req: NextRequest, { params }: { params: Promise<{ courseId: string }> }) => {
    const { user } = await requireMobileUser(req);
    const { courseId } = await params;

    const [enrollment, reviewed] = await Promise.all([loadEnrollment(user.id, courseId), reviewedCourseIds(user.id)]);
    return ok({ course: toAppCourse(enrollment, reviewed, true) });
});
