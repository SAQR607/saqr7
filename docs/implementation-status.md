# SAQR Platform — Implementation Status

Last updated: 2026-12-11

## Current milestone

All planned development milestones (M0–M9) are implemented, tested (188/188), built, committed and pushed, **and deployed to staging on the owner's Hostinger KVM 2 VPS behind real HTTPS at `https://www.saqr7.tech`**. On 2026-12-11 the full redesign batch shipped on top: bilingual editorial website redesign, Telegram Mini App admin redesign, bot quick-action menu, SEO/GEO/AI-search readiness (prerendered HTML, llms.txt, hreflang/canonical, soft-404 fix), and UX/CRO/accessibility audit fixes — all verified against raw live HTTP responses. Remaining integration blockers are owner-provisioned credentials only: XPay sandbox/merchant approval, R2 (video worker stays disabled), Google Meet/Calendar, Resend sending-domain/inbox confirmation, Search Console/Bing, and two owner-side confirmations (real-device Mini App open; bot menu-button visual check). See `docs/redesign-delivery-report.md` for the full delivery evidence.

## Completed

### Milestone 0 — Repository Audit and Security (`b028571`)

- Repository cloned and audited: pnpm monorepo, React+TS+Vite portfolio (`artifacts/saqr-portfolio`), Express 5 API (`artifacts/api-server`), Drizzle/PostgreSQL (`lib/db`), Vercel serverless (`api/`, `vercel.json`).
- Full credential scan of tracked files (AWS/GCP/Slack/Stripe/Resend/DB strings/private keys/JWTs): no matches besides the Telegram bot token (owner has rotated it).
- Removed the hardcoded Telegram Bot Token and chat-id fallback from `artifacts/saqr-portfolio/src/config/siteConfig.ts`.
- Contact form POSTs to `POST /api/contact`; token is read only from server-side `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`.
- `api/index.ts`: Zod-validated contact endpoint, per-IP rate limiting, explicit 503 when env is missing (no fake success), 64 KB body cap, Markdown escaping of user input.
- Added `pnpm secrets:scan` (tracked-file credential scanner), wired into `pnpm build` (scans from repo root — 244 tracked files).
- `.env.example` added; `.env*` gitignored.

### Milestone 1 — Foundation

Frontend (`artifacts/saqr-portfolio`):

- Full route structure under locale prefixes (`/en/...`, `/ar/...`): 25+ routes — home, about, services, testimonials, contact, courses + detail, live training + detail, consultations, blog, legal (privacy/terms/refunds), auth (login/register/forgot-password), dashboard, themed 404. Unprefixed legacy paths redirect to the detected locale.
- `LanguageProvider`: saved preference → browser language → English; persists to `saqr.lang`; sets `<html lang>` and `dir` (RTL for Arabic); navbar switcher swaps locale keeping the current page.
- Light/dark theme via `next-themes` with persistence; light palette in `:root`, original navy/gold identity in `.dark`; theme-aware glass-card/navbar surfaces; reduced-motion honored.
- Design tokens migrated: hardcoded `bg-white/*`, `border-white/*` overlays → semantic `*-foreground/*` classes across all components.
- Honest placeholders: non-existent content pages render `ComingSoon` ("Status: under construction") — no fake features, no invented claims.
- Browser smoke test passed: root redirect, locale switch, RTL, theme persistence across reload, 404, contact page in both themes. Only console error locally is Vercel Analytics script (present in production).

Backend (`artifacts/api-server`, `lib/db`):

- Drizzle schema: `users` (roles/status enums, scrypt hash, email-verification token hash) + `sessions` (SHA-256 token hashes, expiry, revocation, indexes). Migration: `lib/db/drizzle/0000_smooth_invaders.sql`.
- `config/env.ts`: Zod environment validation, fails fast at boot (wired into `index.ts`).
- `lib/passwords.ts`: scrypt hashing (Node built-in, memory-hard), timing-safe verification.
- `lib/telegram.ts`: official Telegram Mini App initData HMAC verification (signature + freshness window + payload structure).
- `lib/sessions.ts`: opaque tokens stored only as SHA-256 hashes; create/get/revoke.
- `lib/rate-limit.ts`: fixed-window limiter (single-instance; shared store when scaling).
- `src/db.ts`: injectable database handle for tests.
- Test runner: `pnpm test` (root, recursive) → `node --import tsx --test`.

Commits: `9d773e4` (frontend), `4e80a25` (backend).

### Milestone 2 — Telegram Admin Foundation

Admin identity & authorization (`lib/db`, `artifacts/api-server/src`):

- `users.telegram_id` added (unique bigint, nullable) + `email`/`password_hash` made nullable (Telegram admins authenticate via initData, not password). Migration: `lib/db/drizzle/0001_square_scream.sql`.
- `TELEGRAM_OWNER_ID` (comma-separated numeric IDs) validated in both env schemas; `lib/admin.ts` is the single authorization point — numeric IDs only, usernames and client-supplied roles are never trusted, no self-promotion path exists. Ready for future supervisors by extending the allowlist.

Admin auth API (`src/routes/admin.ts`):

- `POST /api/admin/auth` — verifies raw initData (HMAC + freshness via the shared `lib/telegram.ts`), checks the numeric ID against the owner allowlist, upserts the admin user (role never changes here), creates a session, returns only an `HttpOnly; SameSite=Strict` cookie (Secure forced in production). Raw token never appears in any response body; DB stores only its SHA-256 hash.
- `GET /api/admin/me` — resolves the cookie session; enforces expiry, revocation, role=admin, status=active.
- `POST /api/admin/logout` — server-side revocation + cookie clear (204, idempotent).
- Per-IP login rate limiting (5/15 min), CSRF origin allowlist on all admin mutations, explicit CORS origin allowlist (no wildcards, HTTPS required in production), `TRUST_PROXY` opt-in.

Bot worker (`src/bot/`):

- Separate long-polling process (`pnpm --filter @workspace/api-server run bot` / `bot:dev`), own env schema (`config/bot-env.ts`), token never logged (errors carry method/status/description only).
- `/start` → Mini App button for authorized numeric IDs; unauthorized users rejected. Bounded dedup of `update_id`, bounded exponential backoff (1s→60s), 409 = another poller → back off, webhook check before polling (existing webhook is never silently deleted), graceful SIGINT/SIGTERM shutdown.

