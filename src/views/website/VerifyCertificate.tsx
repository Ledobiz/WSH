import Link from "next/link";
import { BadgeCheck, SearchX, ShieldCheck, TimerReset } from "lucide-react";
import { formatCertificateDate } from "@/src/utils/certificate";
import { contactUsUrl } from "@/src/utils/url";

export type VerifyResult =
    | { kind: "empty" }
    | { kind: "invalid" }
    | { kind: "not_found" }
    | { kind: "limited" }
    | { kind: "valid"; name: string; courseTitle: string; issuedAt: Date | null };

/** Public page: type the ID printed on a certificate and see whether Women Skills Hub issued it. */
const VerifyCertificate = ({ code, result }: { code: string; result: VerifyResult }) => {
    return (
        <section className="py-16 md:py-24">
            <div className="container max-w-xl space-y-6">
                <div className="text-center space-y-2">
                    <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                        <ShieldCheck className="h-7 w-7 text-primary" />
                    </div>
                    <h1 className="text-2xl md:text-3xl font-bold text-foreground">Check a certificate</h1>
                    <p className="text-muted-foreground text-sm md:text-base">
                        Every Women Skills Hub certificate has an ID at the bottom, like <span className="font-mono">WSH-1A2B-3C4D-5E6F</span>.
                        Enter it to confirm the certificate is genuine.
                    </p>
                </div>

                <form method="get" className="bg-card rounded-2xl border border-border shadow-card p-5 md:p-6 space-y-4">
                    <label htmlFor="code" className="block text-sm font-medium text-foreground">Certificate ID</label>
                    <input
                        id="code"
                        name="code"
                        defaultValue={code}
                        required
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="WSH-XXXX-XXXX-XXXX"
                        className="w-full h-12 px-4 rounded-xl border border-border bg-background text-foreground font-mono tracking-wider uppercase placeholder:normal-case placeholder:tracking-normal placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <button
                        type="submit"
                        className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors cursor-pointer"
                    >
                        Check certificate
                    </button>
                </form>

                <Result result={result} code={code} />
            </div>
        </section>
    );
};

function Result({ result, code }: { result: VerifyResult; code: string }) {
    if (result.kind === "empty") return null;

    if (result.kind === "valid") {
        return (
            <div role="status" className="rounded-2xl border border-success/30 bg-success/5 p-5 md:p-6 space-y-4">
                <div className="flex items-center gap-3">
                    <BadgeCheck className="h-7 w-7 text-success shrink-0" />
                    <div>
                        <p className="font-bold text-foreground">Genuine certificate</p>
                        <p className="text-sm text-muted-foreground">Issued by Women Skills Hub Limited (RC7108779)</p>
                    </div>
                </div>
                <dl className="grid gap-3 text-sm">
                    <Detail label="Awarded to" value={result.name} />
                    <Detail label="Course" value={result.courseTitle} />
                    {result.issuedAt ? <Detail label="Date" value={formatCertificateDate(result.issuedAt)} /> : null}
                    <Detail label="Certificate ID" value={code.trim().toUpperCase()} mono />
                </dl>
                <p className="text-xs text-muted-foreground">
                    The name, course and date above should match the certificate you were shown.
                </p>
            </div>
        );
    }

    const text = {
        invalid: {
            title: "That isn't a certificate ID",
            body: "IDs look like WSH-1A2B-3C4D-5E6F: WSH and 12 letters or numbers. Check for typing mistakes and try again.",
        },
        not_found: {
            title: "No certificate found",
            body: "We didn't issue a certificate with this ID. Check for typing mistakes. If it still isn't found, the certificate may not be genuine.",
        },
        limited: {
            title: "Too many checks",
            body: "Please wait a few minutes and try again.",
        },
    }[result.kind];
    const Icon = result.kind === "limited" ? TimerReset : SearchX;

    return (
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 md:p-6 space-y-2">
            <div className="flex items-center gap-3">
                <Icon className="h-6 w-6 text-destructive shrink-0" />
                <p className="font-bold text-foreground">{text.title}</p>
            </div>
            <p className="text-sm text-muted-foreground">
                {text.body}{" "}
                {result.kind === "not_found" ? (
                    <Link href={contactUsUrl} className="text-primary font-medium hover:underline">Contact us</Link>
                ) : null}
            </p>
        </div>
    );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
    return (
        <div className="grid grid-cols-[110px_1fr] gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={`font-semibold text-foreground break-words ${mono ? "font-mono" : ""}`}>{value}</dd>
        </div>
    );
}

export default VerifyCertificate;
