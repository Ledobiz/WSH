import crypto from 'crypto';

export function signVideoUrl(
    videoId: string | null,
    libraryIdOverride?: string | null,
    expirationTime = 300,
): string {
    const securityKey = process.env.BUNNY_PLAYER_SECRET_KEY!;
    // Per-lesson Bunny folder/library override; falls back to the default library.
    // The signing token depends only on the (shared) security key + video id + expiry,
    // so a single key works across libraries and existing videos remain backward compatible.
    const libraryId = libraryIdOverride?.trim() || process.env.BUNNY_VIDEO_LIBRARY_ID!;
    const baseUrl = process.env.BUNNY_VIDEO_BASE_URL!;

    if (!libraryId || !securityKey) {
        throw new Error("Missing Bunny Stream environment variables.");
    }

    if (!videoId) {
        throw new Error('Missing video ID');
    }

    // 1. Calculate expiration (Current Unix Timestamp + Seconds)
    const expires = Math.floor(Date.now() / 1000) + expirationTime;

    // 2. Create the hashable string
    const hashableBase = securityKey + videoId + expires;

    // 3. Generate SHA256 Hex Hash
    const token = crypto
        .createHash('sha256')
        .update(hashableBase)
        .digest('hex');

    // 4. Return the full Embed URL
    return `${baseUrl}/${libraryId}/${videoId}?token=${token}&expires=${expires}`;
}

const BUNNY_VIDEO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turns a course's stored preview value into something an <iframe> can play.
 * - A Bunny video id is signed (server-side only) so the embed is authorised.
 * - A full https:// URL (e.g. a pasted embed link) is used as-is.
 * - Anything else returns null so the page hides the preview instead of
 *   loading a broken relative URL.
 */
export function resolvePreviewVideoUrl(value?: string | null): string | null {
    const raw = value?.trim();
    if (!raw) return null;
    if (/^https:\/\//i.test(raw)) return raw;
    if (!BUNNY_VIDEO_ID.test(raw)) return null;
    try {
        // Long enough for a visitor to watch after the page loads; re-signed on every visit.
        return signVideoUrl(raw, null, 6 * 60 * 60);
    } catch (error) {
        console.log("Unable to sign preview video:", error);
        return null;
    }
}

/**
 * A signed HLS playlist address for the mobile app's own player (the website uses the
 * embed player above instead). Uses Bunny CDN "token authentication" in directory mode,
 * following Bunny's reference implementation: the token covers everything under
 * `/<videoId>/`, so the playlist and all its video segments load with one signature.
 *
 * Needs BUNNY_CDN_HOSTNAME (the library's CDN host, e.g. vz-xxxx.b-cdn.net) and
 * BUNNY_CDN_TOKEN_KEY (the pull zone's token authentication key). Returns null when
 * either is missing, so callers can fall back to the embed player.
 */
export function signBunnyHlsUrl(videoId: string, expirationTime = 6 * 60 * 60): { url: string; expiresAt: Date } | null {
    return signBunnyVideoFile(videoId, "playlist.m3u8", expirationTime);
}

/**
 * A signed address for one file in a video's CDN folder, e.g. `play_480p.mp4` for offline
 * downloads. Same token scheme as `signBunnyHlsUrl`. Null when the CDN settings are missing.
 */
export function signBunnyVideoFile(videoId: string, file: string, expirationTime: number): { url: string; expiresAt: Date } | null {
    const host = process.env.BUNNY_CDN_HOSTNAME?.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const securityKey = process.env.BUNNY_CDN_TOKEN_KEY;
    if (!host || !securityKey || !videoId) return null;

    const expires = Math.floor(Date.now() / 1000) + expirationTime;
    const tokenPath = `/${videoId}/`;
    // Parameters are part of the signature, sorted by name; here only token_path.
    const hashableBase = securityKey + tokenPath + expires + `token_path=${tokenPath}`;
    const token = crypto.createHash("sha256").update(hashableBase).digest("base64")
        .replace(/\n/g, "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

    return {
        url: `https://${host}/bcdn_token=${token}&token_path=${encodeURIComponent(tokenPath)}&expires=${expires}${tokenPath}${file}`,
        expiresAt: new Date(expires * 1000),
    };
}