Mini App frontend (`src/pages/admin/Admin.tsx`, route `/en/admin`, `/ar/admin`):

- Official Telegram Web Apps script; sends **raw** `Telegram.WebApp.initData` (never `initDataUnsafe`); verifies the server session first; loading / unauthorized / error states; authenticated shell with existing design system, theme toggle, AR/EN switch, RTL; honest "not implemented yet" module cards.

Environment & docs:

- API and bot worker validate separate env schemas; `.env.example` documents every variable (no secret values).

Tests (37 passing, dummy bot token + genuinely test-signed initData; production verifier unchanged):

- initData: valid owner / tampered / wrong token / expired / future / missing hash / malformed user / empty.
- Auth flow: owner login → session; cookie security attributes; `/me` with and without cookie; invalid signature; modified payload; expired/future auth_date; malformed user; valid-but-unauthorized user; username spoofing rejected.
- Sessions: expired rejected, revoked rejected, logout revokes + clears cookie.
- Security: rate limit 429, CSRF origin rejection, CORS never allows unlisted origins.
- Bot handler: authorized button, unauthorized rejection, missing `from`, duplicate updates once, ignored non-commands, bounded dedup memory.

Verified locally: full `pnpm test` (37/37), `pnpm build` (secret scan 244 files → typecheck → 3 builds), PGlite in-memory DB runs the real generated migrations — no external services, production data never touched.

**Staging status (2026-12-10):** bot worker verified against the real bot API, `Secure` cookie attribute verified over HTTPS, session flow verified with curl cookie replay. **Still open:** end-to-end initData from a real Mini App open (needs one device tap), webhook interaction.

### M2 hardening (pre-M3 pre-flight)

- **Single poller guarantee:** `src/bot/lock.ts` — the long-polling worker acquires a session-level PostgreSQL advisory lock (`pg_try_advisory_lock`, key `0x53415152`) on one dedicated connection for the process lifetime; a second worker fails to acquire and exits, and Postgres frees the lock automatically if a process dies. Tested via a structural `LockClient` fake (acquire / refuse / failover / key).
- **Distinct supervisor permissions:** `lib/admin.ts` now resolves `AdminRole` (`owner` | `supervisor`) with an explicit server-side permission matrix (`courses:read/write` for both; `courses:publish/archive` owner-only). `TELEGRAM_SUPERVISOR_ID` is a separate env var in both env schemas; `lib/guard.ts` provides the shared `getAuthedAdmin` / `requirePermission` / `csrfGuard` used by every admin route. Unit tests assert supervisors get a strictly smaller permission set — allowlist membership alone grants nothing.

### Milestone 3 — Course Content Management

Database (`lib/db`):

- New normalized schema `lib/db/src/schema/courses.ts`: `courses`, `course_translations` (AR/EN independent, unique per locale), `course_sections`, `lessons` (+ `video_key`/`video_status` honest placeholders for M4), `lesson_attachments`, `quizzes`, `quiz_questions` (unique position), `quiz_options` (`is_correct`), `assignments`, `course_status`/`lesson_type`/`video_status` enums, FKs, indexes, relational definitions. Prices are integer minor units (EGP piastres) — never floats.
- Migration: `lib/db/drizzle/0002_odd_spencer_smythe.sql` (11 tables total with users/sessions).

Admin API (`src/routes/admin-courses.ts`, all Zod-validated + `requirePermission`-guarded + CSRF-guarded):

- Courses: `GET/POST /api/admin/courses`, `GET/PATCH /api/admin/courses/:id` (slug immutable, unique → 409).
- Status lifecycle: `POST …/publish` (draft→published, blocked with a `blockers` list unless AR+EN titles, ≥1 section, ≥1 lesson exist), `…/unpublish`, `…/archive`, `…/unarchive` — invalid transitions → 409.
- Sections: create / rename / delete (cascades) / `POST …/sections/reorder` (id set verified **inside** the transaction → rollback on mismatch).
- Lessons: create / edit / delete / `…/lessons/reorder` (same transactional verification), types video/text/quiz/assignment.
- Attachments: add / delete (http(s) URLs only).
- Quizzes: `PUT …/lessons/:id/quiz` — full replace in one transaction; each question needs ≥2 options and ≥1 correct option; passing score 0–100; points ≥1.
- Assignments: `PUT …/lessons/:id/assignment` (upsert), delete.
- Cross-course access: a lesson/attachment/quiz of another course always 404s (membership checked before any write).

Public read API (`src/routes/courses.ts`):

- `GET /api/courses` + `GET /api/courses/:slug` — **published rows only**; drafts/archived return the same 404 as missing (no existence leak). Read-only; no enrollment/payment granting in M3.

Mini App UI (`src/pages/admin/`, routes `/en/admin/courses`, `/en/admin/courses/:id` + AR):

- `adminAuth.ts` (shared session hook + `adminApi` fetch with cookie/Origin), `AdminShell.tsx` (auth states + header), `Admin.tsx` dashboard now links to the real course module.
- `AdminCourses.tsx`: list with search + status filter, status badges, EGP price display, create form (slug, AR+EN titles, price, thumbnail URL — honest workflow: URL now, direct upload with M4 storage).
- `AdminCourseEditor.tsx`: AR/EN metadata editing, price, thumbnail, section add/rename/delete/reorder, lesson add/edit/delete/reorder with types, attachments, MCQ quiz editor (questions, options, correct answers, points, passing score), assignment editor (instructions, max score), draft save, read-only preview, publish/unpublish/archive — visibility buttons shown only to owners (server still enforces).
- Full AR/EN i18n for every new string, RTL/LTR honored, existing design system only.

M2 hardening + M3 tests: **60/60 passing** (`pnpm test`), covering creation/editing, duplicate slug, invalid payloads, AR/EN independence, integer pricing, section/lesson ordering + rollback, quiz validation (rejected save leaves the old quiz intact), assignment upsert, draft/published/archived lifecycle, public invisibility of drafts and archived, unauthenticated 401s, supervisor permission boundary (write OK, publish/archive 403), CSRF origin rejection, cross-course 404s.

Verified locally: full `pnpm test` (60/60), `pnpm build` (secret scan → typecheck → 3 builds green).

### Milestone 4 — Cloudflare R2 Video Infrastructure

Public course pages (`artifacts/saqr-portfolio`):

