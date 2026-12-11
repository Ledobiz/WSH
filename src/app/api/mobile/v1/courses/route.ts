import { NextRequest } from "next/server";
import { handle, ok, requireMobileUser } from "@/src/lib/mobile/http";
import { loadEnrollments, reviewedCourseIds, toAppCourse } from "@/src/lib/mobile/courses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/mobile/v1/courses?status=in_progress|completed|all — My courses (03). */
export const GET = handle(async (req: NextRequest) => {
    const { user } = await requireMobileUser(req);
    const status = req.nextUrl.searchParams.get("status") ?? "all";

    const where =
        status === "in_progress" ? { lecturesCompleted: false } :
        status === "completed" ? { lecturesCompleted: true } : {};

    const [enrollments, reviewed] = await Promise.all([loadEnrollments(user.id, where), reviewedCourseIds(user.id)]);
    return ok({ courses: enrollments.map((e) => toAppCourse(e, reviewed)) });
});
