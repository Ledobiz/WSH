'use client';

import { useEffect, useRef } from "react";

// The Cloudflare Turnstile widget for the website's public forms (checked on the server by
// src/lib/turnstile.ts). It usually passes on its own without a puzzle. Without
// NEXT_PUBLIC_TURNSTILE_SITE_KEY it shows nothing and the forms work as before.

type TurnstileApi = {
    render: (el: HTMLElement, options: Record<string, unknown>) => string;
    reset: (id: string) => void;
    remove: (id: string) => void;
};
declare global {
    interface Window {
        turnstile?: TurnstileApi;
    }
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
/** Whether forms must wait for the widget before they can be sent. */
export const captchaEnabled = TURNSTILE_SITE_KEY.length > 0;

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptLoading: Promise<void> | null = null;

function loadScript() {
    if (window.turnstile) return Promise.resolve();
    scriptLoading ??= new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = SCRIPT_URL;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
            scriptLoading = null;
            reject(new Error("turnstile script"));
        };
        document.head.appendChild(script);
    });
    return scriptLoading;
}

/**
 * Renders the check and reports its token (null until it passes, or once it expires).
 * Change `resetKey` after each submit: a token can only be used once.
 */
const Turnstile = ({ action, onToken, resetKey = 0, className }: { action: string; onToken: (token: string | null) => void; resetKey?: number; className?: string }) => {
    const box = useRef<HTMLDivElement>(null);
    const widget = useRef<string | null>(null);
    const report = useRef(onToken);
    useEffect(() => {
        report.current = onToken;
    }, [onToken]);

    useEffect(() => {
        if (!captchaEnabled || !box.current) return;
        let gone = false;
        loadScript().then(
            () => {
                if (gone || !box.current || !window.turnstile) return;
                widget.current = window.turnstile.render(box.current, {
                    sitekey: TURNSTILE_SITE_KEY,
                    action,
                    theme: "light",
                    size: "flexible",
                    callback: (token: string) => report.current(token),
                    "expired-callback": () => report.current(null),
                    "error-callback": () => report.current(null),
                });
            },
            () => console.log("[turnstile] couldn't load the security check"),
        );
        return () => {
            gone = true;
            if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
            widget.current = null;
        };
    }, [action]);

    // A new token for the next submit.
    useEffect(() => {
        if (resetKey && widget.current && window.turnstile) {
            report.current(null);
            window.turnstile.reset(widget.current);
        }
    }, [resetKey]);

    if (!captchaEnabled) return null;
    return <div ref={box} className={className ?? "min-h-[65px]"} />;
};

export default Turnstile;