- `Courses.tsx` / `CourseDetail.tsx` replaced the ComingSoon stubs: real catalog + detail from `GET /api/courses(/:slug)`, published-only (drafts/archived/missing = the same 404), AR/EN titles/descriptions, EGP price (integer minor units), section/lesson outline with durations, loading/error/empty states.
- Honest purchase notice on every detail page: purchasing unavailable until M5 — no fake checkout anywhere.

Storage layer (`src/lib/storage.ts`):

- S3-compatible `Storage` interface + `R2Storage` (aws-sdk v3 + presigner). Private bucket, separate prefixes `originals/`, `processed/`, `thumbnails/`, `attachments/` — credentials server-side only, never in the frontend, bucket never public.
- Randomized object keys (`crypto.randomUUID()`), upload validation (mp4/webm/mov + matching MIME + 4 GiB cap), 8 MiB parts, 15-min presigned part URLs, 24 h session TTL, `setStorageForTest()` injection for tests.

Direct browser→R2 uploads (`src/routes/admin-uploads.ts`):

- `POST /api/admin/lessons/:id/video/uploads` (initiate) → `POST /api/admin/uploads/:id/parts/:n` (presign, owner-only) → `POST /api/admin/uploads/:id/complete` (storage commit, then one transaction: session + lesson + job enqueue via `onConflictDoNothing`) → `POST /api/admin/uploads/:id/cancel` (abort + revert). File bytes never transit Express.
- Ownership enforced per session (`createdBy`), duplicate parts rejected, expired sessions → 410, abandoned multipart sweep (`sweepExpiredUploads`), one live session per lesson, replacement of a `ready` video keeps the old cut playable until the new one processes.

Queue + FFmpeg worker (`src/lib/queue.ts`, `src/lib/process-video.ts`, `src/worker/video-worker.ts`):

- PostgreSQL-backed job queue (`video_jobs`): `FOR UPDATE SKIP LOCKED` claim, 30-min stale lease, attempts/maxAttempts=3, partial unique index = one active job per lesson, retry → requeue, exhaustion → lesson `failed` + sanitized error (token-shaped strings redacted, 500-char cap).
- Separate worker process (`pnpm --filter @workspace/api-server run video`): own env schema (`config/video-env.ts`), advisory lock `0x53415156` (single instance → **one encode at a time** on the 2-vCPU KVM2), graceful SIGINT/SIGTERM, periodic expiry sweep. Original streams R2→temp→encode→R2; temp dir removed on success **and** failure.
- Pipeline: ffprobe validation (video stream + duration), adaptive HLS renditions ≤3 heights **without upscaling**, `-threads 2 -preset veryfast`, hls_time 4, per-rendition validation (EXTINF + non-empty segment), ≤720p thumbnail, local master playlist with relative URLs only, then upload to R2.

Playback access control (`src/lib/playback.ts`, `src/routes/playback.ts`):

- Short-lived (600 s) HMAC-SHA256-signed tokens bound to lesson+course+user, timing-safe verify; issuance re-checks identity, course published, video ready — free published courses for students, **paid courses denied until M5 enrollment** (documented shortcut), admins may preview.
- Serve-time re-verification (token + lesson↔course + published + ready), path regex blocks traversal, assets served only from `processed/{lessonId}/`, no token/credential logging. `shortcut:`: Express fallback until a Cloudflare Worker with an R2 binding is deployable (edge credentials missing).

Mini App upload UI (`src/pages/admin/LessonVideoUpload.tsx`):

- Per-lesson video panel inside the existing course editor: file select → multipart XHR PUT straight to storage with per-part progress (single `File.slice` in memory, safe for multi-GB files), cancel (aborts XHR + server session), processing poll (`uploaded/processing` → 25 s…2.5 s interval), retry after failure, thumbnail + qualities + dimensions when ready. "Ready" is only ever shown from server state after the pipeline succeeds.

Schema/migration: `lib/db/src/schema/video.ts` (`video_uploads`, `video_jobs`), `lessons` gained `manifest_key`, `video_thumbnail_key`, `video_width/height`, `video_resolutions integer[]`, `video_processed_at`, `video_error`; `video_status` = none/uploading/uploaded/processing/ready/failed. Migration `lib/db/drizzle/0003_mysterious_maelstrom.sql`.

Tests: **93/93 passing** — upload authorization/ownership, invalid type/mime/size, multipart lifecycle, duplicate parts, cancel, expiry sweep, replacement safety, status endpoint leakage, queue duplicate/retry/failure/atomic complete, token round-trip/expiry/tamper, free-vs-paid, cross-course rejection, unpublished 404, traversal, public API metadata leakage, rendition no-upscale rule, and a **real FFmpeg run** (generated `testsrc2` MP4 → HLS + thumbnail + temp cleanup; corrupt input fails cleanly).

Docs: `.env.example` gains `R2_*`, `PLAYBACK_SIGNING_SECRET`, `FFMPEG_PATH`/`FFPROBE_PATH`, `VIDEO_*` (no secret values); `docs/cloudflare-r2-setup.md` = exact Cloudflare steps (bucket, token, CORS, env, verification checklist, local-vs-live test matrix).

Verified locally: full `pnpm test` (93/93), `pnpm build` (secret scan → typecheck → builds incl. `dist/worker/video-worker.mjs` green).

**Not verified live (external blockers):** real Cloudflare R2 account (no credentials in this environment — presign/CORS/multipart against Cloudflare untested), Cloudflare Worker edge playback auth.

### Milestone 5 — Authentication, Payments & Enrollment (2026-12-07)

**Playback security (M4 hardening, implemented first):** the asset route reads the authenticated session cookie, validates it server-side (exists/active/unexpired/unrevoked), resolves the user and compares it to the token's `payload.u` — a signed token alone is never authorization. Enrollment is re-checked at token issuance AND on every serve; refunded/revoked enrollment rejects subsequent requests immediately. Admin preview is re-verified server-side, not a blanket bypass. Covered by tests F1–F7 hitting the actual protected route.

**Student auth** (`routes/auth.ts`): email register/verify/login/logout/password reset; scrypt passwords; sessions stored as SHA-256 hashes; raw verification/reset tokens hashed at rest (single-use, TTL 24 h / 1 h); enumeration-safe answers (register/forgot/resend always 202); rate limits per IP and per email; separate `saqr_student` cookie (path `/api`, SameSite=Strict). Emails go through Resend (`noreply@saqr7.tech`) with idempotent dedupe keys.

