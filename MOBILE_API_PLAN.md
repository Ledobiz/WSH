# Plan: website endpoints for the student mobile app

Status: **proposal, nothing built.** Everything here touches the live backend, so each phase
waits for approval. The open questions are at the end.

The app (`wsh-mobile`) currently runs on sample data. This plan lists what the website must
add so the app can use real accounts, courses, videos and certificates.

## Ground rules

- All new routes live under **`/api/mobile/v1/...`** as Next.js route handlers. The website's
  pages, server actions and cookie sessions stay exactly as they are.
- The app sends **`Authorization: Bearer <access token>`**. Every handler gets the user from
  that token, never from the request body.
- Where a website service already does the job, the handler reuses it. Services that read the
  cookie session (`requireUser`) get their logic split into a `...ForUser(userId, ...)` core
  function. The existing server action keeps calling that core function, so the website
  behaves the same.
- The app never sells or links to purchases. No cart, checkout, coupon or price data is
  exposed. "Payments & receipts" and "Edit profile" keep opening the website.
- Responses are JSON shaped `{ ok: true, data }` or `{ ok: false, error: { code, message } }`,
  so the app can show the message and branch on `code`.

---

## Phase 1: sign-in and devices

### Why the website's sign-in can't be reused as is
The website keeps its session in an httpOnly cookie that lasts 3 days. A phone app needs:
- a token it can store in the phone's secure storage;
- a way to stay signed in for weeks, because students learn offline;
- a way to sign one phone out, or remove it, without touching the others.

### Tokens
- **Access token:** a JWT signed with a new `MOBILE_JWT_SECRET`, with `aud: "wsh-mobile"`.
  It lasts 15 minutes and carries `sub` (user id), `role` and `did` (device id).
- **Refresh token:** a random 256-bit value. Only its SHA-256 hash is stored, on the device's
  row. It lasts 90 days and is replaced with a new one on every use. If an old refresh token
  is reused, that device's tokens are revoked (this catches stolen tokens).
- A separate secret keeps a leaked phone token from ever being accepted as a website cookie,
  and the reverse.

### New table: `MobileDevice`
| field | type | notes |
|---|---|---|
| id | uuid | |
| userId | → User | |
| deviceId | string | random id the app creates once and keeps in SecureStore |
| name | string | e.g. "Amaka's Tecno Spark 10" |
| platform | `ios` \| `android` | |
| appVersion | string | |
| refreshTokenHash | string? | null once signed out |
| downloadsEnabledAt | DateTime? | set when the phone first saves a lesson; this is what counts toward the device limit |
| lastCheckInAt | DateTime? | the offline licence runs from this date |
| notificationsReadAt | DateTime? | drives "Mark all read" |
| lastSeenAt, createdAt, revokedAt | DateTime | |

Unique on `(userId, deviceId)`.

### Endpoints
| method + path | does | reuses |
|---|---|---|
| `POST /auth/sign-in` | `{email, password, device}` → tokens + user | the credential check from `signIn` (moved into a shared `verifyCredentials`; the cookie step stays in the website action) |
| `POST /auth/google` | `{idToken, device}` → tokens + user | `signInWithGoogle`'s verification and account linking |
| `POST /auth/refresh` | `{refreshToken, deviceId}` → new pair | |
| `POST /auth/sign-out` | revokes this device's refresh token | |
| `GET /me` | name, email, avatar, student id (the `WSH-…` watermark), counts for Profile (notes, certificates ready, devices with downloads) | |

- **Rate limits:** sign-in and Google sign-in are limited per IP and per email, using the
  Upstash Redis the site already has.
- Disabled users (`isActive=false`) and deleted users (`deletedAt`) are refused at sign-in
  and at every refresh.
- **Google on phones:** Google issues a separate client id for each Android and iOS app.
  `GOOGLE_MOBILE_CLIENT_IDS` (comma-separated) gets added to the accepted audiences. The web
  client id stays.
- **Forgot password** keeps opening the website's page, as the app design already does.

---

## Phase 2: courses, lessons and streaming

