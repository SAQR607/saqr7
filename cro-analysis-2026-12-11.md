# CRO analysis — saqr7.tech public site — 2026-12-11

**Page type:** homepage (plus courses/blog/consultations listings).
**Primary conversion goals:** (1) book a consultation / request services — business visitors; (2) buy a course — learners.
**Traffic context:** unknown (no analytics access — Search Console is an owner-pending credential). Recommendations below are evidence-based from the live pages, not from funnel data.
**Evidence:** live site in a real browser (accessibility tree + screenshots), raw HTTP responses. No conversion-rate numbers are claimed anywhere in this document.

## What already works (don't touch)

- **Two-journey split above the fold.** "FOR LEARNERS" / "FOR BUSINESSES" cards route the two audiences to their own path within one scroll. This is the right structure for a mixed audience and matches the headline.
- **Value prop in 5 seconds.** Headline + lede say exactly what is offered (backend, APIs, automation, AI + courses/training, in Arabic and English).
- **Trust bullets under the CTAs** — "delivered by Ibrahim Ahmed himself", "fully bilingual", "secure checkout in EGP" — answer the three biggest objections at the point of decision, and every claim is verifiable.
- **CTA copy is value-first** ("Explore courses & training", "Request software or automation services"), not "Learn more"/"Submit".

## Quick wins (implemented in this pass)

1. **Empty catalog was a dead end (High impact, S).** The hero's primary CTA goes to /courses, which currently renders "No published courses yet — check back soon." with no next step — a visitor who came to buy hits a wall. Added a real fallback CTA on the empty state: **"Book a consultation instead"** → /consultations. Same pattern is available for live-training/consultations if their catalogs stay empty. (`src/pages/Courses.tsx`)
2. **Console error on every page (Medium, S).** Vercel Analytics 404'd on a self-hosted server — a credibility/perf tax on every visit. Removed.

## High-impact changes (prioritized, not yet built)

1. **Publish content — the funnel is empty by design right now.** 0 courses, 0 posts, 0 consultation types, 0 testimonials are live (verified: `/api/courses`, `/api/blog`, `/api/live`, `/api/consultations` all return `[]`). No copy change outranks this: both primary CTAs currently lead to honest but empty pages. Owner action: publish at least one consultation type and one course through the redesigned admin (bot buttons or Mini App).
2. **Add one real testimonial/proof block near the homepage CTAs once a real one exists.** The trust bullets are claims about the business; an attributed customer quote is evidence. Must be a real, attributed quote — no fabricated ratings (site policy, non-negotiable).
3. **Make the business CTA equally prominent on mobile.** Screenshot at 800px shows the gold primary ("Explore courses") visually dominating the outline secondary ("Request services"). If business services carry the margin, consider promoting "Book a consultation" to primary on the services/consultations entry pages (it already is there).

## Test ideas (need traffic data to run)

- Headline: current outcome-style vs. a specific-number variant ("Ship your API in weeks…" style) — only worth testing once Search Console shows real query data.
- Trust-bullet block: above the CTAs vs. below (currently below) — measure consultation-start rate.

## Copy alternatives (for when content exists)

- Empty courses state (current): "No published courses yet — check back soon." + new CTA — kept deliberately honest; do not replace with fake scarcity or waitlist claims that aren't backed by an email capture.

## What was deliberately not done

- No popups, no urgency timers, no fabricated social proof — dark patterns are excluded by the project's non-negotiables, and they'd damage trust on a professional-services site.
- No A/B tooling added (new dependency, needs traffic to justify).