**Financial schema** (`lib/db/src/schema/finance.ts`, migration `0004`): orders, order_items, payment_attempts, payment_transactions, manual_payments, enrollments, coupons, coupon_usage, refund_requests, refund_transactions, webhook_events, financial_audit_events, payment_instructions, notifications. EGP integer piastres everywhere; immutable price snapshots on order items; unique open enrollment; all state transitions transactional.

**Checkout** (`routes/checkout.ts` + `lib/finance.ts`): server owns every number — course price read inside the order transaction, coupons re-quoted with `FOR UPDATE` (concurrency-safe), client-sent totals ignored. Open order for the same (user, course) is reused idempotently and re-quoted. States: awaiting_payment → processing → awaiting_manual_verification / paid / failed / expired / cancelled. `markOrderPaid` is the single paid path (webhook or owner-approved manual), idempotent, creates the enrollment atomically. Lifetime enrollment only after verified full payment.

**XPay** (`lib/xpay.ts`): hosted checkout sessions per official docs (`POST /checkout/sessions`, `priceData` line items, EGP only, redirect back to the order page), refund API (`POST /refunds`) where SUCCEEDED alone marks money returned. Server-side keys only; honest 503 + manual-payment fallback when unconfigured — no fake payment page. Adapter built from published contract; injectable transport for tests with dummy credentials.

**Webhook** (`routes/webhook.ts`): raw-body HMAC-SHA256 over `${t}.${rawBody}` from `XPay-Signature: t=..,v1=..`, ±300 s replay window, constant-time compare, JSON parsed only after verification, event-id dedupe (duplicate → `{duplicate:true}`), idempotent fulfillment, 400 on bad signature, 503 if secret unset, 500 + `failed` status on fulfillment error so XPay retries.

**Manual wallet/InstaPay**: evidence validated before storage (JPEG/PNG/WebP magic bytes, 1 KB–5 MB, canonical base64 round-trip), server-generated key under private `payment-proofs/`, owner gets a temporary signed read URL (5 min) in the Mini App. A receipt is NEVER proof — approval requires the owner to verify the transfer independently; explicit `confirm: <id>` on every money-moving action.

**Coupons**: percentage discounts, active window, max uses, per-user limit, course scoping; usage rows created inside the order transaction (no double-spend under concurrency).

**Refunds**: student request (14-day window) → under review → approved/rejected → XPay execution or owner-confirmed external transfer → enrollment revoked immediately on completion. Every step audited (`financial_audit_events`) and notified idempotently (Resend + Telegram).

**Frontend**: real Login / Register / ForgotPassword / ResetPassword / VerifyEmail pages (token links survive the locale redirect), `/checkout/:slugOrOrderId` (server-quoted summary, coupon, XPay redirect, manual upload with base64 receipt, status polling, refund request), student dashboard with own orders, CourseDetail "Buy now" button, navbar sign-in, Telegram Mini App finance console (`/admin/finance`: overview, manual review with evidence, refunds, coupons, audit log — owner-only, two-tap confirmation), AR/EN strings for all of it.

**Tests: 123/123 passing** (100 pre-existing incl. Section-3 playback suite + 23 new in `src/routes/m5.test.ts` covering auth lifecycle, enumeration safety, rate limits, server-side totals, forged payloads, coupon concurrency, webhook signature/replay/dedupe, enrollment→playback→refund revocation, manual evidence validation, owner-only finance guards). Typecheck, production build and secret scan green.

**Evidence level: locally implemented + locally tested.** NOT sandbox-tested (no XPay credentials), NOT merchant-approved, NOT live-tested. No production payment readiness is claimed.

### Milestone 6 — Live Training (2026-12-07)

**Core design:** a live program IS a `courses` row with `kind='live'` (new enum + `capacity`, `registrationOpensAt`, `registrationClosesAt` in migration `0005_live_training`), so it rides the entire M5 money pipeline unchanged — price, coupons, checkout, webhook, manual approval, refunds; a confirmed enrollment IS the seat. Regular catalogs (`/api/courses`) filter `kind='course'`, the new `/api/live` catalog filters `kind='live'`; cross-detail lookups 404 honestly.

**Seats:** capacity counts active enrollments + OPEN orders (`awaiting_payment`/`processing`/`awaiting_manual_verification` — a checkout holds its seat until expiry). Seat state (registered/held/full/open) is COMPUTED on every read — no stored flag that could go stale; mutations serialize through a `FOR UPDATE` lock on the program row. Registration windows enforced server-side on both the free path and checkout creation.

**Free vs paid:** free programs confirm a seat directly (transactional insert + audit, idempotent `already_registered`); paid programs return `payment_required` from the register endpoint and go through `/api/checkout/session` — payment turns the held seat into a confirmed enrollment.

**Scheduling + Google Meet:** separate `live_sessions` table (title/description/startsAt/endsAt/position), admin-managed per program (CRUD under `courses:write`). Meet and recording URLs are admin-provided (no Google API credentials exist yet — noted as a manual step until they do) and are returned ONLY to actively enrolled students; everyone else gets `null`. Publishing a live program requires AR + EN titles and ≥1 session.

**Notifications:** registration confirmation email (dedupe `live-registration:<enrollmentId>`) + owner Telegram notice with remaining seats; 30-minute session reminder emails with dedupe `live-reminder:<session>:<student>` dispatched by an in-process 60 s timer (`shortcut:` comment: dedicated scheduler only if ever multi-node — dedupe already makes that safe). Emails fall back to `en` (users table has no locale column).

**Frontend:** real `/live-training` list (seats, price, next session, full/closed badges), `/live-training/:slug` detail (schedule, register/buy CTA with full/closed/window states, Meet + recording buttons only when enrolled), dashboard live-registrations section, Mini App course editor gains live settings (capacity/window), session manager and confirmed-seat list with owner-only two-tap revocation, course create form gains a Course/Live type selector, AR/EN strings throughout.

**Tests: 132/132 passing** (9 new in `src/routes/m6.test.ts`: catalog separation + honest 404s, free registration idempotency + `/mine`, capacity auto-closure, window gating on free AND paid paths, Meet/recording visibility, OPEN order holding the last seat → webhook payment confirming it, admin program create/publish-with-blocker/sessions CRUD, owner-only seat revocation freeing the seat, reminder dedupe). Typecheck, production build and secret scan (309 files) green. Also fixed a pre-existing flaky tampered-hash test in `passwords.test.ts`.

