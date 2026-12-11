// Server-only payment verification. NOT a 'use server' file: these functions trust the
// `userId` they are given, so they must only be called by server code that has already
// established who the user is (the payment webhooks, or the cart actions after a
// session check). Never import this module into client code.

import { inngest } from "@/src/inngest/client";
import prisma from "@/src/lib/prisma";

export const verifyFlutterwaveTransactionForUser = async (paymentId: string, userId: string) => {
    try {
        const secretKey = process.env.FLUTTERWAVE_SECRET_KEY!;
        const response = await fetch('https://api.flutterwave.com/v3/transactions/' + paymentId + '/verify', {
            method: 'GET',
            headers: {
                accept: 'application/json',
                Authorization: `Bearer ${secretKey}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            return { success: false, message: "Transaction verification failed" };
        }

        const data = await response.json();

        if (data.status === 'success' && data.data.status === 'successful') {
            return await recordSuccessfulPayment({
                userId,
                reference: data.data.tx_ref,
                gateway: 'Flutterwave',
                amount: Math.round(Number(data.data.amount)),
                currency: String(data.data.currency || '').trim().toUpperCase(),
                first4Digits: data.data.card?.first_6digits,
                last4Digits: data.data.card?.last_4digits,
                cardBrand: data.data.card?.type,
                ipAddress: data.data.ip,
            });
        }

        return { success: false, message: "Payment verification failed. Please contact WSH support if you have been charged" };
    } catch (error) {
        console.error("Transaction verification error:", error);
        return { success: false, message: "Transaction verification failed" };
    }
}

export const verifyPaystackTransactionForUser = async (reference: string, userId: string) => {
    if (!reference || !userId) {
        return { success: false, message: "Transaction verification failed" };
    }

    try {
        const secretKey = process.env.PAYSTACK_SECRET_KEY!;
        const response = await fetch('https://api.paystack.co/transaction/verify/' + reference, {
            method: 'GET',
            headers: {
                accept: 'application/json',
                Authorization: `Bearer ${secretKey}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            return { success: false, message: "Transaction verification failed" };
        }

        const data = await response.json();

        if (data.status === true && data.data.status === 'success') {
            return await recordSuccessfulPayment({
                userId,
                reference: data.data.reference,
                gateway: 'Paystack',
                amount: Math.round(Number(data.data.amount) / 100), // kobo -> base units
                currency: String(data.data.currency || '').trim().toUpperCase(),
                first4Digits: data.data.authorization?.bin,
                last4Digits: data.data.authorization?.last4,
                cardBrand: data.data.authorization?.brand,
                ipAddress: data.data.ip_address,
            });
        }

        return { success: false, message: "Payment verification failed. Please contact WSH support if you have been charged" };
    } catch (error) {
        console.error("Transaction verification error:", error);
        return { success: false, message: "Transaction verification failed" };
    }
}

interface RecordPaymentDetails {
    userId: string;
    reference: string;
    gateway: 'Paystack' | 'Flutterwave';
    amount: number;
    currency: string;
    first4Digits?: string | null;
    last4Digits?: string | null;
    cardBrand?: string | null;
    ipAddress?: string | null;
}

/**
 * Records a successful payment and enrols the student — idempotently.
 *
 * The gateway `reference` is unique per checkout and is the same value whether we
 * arrive here from the client-side verification (after the payment popup) or from a
 * gateway webhook. We use it as the idempotency key so a payment that is verified twice
 * (e.g. client callback AND webhook, or a webhook retry) is only ever recorded and
 * enrolled once. This is what prevents double course enrolment.
 */
const recordSuccessfulPayment = async (details: RecordPaymentDetails) => {
    // If this reference has already been recorded as successful, do nothing further.
    const existing = await prisma.transaction.findUnique({
        where: { reference: details.reference },
    });

    if (existing && existing.status === 'success') {
        return { success: true, alreadyProcessed: true, message: "Payment already recorded." };
    }

    const user = await prisma.user.findUnique({ where: { id: details.userId } });

    const paymentData = {
        gateway: details.gateway,
        currency: details.currency,
        amount: details.amount,
        first4Digits: details.first4Digits || '',
        last4Digits: details.last4Digits || '',
        cardBrand: details.cardBrand || '',
        status: 'success' as const,
        ipAddress: details.ipAddress || '',
    };

    try {
        if (existing) {
            // A prior pending/failed record for this reference — promote it to success.
            await prisma.transaction.update({
                where: { reference: details.reference },
                data: paymentData,
            });
        } else {
            await prisma.transaction.create({
                data: {
                    userId: details.userId,
                    reference: details.reference,
                    name: user ? user.name : 'Unknown',
                    email: user ? user.email : '',
                    phone: user ? user.phone : '',
                    ...paymentData,
                },
            });
        }
    } catch (error: any) {
        // Unique-constraint violation on `reference` means another concurrent call
        // (e.g. the webhook firing at the same moment) already recorded this payment.
        if (error?.code === 'P2002') {
            return { success: true, alreadyProcessed: true, message: "Payment already recorded." };
        }
        throw error;
    }

    await queueCourseForAutoAssigning(details.userId, details.reference);

    return { success: true, alreadyProcessed: false, message: "Transaction verified successfully" };
};

const queueCourseForAutoAssigning = async (userId: string, reference: string) => {
    // Mark the cart as paid
    const cart = await prisma.cart.findFirst({
        where: { userId, isPaid: false },
        include: { cartItems: true }
    });

    if (cart) {
        await prisma.cart.update({
            where: { id: cart.id },
            data: {
                isPaid: true,
                transactionReference: reference,
            }
        });
    }

    const courseIds: string[] = [];

    // Enroll the user in the purchased courses
    await Promise.all(
        (cart?.cartItems || []).map((item) => {
            courseIds.push(item.courseId);
            return prisma.student.upsert({
                where: {
                    userId_courseId: { userId, courseId: item.courseId }
                },
                // Restore a previously soft-deleted enrollment when the student pays again.
                update: { deletedAt: null },
                create: { userId, courseId: item.courseId }
            });
        })
    );

    if (courseIds.length > 0) { // Send event to Inngest for further processing
        await inngest.send({
            name: 'course-content.requested',
            data: {
                userId,
                courseIds,
            }
        });
    }
}