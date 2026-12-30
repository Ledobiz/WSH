'use server'

import { headers } from "next/headers";
import * as z from "zod";
import { signInSchema, signUpSchema } from "@/src/validations/auth_validation";
import prisma from "@/src/lib/prisma";
import { getUserByEmail } from "./user";
import { resolveGoogleAccount, toPublicUser, verifyEmailPassword } from "@/src/lib/account";
import { hashPassword } from "@/src/utils/server_functions";
import { getFirstErrorFromFieldSubmission } from "@/src/utils/client_functions";
import { createUserSession, removeUserFromSession, SESSION_TTL } from "@/src/utils/jwt";
import { Resend } from "resend";
import { render } from "@react-email/render";
import PasswordResetEmail from "../components/emails/PasswordResetEmail";
import { CAPTCHA_FAILED_MESSAGE, verifyTurnstile } from "@/src/lib/turnstile";
import { TOO_MANY_SIGN_INS_MESSAGE, withinSignInLimit } from "@/src/lib/mobile/rate-limit";

export async function signIn(unsafeData: z.infer<typeof signInSchema>, captchaToken?: string | null) {
    if (!(await verifyTurnstile(captchaToken, "login"))) {
        return { success: false, errors: CAPTCHA_FAILED_MESSAGE }
    }

    const { success, data, error } = signInSchema.safeParse(unsafeData)

    if (!success) {
        return {
            success: false,
            errors: getFirstErrorFromFieldSubmission(error.flatten().fieldErrors),
            message: 'Validation error'
        }
    }

    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (!(await withinSignInLimit(ip, data.email))) {
        return { success: false, errors: TOO_MANY_SIGN_INS_MESSAGE }
    }

    const result = await verifyEmailPassword(data.email, data.password);

    if (!result.ok) {
        return {
            success: false,
            errors: result.error,
        }
    }

    const { user } = result;

    await createUserSession({
        id: user.id,
        name: user.name!,
        email: user.email,
        phone: user.phone ?? null,
        image: user.image ?? null,
        uid: user.uid ?? null,
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt,
    });

    return {
        success: true,
        errors: null,
        message: 'Login was successful',
        user: toPublicUser(user),
        expiresAt: SESSION_TTL
    }
}

export async function signUp(unsafeData: z.infer<typeof signUpSchema>, captchaToken?: string | null) {
    if (!(await verifyTurnstile(captchaToken, "signup"))) {
        return { success: false, errors: CAPTCHA_FAILED_MESSAGE, message: null }
    }

    const { success, error, data } = signUpSchema.safeParse(unsafeData)

    if (!success) {
        return {
            success: false,
            errors: getFirstErrorFromFieldSubmission(error.flatten().fieldErrors),
            message: 'Validation error'
        }
    }

    const existingUser = await getUserByEmail(data.email);

    if (existingUser != null) {
        return {
            success: false,
            errors: 'Account already exists for this email',
            message: 'Validation error'
        }
    }

    try {
        const hashedPassword = await hashPassword(data.password);

        const user = await prisma.user.create({
            data: {
                name: data.name,
                email: data.email,
                password: hashedPassword,
                role: 'student',
                isActive: true,
            }
        })

        if (user == null) {
            return {
                success: false,
                errors: 'Something went wrong. Please try',
                message: null
            }
        }

        if (!user.name) {
            return {
                success: false,
                errors: 'User account is missing required information',
            }
        }

        await createUserSession({
            id: user.id,
            name: user.name!,
            email: user.email,
            phone: user.phone ?? null,
            image: user.image ?? null,
            uid: user.uid ?? null,
            role: user.role,
            isActive: user.isActive,
            createdAt: user.createdAt,
        })

        return {
            success: true,
            errors: null,
            message: 'Registration success',
            user: toPublicUser(user),
            expiresAt: SESSION_TTL
        }
    } catch (error) {
        console.log(error);

        return {
            success: false,
            errors: 'Something went wrong. Please try',
            message: null
        }
    }
}

