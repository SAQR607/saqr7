# SAQR Platform — Implementation Status

Last updated: 2026-12-05

## Current milestone

**Milestone 1 — Foundation (frontend + backend)** complete → **Milestone 2 — Telegram admin** next.

## Completed

### Milestone 0 — Repository Audit and Security (`b028571`)

- Repository cloned and audited: pnpm monorepo, React+TS+Vite portfolio (`artifacts/saqr-portfolio`), Express 5 API (`artifacts/api-server`), Drizzle/PostgreSQL (`lib/db`), Vercel serverless (`api/`, `vercel.json`).
- Full credential scan of tracked files (AWS/GCP/Slack/Stripe/Resend/DB strings/private keys/JWTs): no matches besides the Telegram bot token (owner has rotated it).
- Removed the hardcoded Telegram Bot Token and chat-id fallback from `artifacts/saqr-portfolio/src/config/siteConfig.ts`.
- Contact form POSTs to `POST /api/contact`; token is read only from server-side `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`.
- `api/index.ts`: Zod-validated contact endpoint, per-IP rate limiting, explicit 503 when env is missing (no fake success), 64 KB body cap, Markdown escaping of user input.
- Added `pnpm secrets:scan` (tracked-file credential scanner), wired into `pnpm build` (scans from repo root — 211 tracked files).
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

- Drizzle schema: `users` (roles/status enums, scrypt hash, email-verification token hash) + `sessions` (SHA-256 token hashes, expiry, revocation, indexes). Migration generated: `lib/db/drizzle/0000_smooth_invaders.sql`.
- `config/env.ts`: Zod environment validation, fails fast at boot (wired into `index.ts`).
- `lib/passwords.ts`: scrypt hashing (Node built-in, memory-hard), timing-safe verification.
- `lib/telegram.ts`: official Telegram Mini App initData HMAC verification (signature + freshness window + payload structure).
- `lib/sessions.ts`: session skeleton — opaque tokens stored only as SHA-256 hashes; create/get/revoke (cookie wiring lands with the auth milestone).
- `lib/rate-limit.ts`: fixed-window limiter (single-instance; shared store when scaling).
- `src/db.ts`: injectable database handle for tests.
- Test runner: `pnpm test` (root, recursive) → `node --import tsx --test`; 13 tests covering initData verification and password hashing — all passing.

## Exit criteria

- [x] M0: secret removed, scanning + env validation, typecheck + build, committed
- [x] M1: routing structure, design system, light/dark themes, bilingual routing + RTL + persistence, DB foundation, backend service structure, auth architecture pieces (sessions/passwords), Telegram initData helper, tests
- [ ] M1: staging deployment — **blocked on owner** (needs staging host + provisioned PostgreSQL; production `www.saqr7.tech` untouched, no DNS changes without approval)

## Milestone 2 — Telegram admin (next)

- Telegram Bot + Mini App admin surface (server-side token only).
- Admin auth via initData verification (helper ready) + session cookies (skeleton ready).
- Course/live-training content management feeding the public pages.

## Technical blockers

- Staging deployment requires owner-provisioned host + database. Everything else is unblocked locally.

## Latest commits

- `b028571` Milestone 0: remove exposed Telegram token, server-side contact endpoint, secret scanning, env validation
- `9d773e4` Milestone 1 frontend: locale-prefixed routing, bilingual provider, light/dark design system, page structure
- Milestone 1 backend: DB schema + migration, env validation, scrypt/Telegram/session libraries, tests (this commit)

## Next concrete action

Start Milestone 2: Telegram admin (bot commands + Mini App), building on `lib/telegram.ts` + `lib/sessions.ts`.
