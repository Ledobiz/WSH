import * as z from "zod";
import { verifyCertificateAsset, type CertificateAssetKind } from "@/src/lib/certificate-assets";
import type { UploadedAsset } from "@/src/utils/certificate";
import { MobileError } from "./http";

/** What the app sends back after uploading a file straight to Cloudinary with a signed upload. */
export const uploadedAssetSchema = z.object({
    publicId: z.string().min(1).max(255),
    version: z.number().int().positive(),
    signature: z.string().min(1).max(255),
    resourceType: z.enum(["image", "video"]),
    secureUrl: z.url().max(1000),
    bytes: z.number().int().min(0),
    format: z.string().max(20).optional(),
});

/** Checks each upload is a genuine file in this student's folder, within the size limits. */
export function verifyUploads(assets: UploadedAsset[], userId: string, kind: CertificateAssetKind) {
    if (new Set(assets.map((a) => a.publicId)).size !== assets.length) {
        throw new MobileError(400, "duplicate_upload", "The same file was added twice.");
    }
    for (const asset of assets) {
        const error = verifyCertificateAsset(asset, userId, kind);
        if (error) throw new MobileError(400, "invalid_upload", error);
    }
}
