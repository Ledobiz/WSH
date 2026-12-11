'use server';

import { requireUser } from "@/src/lib/auth-guard";
import { signCertificateUploads, CertificateAssetKind } from "@/src/lib/certificate-assets";
import { getCertificatesForUser, submitCertificateRequestForUser, type SubmitCertificateInput } from "@/src/lib/certificates";
import { CERTIFICATE_LIMITS } from "@/src/utils/certificate";

// The rules live in src/lib/certificates.ts, shared with the mobile app's API.

export const getMyCertificates = async () => {
    try {
        const user = await requireUser();
        return await getCertificatesForUser(user.id);
    } catch (error) {
        console.log("Error fetching certificates:", error);
        return { success: false, message: "Failed to load your certificates.", certificates: [] };
    }
};

export const getCertificateUploadSignatures = async (kind: CertificateAssetKind, count: number) => {
    try {
        const user = await requireUser();
        if (kind !== "practicals" && kind !== "signatures") throw new Error("Invalid upload kind"); // reviews: mobile app only

        const max = kind === "signatures" ? 1 : CERTIFICATE_LIMITS.maxFiles;
        const safeCount = Math.max(1, Math.min(Math.floor(Number(count) || 1), max));

        return { success: true, uploads: signCertificateUploads(user.id, kind, safeCount) };
    } catch (error) {
        console.log("Error signing certificate uploads:", error);
        return { success: false, message: "Could not prepare the upload. Please try again.", uploads: [] };
    }
};

export const submitCertificateRequest = async (input: SubmitCertificateInput) => {
    try {
        const user = await requireUser();
        return await submitCertificateRequestForUser(user.id, input);
    } catch (error) {
        console.log("Error submitting certificate request:", error);
        return { success: false, message: "Failed to submit your request. Please try again." };
    }
};