**Evidence level: locally implemented + locally tested.** NOT sandbox-tested, NOT live-tested. Google Meet/Calendar remain manual (admin-pasted links) until credentials are provided.

### Milestone 7 — Consultations & Booking (2026-12-08)

**Core design:** three new tables in migration `0006_consultations` — `consultation_types` (AR/EN titles + descriptions, `durationMinutes` 15–480, `priceMinor`, `depositMinor ≤ price`, `cancellationHours` 0–720, draft/published), `consultation_slots` (`typeId` + `startsAt`, open/blocked, unique per type+time) and `consultation_bookings` (policy snapshots copied from the type at booking time, `dueNowMinor + balanceMinor = priceMinor` CHECK, status `pending_payment → confirmed → completed | cancelled | no_show`).

**Orders XOR:** `orders.courseId`/`courseSlug` became nullable and a new `consultationBookingId` FK was added with a `orders_target_xor` CHECK — exactly one target per order. Booking orders carry NO `order_items` (that table stays course-only); the snapshotted consultation titles live in `courseTitleAr/En` so the existing checkout, refund and notification flows work unchanged.

**Money rule:** `dueNow = deposit > 0 ? deposit : price`; `balance = price − dueNow`. `dueNow = 0` confirms the booking immediately with no order at all. Otherwise `createBookingOrder(Tx)` creates a 60-minute OPEN order (reuses an OPEN order of the same amount, voids and recreates on a different amount; no coupons). Payment rides the M5 pipeline: webhook/manual approval → `markOrderPaid` → deposit confirms the booking, a balance-shaped order sets `balancePaidAt`. A stale deposit order can never settle the balance (amount must equal `balanceMinor`), a cancelled/no-show booking is never resurrected, and consultation payments never create an enrollment.

**Slot occupancy is COMPUTED** from live bookings — confirmed always holds, pending holds only while an OPEN order backs it — so a stale pending booking cannot permanently block a slot (the partial unique index was deliberately dropped for this reason). Every writer takes a `FOR UPDATE` lock on the slot row first, so two concurrent bookings of the same slot serialize and the loser gets an honest `slot_taken`.

**Cancellation:** students cancel free until `startsAt − cancellationHours` (snapshot), the owner may cancel any booking that has not started; both void the OPEN order in the same transaction so a late checkout can't resurrect it. Paid deposit/balance orders are returned as `refundableOrderIds` and refund through the existing M5 refund flow (the enrollment revocation is now guarded by `order.courseId`, so booking refunds are a safe no-op there). Owner-only transitions: confirm (comp/offline — voids the pending checkout), complete (session delivered → balance becomes payable), no-show (deposit forfeited, checkout voided).

**Notifications:** booking confirmation (student email + owner Telegram), 24-hour reminder with dedupe `booking-reminder:<id>`, cancellation notice — all dispatched by the same in-process 60 s timer as live-session reminders. Payment emails now branch on `order.consultationBookingId` (a booking payment is never described as "lifetime access").

**Google Calendar:** `calendarEventId` column exists and `maybeCreateCalendarEvent` is an honest no-op until `GOOGLE_CALENDAR_ID` / `GOOGLE_SERVICE_ACCOUNT_KEY` are provided — nothing is faked.

**Telegram schedule management:** the bot handler now dispatches authorized admin commands (`/schedule`, `/bookings`, `/cancel|/complete|/noshow <8-char-id>`) through an injected callback; unauthorized senders get silence (no existence leak). Slot creation stays in the Mini App (forms beat typing ISO timestamps in chat); all command mutations go through the same lib functions as the admin API.

**Frontend:** real `/consultations` catalog (price, duration, deposit, live slot count, cancellation note), `/consultations/:slug` detail with slot picker → XPay redirect (503 `xpay_not_configured` falls back to the manual-payment checkout page), dashboard consultations section (status, balance, pay-balance, cancel, refund link), Mini App `AdminConsultations` (types CRUD + publish, slot open/block/unblock/delete, booking lifecycle with owner-only actions), admin dashboard card, AR/EN strings throughout.

**Tests: 147/147 passing** (15 new in `src/routes/m7.test.ts`: catalog visibility + availability, past/blocked slot hiding, free booking occupying the slot + `/mine`, deposit booking shaped as a booking order → webhook confirmation with no enrollment, stale deposit order never settling the balance, balance settlement + `nothing_due`, cancellation window before/after, owner cancellation returning refundable orders, admin type/slot lifecycle incl. duplicate slot and delete guards, supervisor vs owner permissions, reminder dedupe, Telegram commands against real state, handler delegation). Typecheck, production build and secret scan green.

**Evidence level: locally implemented + locally tested.** NOT sandbox-tested (no XPay credentials), NOT live-tested. Google Calendar is a no-op until credentials are provided; booking payments have never moved real money.

### Milestone 8 — Student Dashboard (2026-12-08)

**Core design:** migration `0007_student_dashboard` adds `lesson_progress` (unique per user+lesson, denormalized `courseId`, monotonic percent, completed at ≥90% of runtime) and `support_tickets` / `support_messages` (student ↔ admin thread, status `open → answered | closed`). Everything else is assembled from the existing M5/M6/M7 tables — no duplicated money or enrollment state.

**Dashboard API** (`/api/dashboard/*`, session-scoped):
- `GET /courses` — active enrollments (`status='active'` AND not revoked) with lesson totals, completed count, percent and the last watched lesson as the resume point.
- `POST /progress` — the player reports its position; the enrollment is re-checked exactly like playback authorization, percent is clamped 0–100 and only ever moves forward (rewatching never un-completes), completion at ≥90% of duration; rate-limited 240/min per IP.
- `GET /learn/:slug` — the learner view: sections with lesson bodies, `hasVideo` (true only when the HLS manifest exists), attachments and per-lesson progress. Paid courses require an active enrollment and answer 404 otherwise (no existence leak); lesson bodies are never part of the public outline.
- `GET /invoices` + `GET /invoices/:orderId` — paid orders only, stable `INV-<order-id>` number, line items (snapshot fallback for booking orders which have no `order_items`), discount + coupon, total, and the real payment reference (null when no payment row exists — never invented). A foreign or unpaid order is indistinguishable from a missing one.
- `GET /files` — lesson attachments from enrolled courses only.