### Endpoints
| method + path | feeds which screen | built from |
|---|---|---|
| `GET /home` | Home (02 / 02b) | the course in progress (`Student.lastLectureId`), its next lesson and %, lessons completed this week, next steps (certificate ready, Telegram link), "Made by our students" (`public-showcase.ts`) |
| `GET /courses?status=in_progress\|completed\|all` | My courses (03) | enrollments with completed / total, next lesson, certificate and review state |
| `GET /courses/:courseId` | Course (04), lesson list (05b) | the student's own copy of modules and lessons (`StudentModule` / `StudentModuleComponent`) with each lesson's status, length, type and saved-offline flag |
| `POST /lessons/:id/open` | Player | sets `lastLectureId`, as `myLecture` does on the website |
| `POST /lessons/:id/progress` | Player, Offline player | `{status, positionSeconds, understood?, suggestion?, at}`; completion reuses `lectureIsComplete` and its course-completion sync. It is **idempotent** and accepts the original time `at`, so answers queued offline replay safely. |
| `POST /lessons/:id/stream` | Player | a signed HLS address for this lesson (see "Video" below) |
| `GET /lessons/:id/file` | PDF lessons | a short-lived signed Cloudinary link for `fileNamePublicId` |

Every lesson id is the student's own `StudentModuleComponent` id. Each handler checks
`student.userId === token.sub` before doing anything, the same check `/api/video/token`
does today.

### Database additions
- `StudentLectureRecord.positionSeconds Int?`: lets "6 min left" and resume-where-you-stopped
  work. The website doesn't track this today.
- `StudentLectureRecord.completedAt DateTime?`: "Done this week" needs the completion date.
  `updatedAt` changes on every edit, so it can't be used for this.
- `didYouUnderstand` and `suggestion` already exist on `StudentLectureRecord`. The website
  never fills them in; the app will.

### Video: the one real technical change
Today the website plays lessons through **Bunny's embed player** (an iframe at
`BUNNY_VIDEO_BASE_URL`), signed by `signVideoUrl`. The app's designs need its own controls
(speed, seek, ±10 s, fullscreen) and **offline files**, and neither works through an iframe.
So:

1. **Streaming:** use the library's HLS playlist,
   `https://<cdn-host>/<videoId>/playlist.m3u8`, protected by Bunny **CDN token
   authentication** (a different key from the embed key). New env vars: `BUNNY_CDN_HOSTNAME`,
   `BUNNY_CDN_TOKEN_KEY`. The signed address lasts about 6 hours and covers the whole
   `/<videoId>/` folder, so the video segments load.
2. **Downloads:** use Bunny's **MP4 fallback** files (`play_480p.mp4` for Standard,
   `play_720p.mp4` for HD).
   - ⚠️ MP4 fallback is a library setting, and Bunny only creates these files for videos
     encoded **after** it is switched on. Existing lessons would need re-encoding. Check this
     in the Bunny dashboard before Phase 3.
   - ⚠️ Turning on CDN token authentication must not break the website's embed player. Test it
     on a separate test library or one video first.
3. Lesson sizes for the download sheet ("4 lessons · 380 MB"): request the size of each MP4
   once, cache it in Redis per lesson and quality, and send it with `GET /courses/:id`.

---

## Phase 3: downloads and the offline licence

How protection works, end to end:
- The server only gives a download address to a **registered device** that is within the
  limit. The address expires after 10 minutes.
- The app encrypts each file as it downloads, with a key kept in the phone's hardware
  keystore (Android Keystore / iOS Keychain). The file is useless if copied off the phone.
- Lessons keep playing offline only while the last check-in is less than **30 days** old.
  The Renew screen (10) and the "Go online in the next 2 days" notification come from this.
- Screenshots and recordings are blocked in the app itself (already built).

### New table: `MobileDownload`
`id, deviceId → MobileDevice, studentModuleComponentId, quality, bytes, createdAt, deletedAt`.
It lets the server show "Devices with downloads 1 of 2", revoke lessons when access ends, and
count usage.

### Endpoints
| method + path | does |
|---|---|
| `POST /lessons/:id/download` | `{deviceId, quality}`. Checks the enrollment, the device and the limit, records the download and returns `{url, bytes, expiresAt}`. If the limit is reached it returns `409 device_limit` with the list of devices. |
| `POST /licence/check-in` | `{deviceId, savedLessonIds}` → `{validUntil, revokedLessonIds}`. `revokedLessonIds` lists lessons the student lost access to (removed from the course, lesson deleted); the app deletes those files. The response is signed (Ed25519, new `MOBILE_LICENCE_PRIVATE_KEY`) so the app can confirm offline that it is genuine. |
| `GET /devices` | the student's devices with download counts and sizes |
| `DELETE /devices/:id` | removes a device's downloads and signs it out (for "Delete all downloads", and to free a slot when the limit is reached) |

- **Device limit:** 2 phones with downloads, as the Profile design shows. Signing in on more
  phones is still allowed; only saving lessons is limited.
