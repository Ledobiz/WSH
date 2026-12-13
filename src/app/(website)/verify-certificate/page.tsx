import { Metadata } from "next";
import { headers } from "next/headers";
import PageTransition from "@/src/components/PageTransition";
import Navbar from "@/src/components/website/Navbar";
import Footer from "@/src/components/website/Footer";
import VerifyCertificate, { type VerifyResult } from "@/src/views/website/VerifyCertificate";
import { findCertificateByCode } from "@/src/lib/certificates";
import { withinRateLimit } from "@/src/lib/mobile/rate-limit";
import { certificateIdPrefix } from "@/src/utils/certificate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Check a Certificate - Women Skills Hub",
    description: "Confirm that a Women Skills Hub certificate is genuine using the ID printed on it.",
};

async function check(code: string): Promise<VerifyResult> {
    if (!code.trim()) return { kind: "empty" };
    if (!certificateIdPrefix(code)) return { kind: "invalid" };
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (!(await withinRateLimit(`verify-certificate:ip:${ip}`, 30, 10 * 60))) return { kind: "limited" };
    const found = await findCertificateByCode(code);
    return found ? { kind: "valid", ...found } : { kind: "not_found" };
}

const page = async ({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) => {
    const raw = (await searchParams).code;
    const code = (Array.isArray(raw) ? raw[0] : raw ?? "").slice(0, 40);
    const result = await check(code);

    return (
        <PageTransition>
            <div className="min-h-screen bg-background">
                <Navbar />
                <VerifyCertificate code={code} result={result} />
                <Footer />
            </div>
        </PageTransition>
    );
};
export default page;
