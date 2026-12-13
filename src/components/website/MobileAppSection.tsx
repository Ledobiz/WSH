'use client';

import { motion } from "framer-motion";
import { Award, NotebookPen, Smartphone, WifiOff } from "lucide-react";

const FEATURES = [
    { icon: WifiOff, title: "Watch without data", desc: "Save lessons on your phone and play them anywhere, even offline." },
    { icon: NotebookPen, title: "Notes on every lesson", desc: "Write notes pinned to the exact moment in the video." },
    { icon: Award, title: "Get your certificate", desc: "Send your practical work and get your certificate from your phone." },
];

/** Homepage section: the student app for Android is on its way. */
const MobileAppSection = () => {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL!;

    return (
        <section className="py-16 md:py-24 bg-secondary/50" aria-labelledby="mobile-app-heading">
            <div className="container">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
                    <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
                        <span className="inline-flex items-center gap-2 rounded-full bg-accent/15 text-foreground px-3 py-1 text-sm font-semibold mb-4">
                            <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
                            Coming soon
                        </span>
                        <h2 id="mobile-app-heading" className="text-3xl md:text-4xl font-bold text-foreground mb-4">
                            The Women Skills Hub app for Android
                        </h2>
                        <p className="text-muted-foreground text-lg mb-8">
                            Take your courses everywhere. Sign in with your Women Skills Hub account and pick up right where you stopped.
                        </p>
                        <ul className="space-y-5 mb-8">
                            {FEATURES.map((f) => (
                                <li key={f.title} className="flex items-start gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                                        <f.icon className="h-5 w-5 text-primary" aria-hidden="true" />
                                    </div>
                                    <div>
                                        <h3 className="font-display font-semibold text-foreground text-sm mb-1">{f.title}</h3>
                                        <p className="text-muted-foreground text-sm leading-relaxed">{f.desc}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                        <div className="inline-flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
                            <Smartphone className="h-6 w-6 text-primary" aria-hidden="true" />
                            <div className="leading-tight">
                                <p className="text-xs text-muted-foreground">Coming soon to</p>
                                <p className="font-semibold text-foreground">Google Play</p>
                            </div>
                        </div>
                    </motion.div>

                    {/* A simple phone showing the app's home screen. */}
                    <motion.div
                        initial={{ opacity: 0, x: 30 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true }}
                        className="flex justify-center"
                        aria-hidden="true"
                    >
                        <div className="w-64 rounded-[2.5rem] bg-foreground p-3 shadow-2xl">
                            <div className="rounded-[2rem] bg-background overflow-hidden">
                                <div className="bg-primary px-5 pt-8 pb-6 text-primary-foreground">
                                    <div className="flex items-center gap-2 mb-5">
                                        <img src={`${appUrl}/images/wsh-logo-light.jpeg`} alt="" className="h-8 w-8 rounded-full object-cover" />
                                        <span className="text-xs opacity-80">Good morning</span>
                                    </div>
                                    <p className="font-display font-semibold mb-1">Continue learning</p>
                                    <p className="text-xs opacity-80 mb-3">Module 2 · Lesson 4</p>
                                    <div className="h-1.5 rounded-full bg-primary-foreground/25">
                                        <div className="h-1.5 w-3/5 rounded-full bg-accent" />
                                    </div>
                                </div>
                                <div className="p-4 space-y-3">
                                    {["Saved for offline", "Up next", "Your notes"].map((label) => (
                                        <div key={label} className="flex items-center gap-3 rounded-xl border border-border p-3">
                                            <div className="h-8 w-8 rounded-lg bg-primary/10" />
                                            <div className="flex-1 space-y-1.5">
                                                <p className="text-xs font-semibold text-foreground">{label}</p>
                                                <div className="h-1.5 w-2/3 rounded-full bg-muted" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </motion.div>
                </div>
            </div>
        </section>
    );
};

export default MobileAppSection;
