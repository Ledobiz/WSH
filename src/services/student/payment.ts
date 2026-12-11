'use server'

import prisma from "@/src/lib/prisma";
import { requireSelf } from "@/src/lib/auth-guard";

export const paymentHistory = async (userId: string) => {
    try {
        userId = await requireSelf(userId);
        const transactions = await prisma.transaction.findMany({
            where: {
                userId,
                deletedAt: null,
            },
            include: {
                carts: {
                    include: {
                        cartItems: {
                            include: {
                                course: true,
                            }
                        }
                    }
                }
            },
            orderBy: {
                createdAt: 'desc',
            }
        });

        return {
            success: true,
            message: 'Payment history fetched successfully',
            transactions,
        }
    } catch (error) {
        console.log('Error fetching payment history', error);
    }
}