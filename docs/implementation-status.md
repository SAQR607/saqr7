# SAQR Platform — Implementation Status

Last updated: 2026-12-05

## Current milestone

**Milestone 2 — Telegram admin** complete → **Milestone 3** next (course/live-training content management; M2 must first be validated against a real Telegram Mini App on HTTPS staging).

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

**Requires real Telegram/HTTPS staging (not yet provisioned):** end-to-end initData from a real Mini App open, cookie behavior over HTTPS, Secure attribute in production, bot worker against the real bot API, webhook interaction.

## Exit criteria

- [x] M0: secret removed, scanning + env validation, typecheck + build, committed
- [x] M1: routing structure, design system, themes, bilingual routing + RTL, DB foundation, backend structure, auth pieces, Telegram initData helper, tests
- [x] M2: admin identity, auth endpoints, session management, protected admin shell, bot worker, tests, no bypass/backdoor
- [ ] M1/M2: staging deployment — **blocked on owner** (needs staging host + provisioned PostgreSQL + HTTPS domain for the Mini App; production `www.saqr7.tech` untouched, no DNS changes without approval)
- [ ] M2: live validation against a real Telegram Mini App on HTTPS staging (blocked on the same infrastructure)

## Next milestone

**Milestone 3** — course/live-training content management feeding the public pages (only after M2 passes its live validation).

## Technical blockers

- Staging deployment requires owner-provisioned host + database + HTTPS domain for the Telegram Mini App. Everything else is unblocked locally.

## Latest commits

- `b028571` Milestone 0: remove exposed Telegram token, server-side contact endpoint, secret scanning, env validation
- `9d773e4` Milestone 1 frontend: locale-prefixed routing, bilingual provider, light/dark design system, page structure
- `4e80a25` Milestone 1 backend: DB schema + migration, env validation, scrypt/Telegram/session libraries, tests
- Milestone 2: Telegram admin — identity, auth API, session cookies, Mini App shell, bot worker, 37 tests (this commit)

## Next concrete action

Owner: provision staging (host + PostgreSQL + HTTPS domain) and set `TELEGRAM_OWNER_ID`, `TELEGRAM_MINI_APP_URL`, `ALLOWED_ORIGINS` → validate the Mini App login flow live. Then start Milestone 3 (course content management).
