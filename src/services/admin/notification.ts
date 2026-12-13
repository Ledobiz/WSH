'use server';

import * as z from "zod";
import prisma from "@/src/lib/prisma";
import { requireAdmin } from "@/src/lib/auth-guard";
import { pushToAllAppPhones } from "@/src/lib/mobile/push";

const PAGE_SIZE = 20;
/** The same message sent again this soon is taken as a double click. */
const REPEAT_WINDOW_MS = 2 * 60 * 1000;

const messageSchema = z.object({
    title: z.string().trim().min(1, "Add a title.").max(120, "Keep the title under 120 characters."),
    body: z.string().trim().min(1, "Write the message.").max(1000, "Keep the message under 1,000 characters."),
});

/** Who a message reaches: students signed in to the app, and the phones among them that allow pushes. */
const reach = async () => {
    const live = { revokedAt: null, user: { deletedAt: null, isActive: true } };
    const [students, pushPhones] = await Promise.all([
        prisma.mobileDevice.findMany({ where: live, distinct: ["userId"], select: { userId: true } }).then((r) => r.length),
        prisma.mobileDevice.count({ where: { ...live, pushSubscriptionId: { not: null } } }),
    ]);
    return { students, pushPhones };
};

export const getAppNotifications = async (page = 1) => {
    try {
        await requireAdmin();
        const where = { deletedAt: null };
        const [rows, totalCount, audience] = await Promise.all([
            prisma.mobileAnnouncement.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * PAGE_SIZE,
                take: PAGE_SIZE,
                select: { id: true, title: true, body: true, pushSent: true, pushFailed: true, createdAt: true, sentBy: { select: { name: true } } },
            }),
            prisma.mobileAnnouncement.count({ where }),
            reach(),
        ]);
        return {
            success: true,
            message: "Success",
            data: rows,
            audience,
            pagination: { totalCount, totalPages: Math.ceil(totalCount / PAGE_SIZE), currentPage: page, pageSize: PAGE_SIZE },
        };
    } catch (error) {
        console.log("Error fetching app notifications:", error);
        return {
            success: false,
            message: "Failed to load app notifications.",
            data: [],
            audience: { students: 0, pushPhones: 0 },
            pagination: { totalCount: 0, totalPages: 0, currentPage: page, pageSize: PAGE_SIZE },
        };
    }
};

/** Saves the message for every app student's Notifications screen, then pushes it to their phones. */
export const sendAppNotification = async (input: { title: string; body: string }) => {
    let admin;
    try {
        admin = await requireAdmin();
    } catch {
        return { success: false, message: "You are not allowed to do that." };
    }

    const parsed = messageSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: parsed.error.issues[0]?.message ?? "Check the message." };
    const { title, body } = parsed.data;

    try {
        const repeat = await prisma.mobileAnnouncement.findFirst({
            where: { title, body, deletedAt: null, createdAt: { gte: new Date(Date.now() - REPEAT_WINDOW_MS) } },
            select: { id: true },
        });
        if (repeat) return { success: false, message: "This message was just sent. Wait a couple of minutes to send it again." };

        // Saved first, so it is on the Notifications screen even if pushing fails.
        const announcement = await prisma.mobileAnnouncement.create({ data: { title, body, sentById: admin.id }, select: { id: true } });
        const { sent, failed } = await pushToAllAppPhones({ title, body, data: { href: "/notifications", announcementId: announcement.id } });
        await prisma.mobileAnnouncement.update({ where: { id: announcement.id }, data: { pushSent: sent, pushFailed: failed } });

        return {
            success: true,
            message: sent ? `Sent. Pushed to ${sent} ${sent === 1 ? "phone" : "phones"}.` : "Sent. It will show in the app's notifications (no phones allow pushes yet).",
        };
    } catch (error) {
        console.log("Error sending app notification:", error);
        return { success: false, message: "Something went wrong. Please try again." };
    }
};

/** Takes a message off students' Notifications screens. Pushes already delivered stay on phones. */
export const deleteAppNotification = async (id: string) => {
    try {
        await requireAdmin();
        await prisma.mobileAnnouncement.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
        return { success: true, message: "Removed from the app." };
    } catch (error) {
        console.log("Error deleting app notification:", error);
        return { success: false, message: "Something went wrong. Please try again." };
    }
};