**Account:** `PATCH /api/auth/me` (display name) and `POST /api/auth/password` — the current password is required, and every OTHER session is revoked while the current one survives.

**Support:** students get `/api/support/tickets` (create with first message, thread read, reply; a student reply reopens the ticket, `closed` rejects with 409) plus an owner Telegram alert per new ticket. Admins get `/api/admin/support` behind a new `support:write` permission granted to BOTH owner and supervisor: list with student identity, thread, answer (emails the student, deduped per message) and close. A foreign ticket 404s for both sides; students have no admin session at all.

**Frontend:** the dashboard now shows My courses (progress bar, Continue → `/learn/:slug?lesson=…`), live registrations, consultations, orders, invoices with inline detail, files, the support inbox and account settings (name + password with an honest "signed out everywhere else" note). New `/learn/:slug` lesson player streams video through the M4 playback token using hls.js (Safari plays HLS natively), refreshes the token once on a fatal stream error, and reports position at most every 10 s plus immediately on pause/ended. Mini App gained the `AdminSupport` page and an admin dashboard card.

**Tests: 159/159 passing** (12 new in `src/routes/m8.test.ts`: enrollment-scoped course list, gated + monotonic progress with resume point, revoked access disappearing from list and progress, learner-view gating + bodies + video readiness, invoice list/detail scoping, files scoping, profile rename without any credential material, password change revoking other sessions, ticket lifecycle with owner alert + admin reply email + reopen, supervisor answering, closed tickets rejecting replies on both sides). Typecheck, production build and secret scan green.

**Evidence level: locally implemented + locally tested.** NOT sandbox-tested, NOT live-tested. Email/Telegram notification rows are written but actual delivery still needs Resend/Telegram credentials; the video player has never streamed a real R2 asset (needs the M4 bucket).

### Milestone 9 — Website Content (2026-12-08)

**Core design:** migration `0008_content` adds `posts`, `announcements`, `testimonials` and `projects` — all with bilingual `ar`/`en` columns and a `draft → published` status. The ONLY write path is the Telegram CMS (`/blog`, `/project`, `/testim`, `/announce` commands, reachable solely by authorized admins through the existing M2 command handler); the site reads published rows only, and a draft is indistinguishable from a missing page (same 404).

**Telegram CMS commands:**
- `/blog list|new <slug>|title|excerpt|body <slug> ar|en <text>|pub|unpub <slug>` — publishing requires BOTH an Arabic and an English title and body, so a half-translated article can never go live. Slug format validated, duplicates refused.
- `/project list|new <slug>|title|desc <slug> ar|en <text>|url <slug> <url>|tech <slug> <a,b,c>|pub|unpub <slug>` — same bilingual gate for publishing; URL must be http(s) or `-` to clear.
- `/testim list|add <name> | <role> | <en quote> | <ar quote>|pub|unpub <id>` — testimonials are added as drafts and published only after owner review; at least one quote language is required. This REPLACED the previous hardcoded testimonials (fictional people) with real quotes the owner supplies.
- `/announce <ar> // <en>` — exactly one active banner at a time (older ones deactivated in the same command); `/announce off` clears it.

**Public API** (`routes/content.ts`, published-only): `GET /api/blog` (list, no bodies), `GET /api/blog/:slug` (detail), `GET /api/announcements` (active banner or null), `GET /api/testimonials`, `GET /api/projects`. `POST /api/contact` was ported from the Vercel serverless function into Express (`routes/contact.ts`): Zod-validated, 5/min per IP rate limit, CSRF origin check, message forwarded to the owner's Telegram chat — answers honest 503 `service_not_configured` when the chat id/token are absent (never fake success).

**Frontend:** `ComingSoon` component deleted — no agreed feature is a placeholder anymore. Real pages: `/blog` + `/blog/:slug` (list/detail), `/projects` (cards with tech badges + external links), Testimonials section now loads real CMS rows (honest empty state while none exist), Privacy/Terms/Refunds policies written in AR+EN describing what the platform actually enforces (14-day refund window, XPay vs manual-transfer refund paths, lifetime access, cancellation windows) via a shared `LegalPage` layout, footer legal links, homepage announcement banner (dismissible per announcement id). Services page keeps its existing real copy (static, owner-authored — no CMS needed).

**Tests: 165/165 passing** (6 new in `src/routes/m9.test.ts`: blog draft-invisibility → CMS create/edit/bilingual publish/unpublish cycle with detail 404s, announcement single-active-banner + off, testimonial draft→publish review flow, project bilingual gate + URL validation + tech tags, contact validation/rate-limit/CSRF/honest-503, and a final assertion that all writes landed as real rows with honest statuses). Typecheck, production build and secret scan green.

**Evidence level: locally tested + staging-live.** Contact form verified over staging HTTPS (200, message delivered to owner Telegram). CMS commands still need one real owner chat session against `saqr_mange_bot` on staging.



