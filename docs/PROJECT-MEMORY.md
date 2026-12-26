# SAQR — Project Memory

Last updated: 2026-12-26 (Final Stabilization, Integration Testing & Production Release)
Read together with: `docs/saqr-complete-redesign-report.md` (redesign + transfer + deployment addenda), `docs/brand/SAQR-BRAND-GUIDELINES.md`, `docs/brand/SAQR-DESIGN-TOKENS.md`, `docs/implementation-status.md`.

## 1. What SAQR is (current, superseding decision)

**SAQR is the personal professional brand of Ibrahim Ahmed (إبراهيم أحمد)** — not a company, agency or institution. This was corrected on 2026-12-26: the earlier "independent B2B brand, founder visible only on About, education secondary" positioning (2026-12-25 redesign) is **superseded**. Current rules:

- Education leads: Courses and Live Training are primary navigation items (desktop + mobile), the homepage hero's primary CTA is "Browse courses", and the homepage content order is courses/live → services → projects → articles.
- Voice is first-person singular ("I teach…", "أدرّس…", "Message me"). Never "we/the team". Services are delivered by Ibrahim personally and must not imply staff.
- Ibrahim Ahmed's name is visible throughout (hero kicker, footer identity + copyright, About, metadata, Person schema, course/blog authorship). The logo lockup itself never carries his name.
- No fabricated claims: no invented staff, teams, testimonials, statistics (student counts, percentages, hours saved), credentials or results. Empty catalogs/testimonials use honest empty states.
- Approved identity unchanged: Continuous Link symbol (concept C), forest/sage/copper palette (`src/index.css` tokens), Source Sans 3 + Noto Sans Arabic + IBM Plex Mono (local WOFF2), editorial asymmetric layout.

## 2. Architecture (unchanged by corrections)

pnpm monorepo. Frontend: `artifacts/saqr-portfolio` (React 19 + TS + Vite + Tailwind v4, wouter, locale-prefixed routes `/en|ar/...`). Backend: `artifacts/api-server` (Express 5, Drizzle/PostgreSQL in `lib/db`), Vercel handlers in `api/`. Payments: XPay + manual wallet/InstaPay (server-side totals, webhook HMAC). Video: Cloudflare R2 direct uploads + FFmpeg/HLS worker (disabled until R2 credentials). Telegram: bot worker + Mini App admin (`/en|ar/admin`), initData HMAC auth, owner/supervisor permission matrix. Student auth: scrypt passwords, hashed sessions, Resend email. Deployment: `git archive HEAD` upload to Hostinger KVM2 VPS (`76.13.7.204`, `/home/saqr/saqr`), server `deploy-build.sh`, then local prerender (`scripts/prerender.mjs`, 41 routes) and prerendered `dist/public` upload; nginx vhost whitelist in `/etc/nginx/sites-available/saqr7` (see §7). **The correction phase changed no backend, API, auth, payment, R2 or Telegram logic.**

## 3. Correction-phase audit findings (2026-12-26)

Audience: every public page screenshotted on production (EN light + AR dark desktop, 20 routes, plus mobile home/courses/services) — evidence in `docs/sqa-screenshots/correction-audit/` (42 shots) and `correction-verify/` (19 shots).

### Positioning findings
- Desktop nav had **no Courses/Live Training at all** (education only in mobile menu as "secondary"); primary CTA was B2B ("Discuss your project"); hero/footer/metadata spoke as a company ("SAQR helps companies…", Organization schema, "we").
- Homepage `HomeContent` order put Services before Courses; education band sat near the bottom.

