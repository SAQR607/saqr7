# UX Audit (quick) — saqr7.tech public site — 2026-12-11

## Scope & evidence base
- **Scope:** public marketing site only (home, courses, blog, consultations, projects, legal, 404, AR/EN, light/dark). Admin Mini App, student dashboard and checkout are **out of scope** for this pass.
- **Platform:** responsive web. **Audience:** mixed (developers + business owners, AR/EN). **Stakes:** money (course purchase, consultation booking) so clarity of price/cancellation copy is graded harder.
- **Evidence:** live site observed in a real browser (screenshots + accessibility tree + computed styles), raw HTTP responses, and source code. Confidence labels name the source.
- **Mode:** quick (heuristic sweep; ~10 findings max).

## Executive summary
The redesign reads as a coherent editorial system: strong type hierarchy, honest empty states ("No published courses yet"), working language/theme toggles, correct `dir="rtl"` on Arabic with no horizontal overflow, and a clean 404. Three real defects were found and fixed during the audit: Vercel Analytics loading on a self-hosted server (console error on every page), duplicated `<h1>` on Blog/Projects/legal/article pages, and light-theme gold failing WCAG AA. One Telegram-side issue (menu button) could not be resolved from the API and is flagged as a blocker for the owner to confirm in the real client.

## Quick wins (all applied in this pass)
1. Removed `@vercel/analytics` — site is self-hosted on nginx, so `/_vercel/insights/script.js` 404'd and logged a console error on every page. Observed (rendered console + raw HTML).
2. Removed duplicate `<h1>`/lede blocks on Blog, Projects, LegalPage and BlogDetail — `SimplePage` already renders kicker + title + description, so those pages showed the heading twice. Observed (rendered accessibility tree).
3. Light-theme `--primary` 36% → 31%: gold as text on paper was 3.58:1 and under white button labels 3.73:1 (both below AA 4.5). New value measures 4.63:1 and 4.82:1. Observed (computed styles) + measured (contrast-check.py on the token).

## Findings

| ID | Sev | Conf | Finding | Status |
|---|---|---|---|---|
| PERF-01 | Medium | Observed (rendered console) | Vercel Analytics script loaded on a non-Vercel server → 405 console error on every page view; dead third-party request in the critical path. | **Fixed** |
| HIER-01 | Medium | Observed (rendered a11y tree) | Blog, Projects, Privacy/Terms/Refunds and article pages rendered two `<h1>`s and the lede twice — screen readers announce the title twice and the page looks repetitive. | **Fixed** |
| A11Y-01 | High | Observed (computed) + measured | Light theme: gold `--primary` failed AA as link/label text on paper (3.58:1) and as button fill under white text (3.73:1). | **Fixed** (4.63 / 4.82) |
| A11Y-02 | Low | Observed (computed) | `.u-label` kicker (11px gold) sat at 3.58:1 in light theme — inherits the `--primary` fix; now ≥4.6:1. | **Fixed** |
| BOT-01 | Medium | Observed (live Bot API) | `setChatMenuButton` with a `web_app` payload returns `ok:true` but `getChatMenuButton` reads back `{"type":"commands"}`; explicit `type:"web_app"` shape is rejected with a parse error. Commands (`setMyCommands`) for both EN and AR **do** read back correctly. | **Blocked** — Telegram-side; verify in the real client |
| CONTENT-01 | Low | Observed (rendered) | Courses/blog/consultations show "Loading…" then an honest empty state — correct given no published content. Not a defect; noted so it isn't "fixed" with placeholder data. | Left alone |
| SEO-01 | Low | Observed (raw HTTP) | Directory routes 301 to trailing-slash form; canonical/hreflang/sitemap were mismatched. | **Fixed** (commit `299beff`) |

## What's working
- Language toggle swaps URL (`/ar/`, `/en/`) and sets `dir="rtl"`/`lang="ar"` correctly; no horizontal overflow at 785px (scrollWidth == clientWidth).
- Dark and light themes both render with AAA body contrast (dark: 7–8.8:1; light body text 5.61:1).
- Honest empty states and a real 404 page with a way back.
- Semantic landmarks (banner/main/contentinfo/navigation) present on every page.

## Open questions
- Menu-button web_app registration must be confirmed by opening the bot in real Telegram Desktop/Android — the API read-back is contradictory and cannot settle it.
- Conversion impact of the two-journey homepage split needs real traffic data (owner's analytics), not an audit.