- [x] M0: secret removed, scanning + env validation, typecheck + build, committed
- [x] M1: routing structure, design system, themes, bilingual routing + RTL, DB foundation, backend structure, auth pieces, Telegram initData helper, tests
- [x] M2: admin identity, auth endpoints, session management, protected admin shell, bot worker, tests, no bypass/backdoor
- [x] M2 hardening: single-poller advisory lock, distinct server-side supervisor permissions
- [x] M3: course schema + migration, admin CRUD API, publish lifecycle, public read API (published only), Mini App course management UI, 60 tests
- [x] M4: R2 direct uploads + multipart, FFmpeg/HLS worker (single-job), playback tokens, public course pages, admin upload UI, 93 tests
- [x] M5: playback session↔token binding (Section 3), student auth, financial schema + migration, checkout/coupons/manual/refunds, XPay adapter + webhook security, owner-only finance console, 123 tests
- [x] M6: live programs (kind=live), computed seat capacity + registration windows, free + paid registration through the M5 pipeline, session schedule CRUD, enrollment-gated Meet/recording links, reminders, Mini App live settings + seat revocation, 132 tests
- [x] M7: consultation types/slots/bookings (migration 0006), booking orders through the M5 pipeline (deposit + balance), computed slot occupancy with row locks, cancellation windows, owner-only lifecycle, Telegram schedule commands, 147 tests
- [x] M8: lesson progress + support schema (migration 0007), dashboard API (courses/progress/learn/invoices/files), account name + password with session revocation, support inbox with owner/supervisor replies, lesson player over M4 playback tokens (hls.js), 159 tests
- [x] M9: content schema (migration 0008), Telegram CMS (/blog /project /testim /announce with bilingual publish gates), public content API, contact endpoint in Express, real blog/projects/testimonials/legal pages + announcement banner, ComingSoon removed, 165 tests
- [ ] M5: XPay sandbox test + merchant approval — **blocked on owner** (sandbox keys, then merchant onboarding; wallet settlement must be confirmed before any live payment)
- [ ] M5: Resend live delivery — API key is wired into staging and sends are **accepted by Resend** (`notifications.status=sent`); inbox receipt + verified `saqr7.tech` sending domain still to be confirmed by the owner in the Resend dashboard
- [ ] M5: R2 payment proofs live — **blocked on owner** (same R2 token as M4, see `docs/cloudflare-r2-setup.md`)
- [x] M1/M2: staging deployment — deployed on Hostinger KVM 2 (`76.13.7.204`), HTTPS via Let's Encrypt for `www.saqr7.tech` + `saqr7.tech`, systemd services `saqr-api`/`saqr-bot` (+ `saqr-backup.timer`), nginx vhost, real PostgreSQL, DNS pointed at the VPS by the owner
- [ ] M2: live validation against a real Telegram Mini App on HTTPS (DNS + HTTPS now live — needs one real device open of `saqr_mange_bot` → `/admin`)
- [ ] M4: live R2 verification — **blocked on owner** (Cloudflare bucket + API token; see `docs/cloudflare-r2-setup.md`)

## Staging deployment (2026-12-10) — evidence

