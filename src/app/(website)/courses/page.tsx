import type { Metadata } from "next";
import { Suspense } from "react";
import PageTransition from "@/src/components/PageTransition";
import Navbar from "@/src/components/website/Navbar";
import Courses from "@/src/views/website/Courses";
import Footer from "@/src/components/website/Footer";
import { topReviewsForPage } from "@/src/lib/page-reviews";

export const metadata: Metadata = {
    title: "Courses - Women Skills Hub",
    description: "The home for upskilling for financial independence"
};

// Rebuilt at least every 10 minutes, and at once when a published review changes (src/lib/public-cache.ts).
export const revalidate = 600;

async function page() {
    const topReviews = await topReviewsForPage();
    return (
        <PageTransition>
            <div className="min-h-screen bg-background">
                <Navbar />
                <Suspense fallback={null}>
                    <Courses topReviews={topReviews} />
                </Suspense>
                <Footer />
            </div>
        </PageTransition>
    )
}
export default page