### Visual/UX defects found & fixed
1. **Testimonials page rendered a solid grey band** — `bg-black/20` in `components/Testimonials.tsx`. → `bg-secondary/40 u-rule`.
2. **Testimonials avatar unreadable** — `bg-gradient-to-tr from-primary to-secondary text-white` (white on light-sage primary in dark theme). → `bg-primary text-primary-foreground`.
3. **About → Expertise icons/tags washed out in light theme** — alternating cards used `text-secondary` (#E6EBE3 family on near-white). → all cards use the primary (forest) style.
4. **Bare empty states** — Courses/Live/Consultations showed floating text in a void; Courses' only CTA was "Book a consultation instead". Blog/Projects had sparse one-line panels. → shared `components/EmptyState.tsx` (icon tile + title + body + contextual CTAs) on Courses, LiveTraining, Consultations, Blog, Projects, Testimonials.
5. **Testimonials white-screen crash** when the API response shape lacked `testimonials` (`undefined.length`) — reproduced locally. → `?? []` fallbacks on all six list pages (Courses, LiveTraining, Consultations, Blog, Projects, Testimonials).
6. **Blog "Read more →" arrow** hardcoded LTR. → locale-aware `ArrowRight`/`ArrowLeft`.
7. Contact submit button `rounded-full` broke the 8–12px radius system → `u-btn`.
8. Empty-state error copy on Courses locally is a network artifact (no API in local preview), not a prod defect — prod error state shows Retry (existing pattern, kept).

### Content defects found & fixed (EN + AR)
- `contact.successMsg` promised "I'll be in touch within 24 hours" (+ ✅ emoji); AR same. → no time promise, no emoji. `errorMsg` emoji removed. Dead `cta.note` "Response within 1 business hour" likewise removed.
- Contact project-type options carried emoji prefixes → removed; "Enterprise Architecture" → "Software architecture" (AR «معمارية البرمجيات»); budgets were USD (`$500…`) while the platform is EGP → EGP ranges both locales; WhatsApp placeholders were `+1 …` (EN) / `+966 …` (AR) → `+20 …` both.
- Odd wording: consultations/live subheadings "with a real schedule" / AR «بجدول حقيقي» (implies others are fake) → "clear schedule/transparent prices" / «بمواعيد واضحة وأسعار شفافة». Live `linksAfterStart` "once the instructor publishes it" → "once I publish it".
- AR grammar: `windowClosed` «انقضى فترة الإلغاء» → «انقضت فترة الإلغاء المجاني…». AR currency term standardized to «ج.م» (was «جنيه» in courses only).
- Contact voice was internally inconsistent (heading «تواصل معي» singular vs subheading «أخبرنا… وسنرد» plural) → unified first person both locales.
- **Fabricated statistic on About**: Expertise "Technical Education" card said "500+ students trained…" (EN+AR) → claim removed. Dead `hero.studentsBadge` neutralized.
- **Dead components with fabricated portfolio data deleted**: `components/Projects.tsx` (invented projects with outcomes like "80% ticket deflection", "99.9% uptime", "500+ students · 95% completion") and `components/Stats.tsx` — both unimported by any route (same class as previously deleted `Hero.tsx`). ⚠️ The underlying i18n arrays (`t.projects`, `t.stats`) still exist as inert data — do **not** re-import them as-is; rewrite with real, owner-verified content first.
- Metadata/SEO repositioned: `index.html` title/author/OG/Twitter + Person JSON-LD (name Ibrahim Ahmed, alternateName SAQR/صقر, sameAs GitHub+LinkedIn) replacing Organization schema; `llms.txt` rewritten as personal entity; Blog/Course JSON-LD authorship back to Person "Ibrahim Ahmed"; Terms operator now "Ibrahim Ahmed (SAQR)"; Home `useSeo` personal title/description.
- `data/services.ts` and `Process.tsx` third-person company voice ("SAQR designs and builds…", "We start…") → first person.

## 4. Bilingual terminology reference (new — EN ↔ AR canonical terms)

| EN | AR | Notes |
|---|---|---|
| Courses (recorded) | الدورات المسجّلة | lifetime access = وصول مدى الحياة |
| Live Training | التدريب المباشر | small cohorts = مجموعات صغيرة |
| Consultations & Booking | الاستشارات والحجز | 1-on-1 = جلسة فردية |
| Articles (blog) | المقالات | nav label; page heading «المدونة» acceptable in-page |
| Services | الخدمات | delivered personally by Ibrahim |
| How I work | كيف أعمل | process page |
| Browse courses | تصفّح الدورات | primary CTA |
| Discuss your project (with me) | ناقش مشروعك معي | secondary CTA |
| EGP | ج.م | always (never «جنيه» alone, never $) |
| seats / full / registration closed | مقعد / مكتمل / التسجيل مغلق | live training |
| cancellation window | فترة الإلغاء المجاني | feminine agreement: انقضت فترة… |
| student dashboard | لوحة الطالب | |

Style rules: Arabic = natural professional MSA, no literal translation from English word order; English = idiomatic first person, no translated-Arabic syntax; CTAs name the action ("Browse courses", "Book a consultation", "Message me"); no emoji in UI text; no response-time promises.

## 5. Skills used

Reused (installed): `cro`, `ux-audit`, `frontend-design`, `web-design-guidelines`, `seo-master`, `ai-search-visibility`, `ui-ux-pro-max`, `vercel-react-best-practices` (reference checks for empty-state/CRO patterns, readability, localization). No new skills installed in this phase — existing `.agents/skills/` (33 dirs) covered the work; no duplicates added.

## 6. Verification (actual results, 2026-12-26)

- `pnpm run secrets:scan` ✓ — "452 tracked files checked" (tracked = git index; new untracked files were additionally covered by the earlier equivalent full-tree scan).
- `pnpm run typecheck` ✓ all 5 packages.
- `pnpm test` ✓ 182 api-server + 6 portfolio.
- `pnpm run build:portfolio` ✓ (and root `pnpm run build` ✓ in the prior run on the same code base).
- `git diff --check` ✓ (exit 0; LF→CRLF warnings only).
- Screenshots: audit 42 (prod, pre-fix) + verify 19 (local build with API-mocked empty states, post-fix). Inspected: both heroes EN/AR, mobile AR/EN, courses/live empty panels (mocked `{courses:[]}` etc.), testimonials empty panel + band fix, About expertise icons, services header, contact (prod audit). Console: zero pageerrors on verified local pages after the `?? []` hardening.
- **Not tested**: authenticated student dashboard flows, checkout/payment, video playback, Telegram Mini App (need live API + test account/device — unchanged blockers). Live-training straight-through booking/Meet is the *next* phase (§8), deliberately not developed now.

## 7. Operational notes for future agents

- **Nginx whitelist gotcha (cost a live incident on 2026-12-25):** `/etc/nginx/sites-available/saqr7` map `$spa_fallback` decides 200-vs-404/`index.html`. New static dirs (`/brand/`, `/fonts/`) or new route surfaces (`/process`) must be added to the map or they 404 despite existing on disk. Backup of the pre-redesign vhost: `/home/saqr/backups/pre-redesign-20261225/nginx-saqr7.before`. Error page intentionally serves the SPA shell with 404 status (curl bodies may look like the homepage).
- `deploy-build.sh` on the server runs `migrate` without sourcing `/etc/saqr.env` — it fails harmlessly (piped through `tail`, exit masked, services still restart). Source the env first if you need migrate output: `set -a; . /etc/saqr.env; pnpm --filter @workspace/api-server run migrate`.
- Prerender runs **locally after deploy** against production data, then `dist/public` is uploaded (script header documents this). Routes list lives in `scripts/prerender.mjs` STATIC_ROUTES — keep in sync with `App.tsx` routes and sitemap.
- The git repo working tree was found nearly empty on 2026-12-25 (374 deletions) and restored from the working copy — see redesign report addendum + backup at `E:\projects\tASKS\SAQR-repo-backup-pre-transfer-2026-12-25\`.
- Dead-but-present components: `components/FAQ.tsx`, `components/ProblemSolution.tsx` (unimported, no fabricated stats found; ProblemSolution is style-only). `components/About.tsx`, `components/Skills.tsx` — About page uses `Expertise`+`Skills` only; verify before reusing others.
- `i18n/index.tsx` still contains legacy generic-template data (`t.projects` items, `t.stats`, `t.cta`, `t.problems`, `t.faq`, empty `t.about.cards`) — mostly unrendered. Do not surface without rewriting to verified facts.
- Portfolio photo: `public/profile.png` (696×1404) displayed on About with `object-top` 4/5 crop. Bundle warning persists: main JS ≈1,370kB (420kB gzip) — route-level code-splitting is the known follow-up; warm local LCP measured 0.4–1.0s, CLS ≤0.063 (2026-12-25 lab run).

## 8. Deliberately NOT implemented / next phase

- **Next phase (owner-directed): Live Courses, Student Booking & Google Meet integration** — live-course booking flow and Google Meet/Calendar links are intentionally untouched in this phase (Meet links remain admin-pasted; calendar creation is a no-op until `GOOGLE_CALENDAR_ID`/service-account credentials exist).
- No commit/push/deploy was made for the correction phase (awaiting separate authorization). Working tree at handoff: modified sources + new `EmptyState.tsx`, deleted `components/Projects.tsx`/`Stats.tsx`, updated docs, new screenshots under `docs/sqa-screenshots/correction-{audit,verify}/`.
- OG image still predates the Continuous Link identity (regenerate when ready).
- External blockers unchanged: XPay merchant/sandbox, R2 token (video worker + payment proofs), Google credentials, Resend domain confirmation, Search Console/Bing verification, real-device Telegram Mini App check.

## 9. Stabilization phase results (2026-12-26)

Integration E2E executed against the real Express routes on the in-memory PGlite harness (`artifacts/api-server/src/routes/stabilization.test.ts`, now wired into the api-server test script — 3 tests, all passing as part of the 185-test suite):
- **Auth**: register 202 -> unverified checkout refused 403 `email_not_verified` -> verify (single-use token, replay rejected) -> wrong password 401 -> login/me (no credential fields leaked) -> password change revokes the other session while the current survives -> forgot-password enumeration-safe 202 for known and unknown emails (route is `POST /api/auth/forgot`) -> logout 200 + server-side revocation (`/api/auth/me` then 401).
- **XPay checkout/webhook**: server-side total wins over client-tampered amounts; forged signature 400; stale replay (-3600s) 400; genuine `checkout.session.completed` (dummy-signing HMAC, recorded-contract transport — **not** a live sandbox call) marks paid + enrolls exactly once across redelivery (1 succeeded transaction row); order readable only by its owner (stranger gets 404).
- **R2/playback (FakeStorage)**: token refused 403 before enrollment; after payment token issues and `master.m3u8` serves 200 with the enrolled cookie, 401 without cookie, 403 with a different student's cookie (signed token alone is not authorization).
- **Telegram Mini App auth**: owner initData (genuinely HMAC-signed in harness) 200 + `/api/admin/me` 200; tampered signature 401 with no credential echoed; supervisor authenticates but publish is 403 (owner-only), owner reaches domain logic (409 blockers) — permission matrix intact.

Live probes (read-only): `/api/healthz` + public catalogs 200 with honest empty shapes; unauthenticated `/api/admin/me`, `/api/auth/me`, `/api/dashboard/courses` all 401. Server env inventory (names only): present = DATABASE_URL, RESEND_API_KEY, TELEGRAM_BOT_TOKEN/CHAT_ID/OWNER_ID/MINI_APP_URL, PLAYBACK_SIGNING_SECRET, XPAY_MODE=`sandbox`; **absent = all XPAY credential keys, all R2_*, all GOOGLE_***. Bot `getMe` ok (`saqr_mange_bot`, id 9164262508); no webhook set (long-polling by design), pending updates 0; `saqr-api`/`saqr-bot` active, `saqr-video` inactive (no R2).

Defects found during stabilization: none in product code — three initial E2E assertion failures were wrong test assumptions (forgot route name, logout 200 not 204, mismatched-session playback 403 not 401), corrected against route source. The one product hardening from the correction phase (`?? []` list-page fallbacks) is covered indirectly by the full suite. Final validation: secrets scan pass (452 tracked), typecheck pass (5 pkgs), tests **185 api-server + 6 portfolio pass**, root `pnpm run build` pass, `git diff --check` clean. Committed/pushed/deployed per section 6 of the stabilization directive (hash in git log); prerender + live verification repeated after deploy.

Still blocked on the owner (exact actions): (1) XPay sandbox keys + webhook secret into `/etc/saqr.env` to run a real sandbox checkout (code paths verified locally with dummy transport only); (2) R2 account/token to enable `saqr-video` + live playback/evidence uploads; (3) Google service-account/calendar credentials for the next phase; (4) one real-device Telegram Mini App open to close the long-standing launch check; (5) Resend domain/inbox confirmation and Search Console/Bing verification (pre-existing).


Deployed commit: `8dd3736ea031a75f31cb90f4af52b114511a29bd` (fix: personal-brand correction phase + stabilization integration tests), pushed to origin/main and deployed 2026-12-26 via git-archive upload + deploy-build.sh + local prerender (41/41) + prerendered dist upload. Rollback backup: `/home/saqr/backups/pre-stabilization-20261226/`. Live verification: 14/14 content checks (personal positioning, empty-state copy, assets, fonts), Person schema present, unknown route 404, unauthenticated probes 401, services active. This docs commit follows the deployed code commit and does not change application code.

## 10. Color-fix pass (2026-12-27)

Owner screenshot showed half the Technical Skills cards (Databases, Automation, APIs, Libraries) nearly invisible on About in dark theme. Root cause: `components/Skills.tsx` cycled `text-secondary/80` and `text-accent/80` as TEXT colors, but `--secondary`/`--accent` are surface tokens (pale in light, near-black in dark) — measured ~1.1:1 against card surfaces. Fixed to foreground/primary text variants only (measured 5.5-11.7:1, AA in both themes). Whole-codebase sweep for the same pattern class found and fixed: `components/FAQ.tsx` `bg-black/20` grey band -> `bg-secondary/40` (dead component, fixed defensively); `components/About.tsx` `text-secondary` icons -> `text-primary` (dead); Contact hover hexes `#25D366`/`#0A66C2` (fail AA on light) -> `hover:text-primary`; `ui/toast.tsx` destructive close hard-coded reds -> destructive-foreground tokens. All other hits were correct shadcn usages (`bg-accent`+`text-accent-foreground`, modal `bg-black/80` overlays, `disabled:opacity-50` states). Bonus defect found while verifying: Dashboard/SupportInbox/Admin list setters lacked `?? []` fallbacks and white-screened on unexpected API shapes (reproduced locally) — hardened all array setters + `refundableOrderIds` guard (same class as the earlier Testimonials fix). Evidence: `docs/sqa-screenshots/color-fix-verify/` (Skills EN/AR x light/dark, dashboard gate, home, contact, services; zero pageerrors after fixes). Not committed/deployed — awaiting authorization.

Deployed commit: `8e1d113194a5524d6e01bcd39d0727a909d9632c` (fix: Skills card contrast + dashboard/list crash hardening), pushed and deployed 2026-12-27 via git-archive + deploy-build.sh + prerender (41/41) + dist upload. Rollback: `/home/saqr/backups/pre-colorfix-20261227/`. Live verification: 14/14 content checks, unknown route 404, unauthenticated probes 401, About screenshot inspected. This docs commit follows the deployed code commit and changes no application code.
