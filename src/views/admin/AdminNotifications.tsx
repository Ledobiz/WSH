'use client';

import { useCallback, useEffect, useState } from "react";
import { BellRing, ChevronLeft, ChevronRight, Loader2, Send, Smartphone, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import AdminHeader from "@/src/components/admin/AdminHeader";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/src/components/ui/alert-dialog";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Textarea } from "@/src/components/ui/textarea";
import { deleteAppNotification, getAppNotifications, sendAppNotification } from "@/src/services/admin/notification";

const TITLE_MAX = 120;
const BODY_MAX = 1000;

type Row = Awaited<ReturnType<typeof getAppNotifications>>["data"][number];

const AdminNotifications = () => {
    const [rows, setRows] = useState<Row[]>([]);
    const [audience, setAudience] = useState({ students: 0, pushPhones: 0 });
    const [pagination, setPagination] = useState({ totalPages: 0, currentPage: 1 });
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);

    const [title, setTitle] = useState("");
    const [body, setBody] = useState("");
    const [confirming, setConfirming] = useState(false);
    const [sending, setSending] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const result = await getAppNotifications(page);
            if (!result.success) toast.error(result.message);
            setRows(result.data);
            setAudience(result.audience);
            setPagination(result.pagination);
        } finally {
            setLoading(false);
        }
    }, [page]);

    useEffect(() => { load(); }, [load]);

    const canSend = title.trim().length > 0 && body.trim().length > 0 && !sending;

    const send = async () => {
        setSending(true);
        try {
            const result = await sendAppNotification({ title, body });
            if (!result.success) return void toast.error(result.message);
            toast.success(result.message);
            setTitle("");
            setBody("");
            setConfirming(false);
            if (page === 1) await load();
            else setPage(1);
        } finally {
            setSending(false);
        }
    };

    const remove = async () => {
        if (!deleteTarget) return;
        const result = await deleteAppNotification(deleteTarget.id);
        if (!result.success) return void toast.error(result.message);
        toast.success(result.message);
        setDeleteTarget(null);
        await load();
    };

    return (
        <>
            <AdminHeader title="App Notifications" />

            <div className="p-4 md:p-8 space-y-6">
                <h1 className="text-xl font-display font-bold text-foreground md:hidden">App Notifications</h1>

                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="bg-background rounded-2xl border border-border p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center"><Users className="h-5 w-5 text-primary" /></div>
                        <div>
                            <p className="text-2xl font-bold text-foreground">{audience.students}</p>
                            <p className="text-xs text-muted-foreground">Students signed in to the app</p>
                        </div>
                    </div>
                    <div className="bg-background rounded-2xl border border-border p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center"><Smartphone className="h-5 w-5 text-primary" /></div>
                        <div>
                            <p className="text-2xl font-bold text-foreground">{audience.pushPhones}</p>
                            <p className="text-xs text-muted-foreground">Phones that get push notifications</p>
                        </div>
                    </div>
                </div>

                <div className="bg-background rounded-2xl border border-border p-4 md:p-6 space-y-4">
                    <div>
                        <h2 className="font-semibold text-foreground">Send a notification</h2>
                        <p className="text-sm text-muted-foreground">
                            Goes to every student using the mobile app. It shows on their Notifications screen, and phones that allow notifications get it even when the app is closed.
                        </p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notification-title">Title</Label>
                        <Input id="notification-title" value={title} maxLength={TITLE_MAX} placeholder="e.g. New course: Bead Making Masterclass" onChange={(e) => setTitle(e.target.value)} />
                        <p className="text-xs text-muted-foreground text-right">{title.length}/{TITLE_MAX}</p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notification-body">Message</Label>
                        <Textarea id="notification-body" value={body} maxLength={BODY_MAX} rows={4} placeholder="What do you want students to know?" onChange={(e) => setBody(e.target.value)} />
                        <p className="text-xs text-muted-foreground text-right">{body.length}/{BODY_MAX}</p>
                    </div>

                    {title.trim() || body.trim() ? (
                        <div className="space-y-1">
                            <p className="text-xs font-medium text-muted-foreground">Preview on a phone</p>
                            <div className="max-w-sm rounded-2xl bg-muted p-3 flex gap-3">
                                <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center shrink-0"><BellRing className="h-4 w-4 text-primary-foreground" /></div>
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">Women Skills Hub · now</p>
                                    <p className="text-sm font-semibold text-foreground truncate">{title || "Title"}</p>
                                    <p className="text-sm text-foreground line-clamp-2">{body || "Message"}</p>
                                </div>
                            </div>
                        </div>
                    ) : null}

                    <div className="flex justify-end">
                        <Button disabled={!canSend} onClick={() => setConfirming(true)} className="cursor-pointer">
                            <Send className="h-4 w-4 mr-1" /> Send to app students
                        </Button>
                    </div>
                </div>

                <div className="space-y-3">
                    <h2 className="font-semibold text-foreground">Sent</h2>
                    {loading ? (
                        <div className="flex items-center justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
                    ) : rows.length === 0 ? (
                        <div className="text-center py-12 text-muted-foreground">
                            <BellRing className="h-10 w-10 mx-auto mb-3 opacity-50" />
                            <p>No notifications sent yet.</p>
                        </div>
                    ) : (
                        rows.map((n) => (
                            <div key={n.id} className="bg-background rounded-2xl border border-border p-4 flex items-start gap-3">
                                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><BellRing className="h-5 w-5 text-primary" /></div>
                                <div className="flex-1 min-w-0">
                                    <p className="font-semibold text-foreground">{n.title}</p>
                                    <p className="text-sm text-foreground mt-1 whitespace-pre-line">{n.body}</p>
                                    <p className="text-xs text-muted-foreground mt-2">
                                        {new Date(n.createdAt).toLocaleString()}
                                        {n.sentBy?.name ? ` · by ${n.sentBy.name}` : ""}
                                        {` · pushed to ${n.pushSent} ${n.pushSent === 1 ? "phone" : "phones"}`}
                                        {n.pushFailed ? ` · ${n.pushFailed} failed` : ""}
                                    </p>
                                </div>
                                <Button variant="ghost" size="icon" className="h-8 w-8 cursor-pointer" aria-label="Remove from the app" onClick={() => setDeleteTarget(n)}>
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                            </div>
                        ))
                    )}

                    {pagination.totalPages > 1 ? (
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(page - 1)} className="cursor-pointer"><ChevronLeft className="h-4 w-4" /></Button>
                            <span className="text-sm text-muted-foreground">Page {pagination.currentPage} of {pagination.totalPages}</span>
                            <Button variant="outline" size="icon" disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)} className="cursor-pointer"><ChevronRight className="h-4 w-4" /></Button>
                        </div>
                    ) : null}
                </div>
            </div>

            <AlertDialog open={confirming} onOpenChange={(open) => !sending && setConfirming(open)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Send to all app students?</AlertDialogTitle>
                        <AlertDialogDescription>
                            &quot;{title.trim()}&quot; will go to {audience.students} {audience.students === 1 ? "student" : "students"} and be pushed to {audience.pushPhones} {audience.pushPhones === 1 ? "phone" : "phones"}. A push can&apos;t be taken back once sent.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={sending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction disabled={sending} onClick={(e) => { e.preventDefault(); send(); }}>
                            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove this notification?</AlertDialogTitle>
                        <AlertDialogDescription>
                            It will no longer show on students&apos; Notifications screen. Pushes that already reached phones stay there.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={remove}>Remove</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

export default AdminNotifications;
