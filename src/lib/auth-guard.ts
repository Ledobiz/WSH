import { getUserFromSession } from "@/src/utils/jwt";

// Server-side identity checks for server actions and route handlers. Never trust
// a userId passed from the browser — always derive it from the session cookie.

export class AuthError extends Error {
    constructor(message = "You must be signed in to do that.") {
        super(message);
        this.name = "AuthError";
    }
}

export const requireUser = async () => {
    const user = await getUserFromSession();
    if (!user) throw new AuthError();
    return user;
};

export const requireAdmin = async () => {
    const user = await requireUser();
    if (user.role !== "admin") throw new AuthError("You are not allowed to do that.");
    return user;
};

/**
 * Server actions can be called directly from any browser with whatever arguments the
 * caller chooses, so a `userId` argument is only a request. This returns the user id
 * the action may act for: the signed-in user's own id, or (admins only) the requested one.
 */
export const resolveActingUserId = async (requestedUserId?: string | null) => {
    const user = await requireUser();
    if (requestedUserId && requestedUserId !== user.id && user.role !== "admin") {
        throw new AuthError("You are not allowed to do that.");
    }
    return requestedUserId || user.id;
};

/** Like resolveActingUserId, but nobody (admins included) may act for another user. */
export const requireSelf = async (requestedUserId?: string | null) => {
    const user = await requireUser();
    if (requestedUserId && requestedUserId !== user.id) {
        throw new AuthError("You are not allowed to do that.");
    }
    return user.id;
};