Server: Hostinger KVM 2 (`76.13.7.204`, Ubuntu, shared with the owner's other pre-existing services which were left untouched). Deployed from `git archive HEAD` (no `.git` on the server — updates are re-uploaded from local; shortcut: switch to a git-pull deploy when a CI/CD remote exists). Code tree `/home/saqr/saqr`, env `/etc/saqr.env` (root:saqr, 640 — secrets never committed), app runs as systemd services `saqr-api` (127.0.0.1:3100), `saqr-bot`, `saqr-video` (disabled until R2), nginx vhost `/etc/nginx/sites-available/saqr7`.

Verified over real HTTPS on 2026-12-10 (evidence = live server responses, not local tests):

- **HTTPS**: Let's Encrypt cert for `www.saqr7.tech` + `saqr7.tech` with auto-renewal; root/admin/blog 200; HTTP→HTTPS 301; `/api/healthz` 200 over TLS.
- **Database**: 38 tables migrated on real PostgreSQL via `pnpm --filter @workspace/api-server migrate`.
- **Auth**: register 202 → login 200 with `Secure; HttpOnly; SameSite=Strict` cookie → `/api/auth/me` 200 → dashboard gate answers the designed `403 email_not_verified`. Origin guard rejects non-browser POSTs (403 `origin_not_allowed`).
- **Telegram**: bot identity verified live (`botId 9164262508`, `saqr_mange_bot`); contact form POST → 200 with Telegram sendMessage round-trip (owner received the message).
- **Email**: `RESEND_API_KEY` stored in `/etc/saqr.env` only; verification-email send accepted (`notifications.status=sent`; the earlier `resend_not_configured` row is from pre-key local testing). Inbox delivery not independently verifiable with a send-only API key — owner to confirm receipt in the Resend dashboard.
- **Backups**: `saqr-backup.timer` daily 03:17 UTC `pg_dump` → `/var/backups/saqr` (14-day retention, same-host disk only — shortcut: add off-server copy when cloud storage credentials arrive). Restore verified once: dump re-imported into a scratch DB, 38 tables, then dropped.
- **Pre-existing services** (`barqh`, `trafficshield`, `tradesol`, `ghostsend`) checked still active after every change.

## Redesign batch (2026-12-11) — shipped

Executed in the directive order INSTALL SKILLS → FIX TELEGRAM → REDESIGN ADMIN → REDESIGN WEBSITE → SEO/GEO → TEST → DEPLOY → DELIVER:

- **Skills installed** (project-level `.agents/skills/`, `npx skills add -a opencode`): frontend-design, ux-audit, cro, web-design-guidelines, seo-master, ai-search-visibility, telegram-webapps — all 7 verified, and applied to this work (frontend-design → design system; telegram-webapps → launch fix + menu; seo-master → head tags/prerender; ux-audit → live audit + fixes; cro → conversion analysis; web-design-guidelines → a11y/nits pass; ai-search-visibility → llms.txt/agent readiness).
- **Telegram launch fix** (`78a00e6`): `launchData.ts` captures `tgWebAppData` before React mounts, strips it from the URL, persists to sessionStorage; `adminAuth.ts` reads SDK → captured → URL; LanguageGate preserves query+hash across the locale redirect. 16 new tests. *Real-device confirmation still pending — do not treat as verified until the owner's launch authenticates.*
- **Bot redesign** (`78a00e6`): persistent 4×2 quick-action keyboard with real web_app deep-links, text commands, `setMyCommands` en+ar (verified live via `getMyCommands` for default/en/ar), `/help`. Menu-button (`setChatMenuButton` web_app) set calls return `ok:true` but read back as default — blocked on Telegram API behavior, needs owner visual check.
- **Website redesign** (`8b03f4e`, `d341774`): Space Grotesk + IBM Plex Sans/Arabic/Mono, warm-paper light / deep-navy dark, gold primary, 6px radius; two-journey navbar + column footer; new homepage (hero, dual CTAs, journeys, live data with honest empty states); editorial `SimplePage` system (kicker + display + rule + lede) across 20+ routes; course purchase journey (schema + migration 0009 `course_translations` audience/outcomes/requirements/materials + admin editor + public render + round-trip test).
- **Admin Mini App redesign** (`8b1aaa0`): section nav chips, overview with real pending-action data, Students roster, Content CMS screen (posts/projects/testimonials/banner) behind shared `lib/content-admin.ts` gates, `content:read/write/publish` (publish owner-only), new tests.
- **SEO/GEO/AI-search** (`815944a`, `299beff`, `391975c`): per-route `useSeo` head tags (title budget + brand suffix, description, canonical, AR/EN hreflang + x-default, robots, OG/Twitter) with trailing-slash URLs matching nginx; robots.txt with explicit AI-crawler allows; sitemap (26+ URLs incl. root x-default); Course/Article JSON-LD from real data only; `scripts/prerender.mjs` renders 27 routes (both locales + root) to static HTML with local Chrome, extends sitemap; `llms.txt`; nginx soft-404 fix (unknown paths → real 404, known SPA surfaces → shell) — all verified by raw HTTP (200/404, titles, canonical, hreflang, root 345 words no-JS).
- **Audits + fixes** (`391975c`, `0ff2110`): ux-audit quick pass (`ux-audit-quick-2026-12-11.md`) → removed dead Vercel Analytics script, fixed duplicate `<h1>`/lede on Blog/Projects/BlogDetail/LegalPage, light-theme `--primary` 36%→31% for WCAG AA (4.63:1 text, 4.82:1 fill), `.u-label` inherits, skip-link + `id="main"`; CRO pass (`cro-analysis-2026-12-11.md`) → empty-catalog dead-end fixed with "Book a consultation instead" fallback CTA; web-design-guidelines pass → ellipsis nits, tap-highlight/`touch-action`, image dimensions, `transition-all`→`transition-colors`.
- **Tests**: 182 api-server + 6 launchData = **188 pass, 0 fail**; typecheck green; `pnpm run build` green (secrets:scan → typecheck → 3 builds).

## Next milestone

**External-service integration** — staging is live; the remaining work is credential-bound: XPay sandbox keys → first sandbox checkout, R2 token → enable `saqr-video` + payment-proof uploads, Google API credentials → Meet/Calendar links, Resend domain verification → confirm inbox delivery, then one real-device Mini App open. Then the final delivery report.

## Technical blockers

- Live R2 requires owner-provisioned Cloudflare bucket + API token (everything independent of credentials is implemented and tested locally; `saqr-video` stays disabled until then).
- XPay sandbox/merchant approval — checkout answers honest 503 `xpay_not_configured`; no live payments.
- Cloudflare Worker edge playback auth requires Cloudflare account access (Express playback route is the tested local/dev fallback).
- Google Meet/Calendar credentials — links are admin-pasted until then (no-op calendar by design).
- **Bot menu-button (`setChatMenuButton` web_app)**: set calls return `ok:true` but `getChatMenuButton` reads back the default `commands`/`default` type; explicit `type:"web_app"` payloads rejected (`can't find field "text"`). Commands registration IS verified working. Abandoned after 2 attempts — needs a visual check in the owner's Telegram client; if the button doesn't appear, the 4×2 keyboard + commands still deliver every action.
- **Real-device Telegram Mini App auth**: fix is deployed but unproven — must not be claimed resolved until a real Telegram launch (Desktop + Android) authenticates.
- **Search Console / Bing Webmaster**: verification token is an owner-pending credential — no index monitoring claims made until connected.

## Latest commits

- `b028571` Milestone 0: remove exposed Telegram token, server-side contact endpoint, secret scanning, env validation
- `9d773e4` Milestone 1 frontend: locale-prefixed routing, bilingual provider, light/dark design system, page structure
- `4e80a25` Milestone 1 backend: DB schema + migration, env validation, scrypt/Telegram/session libraries, tests
- `a2bb39f` Milestone 2: Telegram admin — identity, auth API, session cookies, Mini App shell, bot worker, 37 tests
- `0e664d7` Milestone 3: course content management — schema, admin API, publish lifecycle, Mini App editor UI, M2 hardening, 60 tests
- Milestone 4: Cloudflare R2 video infrastructure — direct uploads, FFmpeg/HLS worker, playback tokens, public course pages, upload UI, 93 tests
- Milestone 5: authentication, payments & enrollment — playback session binding, student auth, financial schema, checkout/XPay/webhook, owner-only finance console, 123 tests
- `f2b5df9` Milestone 6: live training — kind=live programs, computed seats + registration windows, session schedule, gated Meet/recording links, reminders, Mini App live settings, 132 tests
- Milestone 7: consultations & booking — types/slots/bookings, booking orders through the M5 pipeline, cancellation windows, Telegram schedule commands, 147 tests
- Milestone 8: student dashboard — progress + learn API, invoices/files, account + password with session revocation, support inbox, lesson player (hls.js over M4 tokens), 159 tests (`3accfe7`)
- Milestone 9: website content — content schema (0008), Telegram CMS with bilingual publish gates, public content API, Express contact endpoint, real blog/projects/testimonials/legal pages + announcement banner, 165 tests
- `78a00e6` Telegram launch fix + bot quick-action menu (16 new tests → 181+6)
- `8b03f4e` Redesign foundation + homepage + course purchase journey (migration 0009)
- `8b1aaa0` Admin Mini App redesign + content CMS REST + students roster
- `d341774` Editorial page system (SimplePage kicker/display/rule/lede across 20+ pages)
- `815944a` SEO/GEO foundation (useSeo head tags, robots with AI allows, sitemap, JSON-LD, prerender script)
- `299beff` Trailing-slash canonical/hreflang/sitemap + root canonical + title fixes
- `391975c` Audit fixes: AA light-theme gold, skip link, no duplicate h1s, remove dead Vercel Analytics, prerender root x-default, llms.txt, empty-state CTA, guideline nits
- `0ff2110` CRO analysis of live homepage

## Next concrete action

Owner: (1) open `saqr_mange_bot` → `/admin` once on a real device (Desktop + Android) and confirm the session authenticates — this closes the launch-fix check; (2) glance at the bot's persistent keyboard/menu button and confirm it shows in the client; (3) provide XPay **sandbox** keys (`XPAY_SECRET_KEY`, `XPAY_PUBLISHABLE_KEY`, `XPAY_WEBHOOK_SECRET`, `XPAY_MODE=sandbox`) and register the webhook `https://www.saqr7.tech/api/webhooks/xpay`, then run a sandbox purchase; (4) R2 token for video + payment proofs (`docs/cloudflare-r2-setup.md`) → `saqr-video` enabled; (5) Google API credentials (Meet + Calendar); (6) Search Console/Bing verification tokens; (7) optional: off-server backup destination. Publish the first real course/consultation type through the admin to fill the intentionally-honest empty states. Live payments stay disabled until merchant approval AND wallet settlement are confirmed.