/**
 * Signs a user in with a Google ID token (from Google Identity Services on the client).
 *
 * Account linking: we look the user up by Google id first, then by verified email. That
 * second step is what lets students who originally registered with email + password sign
 * in with Google — their existing account is found by email and the Google id is attached
 * to it, so it's the same account either way. Brand-new emails create a fresh student.
 */
export async function signInWithGoogle(idToken: string) {
    if (!idToken) {
        return { success: false, errors: "Missing Google credential" };
    }

    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
        console.log("signInWithGoogle: NEXT_PUBLIC_GOOGLE_CLIENT_ID is not configured");
        return { success: false, errors: "Google sign-in is not configured" };
    }

    const result = await resolveGoogleAccount(idToken, [clientId]);
    if (!result.ok) {
        return { success: false, errors: result.error };
    }

    const { user, name } = result;

    try {
        await createUserSession({
            id: user.id,
            name,
            email: user.email,
            phone: user.phone ?? null,
            image: user.image ?? null,
            uid: user.uid ?? null,
            role: user.role,
            isActive: user.isActive,
            createdAt: user.createdAt,
        });

        // Return a sanitized user (no password / token) for client-side storage.
        return {
            success: true,
            errors: null,
            message: "Login was successful",
            user: toPublicUser(user, name),
            expiresAt: SESSION_TTL,
        };
    } catch (error) {
        console.log("signInWithGoogle error:", error);
        return { success: false, errors: "Something went wrong during Google sign-in. Please try again." };
    }
}

export async function logOut() {
    await removeUserFromSession();
}

export async function resetPassword(email: string, captchaToken?: string | null) {
    if (!(await verifyTurnstile(captchaToken, "forgot_password"))) {
        return { success: false, message: CAPTCHA_FAILED_MESSAGE }
    }

    const user = await getUserByEmail(email);

    if (!user) {
        return {
            success: false,
            message: 'It seems like you do not have an account with us. No record of this email was found.',
        }
    }

    try {
        const resend = new Resend(process.env.RESEND_API_KEY!);

        const token = crypto.randomUUID();
        await prisma.user.update({
            where: { email: user.email },
            data: { token }
        });

        const emailHtml = await render(
            PasswordResetEmail({
                userName: user.name!,
                email: user.email,
                token,
            })
        );

        const { error } = await resend.emails.send({
            from: 'Women Skills Hub <support@womenskillshub.com>',
            to: user.email,
            subject: 'Reset Your Password',
            html: emailHtml,
        });

        if (error) {
            console.log('Error sending password reset email:', error);
            return {
                success: false,
                message: 'Failed to send password reset email. Please try again later.',
            }
        }

        return {
            success: true,
            message: 'Password reset email sent successfully. Please check your inbox.',
        }
    }
    catch (error) {
        console.log('Error in resetPassword function:', error);
        return {
            success: false,
            message: 'Failed to send course confirmation email.'
        }
    }
}

export async function changePassword(email: string, token: string, newPassword: string, captchaToken?: string | null) {
    if (!(await verifyTurnstile(captchaToken, "reset_password"))) {
        return { success: false, message: CAPTCHA_FAILED_MESSAGE }
    }

    // This is a public action, so check the types: a caller could send `token: null`,
    // which would otherwise match every account that never requested a reset.
    if (typeof email !== 'string' || typeof token !== 'string' || !token || typeof newPassword !== 'string' || newPassword.length < 8) {
        return {
            success: false,
            message: 'Invalid token or email. Please try the password reset process again.',
        }
    }

    const user = await prisma.user.findUnique({
        where: { email }
    });

    if (!user || !user.token || user.token !== token) {
        return {
            success: false,
            message: 'Invalid token or email. Please try the password reset process again.',
        }
    }

    const hashedPassword = await hashPassword(newPassword);

    await prisma.user.update({
        where: { email },
        data: {
            password: hashedPassword,
            token: null,
        }
    });

    return {
        success: true,
        message: 'Password changed successfully. You can now log in with your new password.',
    }
}