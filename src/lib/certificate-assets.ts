import { randomUUID } from "crypto";
import cloudinary from "@/src/lib/cloudinary";
import { CERTIFICATE_LIMITS, UploadedAsset } from "@/src/utils/certificate";

// Server-only helpers for direct browser/app -> Cloudinary uploads of certificate
// practicals and signatures, and of review photos from the mobile app. Files never pass through our server (Vercel caps
// request bodies at ~4.5 MB); instead the server signs each upload with a
// public_id it chooses, and later verifies Cloudinary's response signature.

export type CertificateAssetKind = "practicals" | "signatures" | "reviews" | "avatars";

export interface SignedUpload {
    cloudName: string;
    apiKey: string;
    timestamp: number;
    publicId: string;
    signature: string;
}

const prefixFor = (userId: string, kind: CertificateAssetKind) =>
    kind === "reviews" ? `wsh/reviews/${userId}/` : kind === "avatars" ? `wsh/avatars/${userId}/` : `wsh/certificates/${userId}/${kind}/`;

// Present in the Cloudinary SDK at runtime (lib/utils) but missing from its typings.
const verifyResponseSignature = (publicId: string, version: number, signature: string): boolean =>
    (cloudinary.utils as unknown as {
        verify_api_response_signature: (publicId: string, version: number, signature: string) => boolean;
    }).verify_api_response_signature(publicId, version, signature);

export const signCertificateUploads = (userId: string, kind: CertificateAssetKind, count: number): SignedUpload[] => {
    const { cloud_name, api_key, api_secret } = cloudinary.config();
    if (!cloud_name || !api_key || !api_secret) throw new Error("Cloudinary is not configured");

    const timestamp = Math.round(Date.now() / 1000);
    return Array.from({ length: count }, () => {
        const publicId = `${prefixFor(userId, kind)}${randomUUID()}`;
        const signature = cloudinary.utils.api_sign_request({ public_id: publicId, timestamp }, api_secret);
        return { cloudName: cloud_name, apiKey: api_key, timestamp, publicId, signature };
    });
};

/**
 * Returns an error message if the asset is not a genuine upload to our Cloudinary
 * account, under this user's folder, within size limits — otherwise null.
 */
export const verifyCertificateAsset = (
    asset: UploadedAsset,
    userId: string,
    kind: CertificateAssetKind,
): string | null => {
    const { cloud_name } = cloudinary.config();

    if (!asset || typeof asset.publicId !== "string" || typeof asset.signature !== "string") return "Invalid file.";
    if (!asset.publicId.startsWith(prefixFor(userId, kind))) return "Invalid file.";

    const genuine = verifyResponseSignature(asset.publicId, Number(asset.version), asset.signature);
    if (!genuine) return "One of the files could not be verified. Please upload it again.";

    const allowedTypes = kind === "practicals" ? ["image", "video"] : ["image"];
    if (!allowedTypes.includes(asset.resourceType)) return "Unsupported file type.";

    const expectedUrlPrefix = `https://res.cloudinary.com/${cloud_name}/${asset.resourceType}/upload/v${asset.version}/${asset.publicId}`;
    if (typeof asset.secureUrl !== "string" || !asset.secureUrl.startsWith(expectedUrlPrefix)) return "Invalid file.";

    const limit = asset.resourceType === "video" ? CERTIFICATE_LIMITS.maxVideoBytes : CERTIFICATE_LIMITS.maxImageBytes;
    if (Number(asset.bytes) > limit) return "One of the files is larger than allowed.";

    return null;
};

/**
 * Permanently removes a certificate asset from Cloudinary. Videos must be
 * destroyed with resource_type "video" (Cloudinary defaults to "image" and
 * would silently do nothing). Refuses anything outside the certificates folder.
 */
export const destroyCertificateAsset = async (publicId: string, resourceType: string) => {
    if (typeof publicId !== "string" || !publicId.startsWith("wsh/certificates/")) {
        throw new Error("Refusing to delete a non-certificate asset");
    }
    const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType === "video" ? "video" : "image",
        invalidate: true,
    });
    if (result?.result !== "ok" && result?.result !== "not found") {
        throw new Error(`Cloudinary destroy failed: ${result?.result ?? "unknown"}`);
    }
};

// Only fetch from our own Cloudinary account (defence against SSRF via stored URLs).
export const isOwnCloudinaryUrl = (url: string) => {
    const { cloud_name } = cloudinary.config();
    return typeof url === "string" && url.startsWith(`https://res.cloudinary.com/${cloud_name}/`);
};