- **Phone clock:** students could wind the phone's clock back to dodge the 30-day check-in.
  The app keeps the latest time it has ever seen and refuses to go backwards. This is
  app-side only.

---

## Phase 4: reviews, certificates, notes, notifications, account deletion

### Notes (11, and "Add note" in the Player)
| method + path | reuses |
|---|---|
| `GET /notes?courseId=&q=` | `getAllUserNotes` |
| `POST /notes` | `saveLectureNote`, plus `positionSeconds` and `clientId` |
| `PATCH /notes/:id`, `DELETE /notes/:id` | `editLectureNote` / `deleteLectureNote`, **with an ownership check added** |

Database: `Note.positionSeconds Int?` (the "08:14" on each note) and `Note.clientId String?
@unique`. The app creates notes offline ("Written offline · will sync"); the `clientId`
stops a note from being saved twice when the app retries.

### Reviews (12a, 14)
| method + path | reuses |
|---|---|
| `GET /reviews` | `getReviewData` |
| `POST /uploads/sign` | `{kind: "reviews" \| "practicals" \| "signatures", count}`; the app uploads straight to Cloudinary. Extends `signCertificateUploads` with a `reviews` kind, so files never pass through Vercel's ~4.5 MB request limit. |
| `POST /courses/:id/review`, `PATCH /reviews/:id` | the validation in `createReview` / `updateReview`, taking the uploaded Cloudinary ids (checked with `verifyCertificateAsset`'s method) instead of `File` objects |

### Certificates (12, 12b)
| method + path | reuses |
|---|---|
| `GET /certificates` | `getMyCertificates` |
| `POST /certificates/:courseId/request` | `submitCertificateRequest`: same rules, name locked after the first submission, re-submission only after a rejection, 20 files, 10 MB per picture and 100 MB per video |
| `GET /certificates/:id/download` | the existing route, made to also accept the bearer token |

### Notifications (02c)
`GET /notifications`. The list is **built from data that already exists**, so no new table:
- certificate approved or rejected (from `CertificateRequest.reviewedAt`);
- course finished but not reviewed (from `Student.lecturesCompleted` and the absence of a
  review).

"Mark all read" sets `MobileDevice.notificationsReadAt`. "Go online in the next 2 days" and
"Module 3 is ready offline" are created on the phone, because only the phone knows them.
Push notifications can come later: a `pushToken` column on `MobileDevice` and Expo's push
service.

### Delete account (15)
`POST /account/delete`. **Apple and Google both require this** for apps that have sign-in.
The website has no such feature today. What it should do needs your decision (question 5).

---

## Build order and rough size

| phase | work | database changes |
|---|---|---|
| 1 | tokens, devices, sign-in, Google, refresh, `/me` | new `MobileDevice` |
| 2 | home, courses, lessons, progress, streaming, PDFs | 2 columns on `StudentLectureRecord` |
| 3 | downloads, check-in, devices | new `MobileDownload`; Bunny settings |
| 4 | notes, reviews, certificates, notifications, delete account | 2 columns on `Note` |

Each phase ships on its own: the app switches from sample data to the real endpoint screen by
screen. All database changes are additions (new tables, nullable columns), so the live site
keeps working before and after each migration.

## Questions that need your answer

1. **Locked lessons.** The app designs show locked lessons ("Finish 3.3 to unlock"). The
   website stores an `isPrerequisite` flag on lessons but **never enforces it**: every lesson
   is open. Options:
   - enforce it in the app only;
   - enforce it on both the app and the website;
   - drop locks from the app.
2. **Certificate lock.** The app design shows "Finish 8 more lessons to request". The website
   deliberately **doesn't** require finishing lessons, because some students took the class
   on Telegram. Should the app follow the website's rule and drop that lock card?
3. **Device limit and check-in:** 2 phones with downloads and a check-in every 30 days, as
   designed. Are those the numbers you want?
4. **Bunny:** may I switch on MP4 fallback and CDN token authentication? Existing videos would
   need re-encoding for downloads, and both settings should first be tested on one video.
5. **Account deletion.** Choose:
   - soft-delete (`deletedAt`, `isActive=false`, all devices revoked), keeping transactions
     for your accounts, **or** fully anonymise (clear name, email, phone, avatar);
   - and whether approved certificates and reviews stay up.
6. **Certificate "Share link".** The website has no public page to check a certificate, so
   the app shares the PDF itself for now. Do you want a public verification page later?
