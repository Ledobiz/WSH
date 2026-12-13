'use client';

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState } from "react";
import { Check, Copy, FlaskConical, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Checkbox } from "@/src/components/ui/checkbox";
import { createTestAccount } from "@/src/services/admin/student";

/** Test accounts get an address like app-review-4f2a@womenskillshub.com, so they're easy to spot. */
export const TEST_ACCOUNT_EMAIL = /^app-review-[a-z0-9]+@womenskillshub\.com$/i;
const suggestEmail = () => `app-review-${Math.random().toString(16).slice(2, 6)}@womenskillshub.com`;

type Created = { email: string; password: string };

/**
 * "Create test account" on the admin Students page: a student account with chosen courses,
 * for Google Play and App Store reviewers. The password is shown once, here.
 */
const CreateTestAccountDialog = ({ courses, onCreated }: { courses: any[]; onCreated: () => void }) => {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("App Review");
    const [email, setEmail] = useState(suggestEmail);
    const [courseIds, setCourseIds] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [created, setCreated] = useState<Created | null>(null);
    const [copied, setCopied] = useState<string | null>(null);

    const reset = () => {
        setName("App Review");
        setEmail(suggestEmail());
        setCourseIds([]);
        setError(null);
        setCreated(null);
        setCopied(null);
    };

    const onOpenChange = (next: boolean) => {
        if (saving) return;
        setOpen(next);
        // Closing forgets the password: it was only for copying into the store's form.
        if (!next) reset();
    };

    const submit = async () => {
        setSaving(true);
        setError(null);
        try {
            const result = await createTestAccount({ name, email, courseIds });
            if (!result.success) return setError(result.message);
            setCreated({ email: result.email, password: result.password });
            if (result.message !== "Test account created.") toast.warning(result.message);
            else toast.success(result.message);
            onCreated();
        } catch {
            setError("Couldn't create the test account. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const copy = async (label: string, value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(label);
        } catch {
            toast.error("Couldn't copy. Select the text and copy it instead.");
        }
    };

    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)} className="cursor-pointer">
                <FlaskConical className="h-4 w-4 mr-2" /> Create test account
            </Button>

            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>{created ? "Test account ready" : "Create test account"}</DialogTitle>
                        <DialogDescription>
                            {created
                                ? "Give these sign-in details to the app reviewers. The password is shown only now: copy it before you close this window."
                                : "A student account with free access to the courses you choose, for Google Play and App Store reviewers. No email is sent."}
                        </DialogDescription>
                    </DialogHeader>

                    {created ? (
                        <div className="space-y-3 mt-2">
                            {([["Email", created.email], ["Password", created.password]] as const).map(([label, value]) => (
                                <div key={label} className="flex items-center gap-3 p-3 rounded-xl border border-border">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs text-muted-foreground">{label}</p>
                                        <p className="font-mono text-sm text-foreground break-all select-all">{value}</p>
                                    </div>
                                    <Button variant="ghost" size="sm" onClick={() => copy(label, value)} className="cursor-pointer" aria-label={`Copy ${label.toLowerCase()}`}>
                                        {copied === label ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                                    </Button>
                                </div>
                            ))}
                            <p className="text-xs text-muted-foreground">
                                The reviewers sign in with &quot;Sign in&quot; (not Google). Course content can take a minute to appear after the account is made.
                            </p>
                            <Button onClick={() => onOpenChange(false)} className="w-full mt-2 cursor-pointer">Done</Button>
                        </div>
                    ) : (
                        <div className="space-y-4 mt-2">
                            <label className="block space-y-1.5">
                                <span className="text-sm font-medium text-foreground">Name</span>
                                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
                            </label>
                            <label className="block space-y-1.5">
                                <span className="text-sm font-medium text-foreground">Email address</span>
                                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={191} />
                                <span className="block text-xs text-muted-foreground">It doesn&apos;t need to be a real mailbox. Addresses starting with app-review- are marked as test accounts.</span>
                            </label>
                            <div className="space-y-2">
                                <p className="text-sm font-medium text-foreground">Courses</p>
                                {courses.map((course) => (
                                    <label key={course.id} className="flex items-center gap-3 p-3 rounded-xl border border-border hover:bg-muted/30 cursor-pointer">
                                        <Checkbox
                                            checked={courseIds.includes(course.id)}
                                            onCheckedChange={(checked) => setCourseIds((prev) => (checked ? [...prev, course.id] : prev.filter((id) => id !== course.id)))}
                                        />
                                        <img src={course.thumbnail || ""} alt="" className="w-10 h-10 rounded-lg object-cover bg-muted" />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-foreground truncate">{course.title}</p>
                                            <p className="text-xs text-muted-foreground">{course.category?.name}</p>
                                        </div>
                                    </label>
                                ))}
                            </div>
                            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                            <Button onClick={submit} disabled={saving || courseIds.length === 0 || !name.trim() || !email.trim()} className="w-full cursor-pointer">
                                {saving ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Creating…</> : `Create account with ${courseIds.length} course(s)`}
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
};

export default CreateTestAccountDialog;
