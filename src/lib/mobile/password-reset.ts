import crypto from "crypto";
import { render } from "@react-email/components";
import { Resend } from "resend";
import prisma from "@/src/lib/prisma";
import { MobileError } from "@/src/lib/mobile/http";
import { hashPassword } from "@/src/utils/server_functions";
import PasswordCodeEmail from "@/src/components/emails/PasswordCodeEmail";

// Password reset for the mobile app: a 6-digit code by email instead of the website's link,
// so the student never leaves the app. The website's link-based reset is unchanged.
//
// The pending code is kept in the same `User.token` column the website uses for its reset
// link, as "app-code:<hash>:<expires ms>:<tries>". Only the newest request counts: asking
// for a code cancels an emailed link, and the other way round. Website link tokens are UUIDs,
// so they can never match this format.

const MINUTES = 15;
const MAX_TRIES = 5;
const PREFIX = "app-code";

type Pending = { hash: string; expiresAt: number; tries: number };

const hashCode = (userId: string, code: string) => crypto.createHash("sha256").update(`${userId}:${code}`).digest("hex");
const encode = (p: Pending) => `${PREFIX}:${p.hash}:${p.expiresAt}:${p.tries}`;
const decode = (token: string | null): Pending | null => {
    const [prefix, hash, expiresAt, tries] = token?.split(":") ?? [];
    if (prefix !== PREFIX || !hash || !expiresAt || tries === undefined) return null;
    return { hash, expiresAt: Number(expiresAt), tries: Number(tries) };
};

// Same lookup as sign-in (exact email), so the new password works with the address typed here.
const findAccount = (email: string) => prisma.user.findFirst({ where: { email: email.trim(), deletedAt: null } });

/** Emails a code if the account exists. Says nothing about whether it does. */
export async function sendPasswordCode(email: string) {
    const user = await findAccount(email);
    if (!user || !user.isActive) return;

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    await prisma.user.update({
        where: { id: user.id },
        data: { token: encode({ hash: hashCode(user.id, code), expiresAt: Date.now() + MINUTES * 60_000, tries: 0 }) },
    });

    const html = await render(PasswordCodeEmail({ userName: user.name ?? "there", code, minutes: MINUTES }));
    const { error } = await new Resend(process.env.RESEND_API_KEY!).emails.send({
        from: "Women Skills Hub <support@womenskillshub.com>",
        to: user.email,
        subject: `Your password code: ${code}`,
        html,
    });
    if (error) {
        console.error("[mobile] password code email failed:", error);
        throw new MobileError(502, "email_failed", "We couldn't send the email. Please try again in a few minutes.");
    }
}

/** Checks the code and sets the new password. The code works once. */
export async function resetPasswordWithCode(email: string, code: string, password: string) {
    const expired = () => new MobileError(400, "code_expired", "This code has expired. Please ask for a new one.");
    const user = await findAccount(email);
    const pending = decode(user?.token ?? null);
    if (!user || !user.isActive || !pending || pending.expiresAt < Date.now()) throw expired();
    if (pending.tries >= MAX_TRIES) throw new MobileError(400, "code_expired", "That code was entered wrongly too many times. Please ask for a new one.");

    // Count the try before comparing, and only if nobody else used this try at the same time,
    // so sending many guesses at once can't get round the limit.
    const tries = pending.tries + 1;
    const counted = await prisma.user.updateMany({ where: { id: user.id, token: user.token }, data: { token: encode({ ...pending, tries }) } });
    if (counted.count === 0) throw new MobileError(409, "try_again", "Please try again.");

    const given = Buffer.from(hashCode(user.id, code));
    const expected = Buffer.from(pending.hash);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        const left = MAX_TRIES - tries;
        if (left <= 0) throw new MobileError(400, "code_expired", "That code was entered wrongly too many times. Please ask for a new one.");
        throw new MobileError(400, "wrong_code", `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`);
    }

    // Clearing `token` uses up the code.
    await prisma.user.update({ where: { id: user.id }, data: { password: await hashPassword(password), token: null } });
}
