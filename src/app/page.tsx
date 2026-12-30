import type { Metadata } from "next";

import PageTransition from "@/src/components/PageTransition";
import Navbar from "@/src/components/website/Navbar";
import Footer from "@/src/components/website/Footer";
import Hero from "@/src/components/website/Hero";
import Homepage from "@/src/views/website/Homepage";
import { topReviewsForPage } from "@/src/lib/page-reviews";


export const metadata: Metadata = {
    title: "Women Skills Hub - The home for upskilling for financial independence",
    description: "The home for upskilling for financial independence"
};

// Rebuilt at least every 10 minutes, and at once when a published review changes (src/lib/public-cache.ts).
export const revalidate = 600;

export default async function Home() {
	const topReviews = await topReviewsForPage();
	return (
		<PageTransition>
			<div className="min-h-screen bg-background">
				<Navbar />
				<Hero />
				<Homepage topReviews={topReviews} />
				<Footer />
			</div>
		</PageTransition>
	);
}
