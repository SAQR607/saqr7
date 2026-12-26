# SAQR — Brand Guidelines

**Brand:** SAQR (English) / صقر (Arabic)
**Tagline:** "Engineering that starts by understanding your business." / «هندسة تبدأ بفهم احتياج عملك.»
**Positioning (corrected 2026-12-26):** SAQR is the **personal professional brand of Ibrahim Ahmed** — not a company, agency or institution. He teaches programming and automation (recorded courses, live training, 1-on-1 consultations) and personally builds software for clients. Slogan: "Engineering that starts by understanding your business."
**Personality:** Human, approachable, collaborative, reliable — professional, clear (إنساني، قريب، تعاوني، موثوق، احترافي، واضح).
**Business:** Education first — courses, live training and consultations are prominent in navigation and on the homepage. Programming/automation services remain fully accessible but never overshadow the educational identity. Never imply staff, teams or an institution; services are delivered by Ibrahim Ahmed personally.

## Founder presentation rules (corrected 2026-12-26)

- SAQR is Ibrahim Ahmed's personal brand, so his identity is visible and credible throughout: homepage hero ("I'm Ibrahim Ahmed…"), footer identity/copyright, About page (full bio, photograph, https://github.com/SAQR607), blog/course authorship, global metadata and Person structured data.
- Voice is first person singular ("I teach…", "أدرّس…") — never "we/the team". The logo itself never carries his name.
- Never invent qualifications, certifications, clients, employees, years of experience, student counts, or results. Empty catalogs/testimonials stay honest empty states.

## The Continuous Link symbol (concept C — the only approved mark)

Two interlocking geometric paths form one continuous structure: a forest-green chevron band (upper-left) and a forest-green band (lower-right), separated by a single continuous paper channel from two restrained copper wedges (top-right and bottom-left). It represents connection, collaboration, integration, automation, continuity and engineering. It is reconstructed as clean original vector geometry from the approved concept presentation; the raster concept artwork is not the master logo.

Forbidden: falcon heads, birds, wings, feathers, beaks, aviation/airplane references, circular bird emblems, generic chain-link clip art, generic infinity symbols, generic "S" monograms, generic tech icons, sports badges, shields, 3D effects, unnecessary gradients.

### Geometry (96 × 72 grid)

Four filled pieces with rounded joins (3-unit stroke in the piece colour only rounds the corners; the pieces never overlap — the background channel is the negative space):

| Piece | Path (96×72) |
|---|---|
| G1 upper-left chevron | `M4 38 L26 12 L48 12 L68 38 L55 46 L36 24 L17 46 Z` |
| G2 lower-right band | `M92 34 L72 62 L44 62 L54 48 L74 34 Z` |
| C1 top-right copper wedge | `M62 14 L81 14 L93 29 L72 29 L65 21 Z` |
| C2 bottom-left copper wedge | `M36 32 L20 54 L28 62 L60 62 L50 46 Z` |

Draw order: C1, C2, G1, G2. Green-dominant with copper as a restrained secondary. The in-app component (`src/components/Logo.tsx`) uses the same paths and theme variables (`--logo-green`, `--logo-copper`).

### Clear space & minimum size

- Clear space: at least the height of the copper wedge (≈ ¼ of symbol height) on every side.
- Minimum print/digital size: symbol 16 px (favicon variant with forest background and heavier optical weight); below 16 px use the favicon file, never redraw a different mark.
- Tested at 16 / 24 / 32 / 48 / 64 / 128 px during delivery (Chrome renders in `docs/sqa-screenshots/`).

### Wordmarks

Exactly two primary lockups, symbol + thin divider + word:

- **English (LTR):** symbol, divider, `SAQR` in Source Sans 3 Bold, letter-spacing 3.
- **Arabic (RTL):** `صقر`, divider, symbol — in Noto Sans Arabic Bold, no negative tracking. In an RTL flex row this renders word-first on the right, symbol last on the left, matching the approved presentation.

Stacked variants centre the symbol above the word. Never add the founder's name to any lockup.

### Colour variants (files in `artifacts/saqr-portfolio/public/brand/`)

| File | Use |
|---|---|
| `saqr-symbol.svg` | Default on light surfaces (forest + copper) |
| `saqr-symbol-light.svg` | On dark surfaces (paper + light copper) |
| `saqr-symbol-dark.svg` | Forest + copper (same artwork, named for dark-on-light use) |
| `saqr-symbol-monochrome.svg` | Single-colour forest |
| `saqr-symbol-white.svg` | Single-colour paper (on photography/forest) |
| `saqr-logo-en-horizontal.svg` / `saqr-logo-ar-horizontal.svg` | Primary lockups |
| `saqr-logo-en-stacked.svg` / `saqr-logo-ar-stacked.svg` | Stacked lockups |
| `saqr-logo-en-white.svg` / `saqr-logo-ar-white.svg` | Lockups for dark backgrounds |
| `saqr-logo-en-monochrome.svg` / `saqr-logo-ar-monochrome.svg` | One-colour lockups |
| `saqr-favicon.svg` | Forest rounded tile, paper symbol + light copper (small-size optical variant) |
| `saqr-app-icon.svg` | Same artwork as favicon, app-icon crop |

Optimized PNG exports sit beside each SVG (`saqr-symbol.png`, `saqr-logo-*-horizontal.png`, `saqr-logo-*-stacked.png`, `saqr-favicon-512.png`, `saqr-app-icon-512.png`, `apple-touch-icon.png` 180px, `favicon-32.png`).

### Incorrect usage

- Do not recolour pieces outside the palette, add gradients/shadows/outlines, rotate, stretch, rearrange the four pieces, close the paper channel, replace copper with another accent, place the default (forest) version on dark backgrounds, or pair the symbol with the founder's name.

## Colour

Approved palette only — see `SAQR-DESIGN-TOKENS.md`. Forest green is primary, sage supports, copper is a restrained accent. Readable copper text on light surfaces is `#89502D`, never `#B77D51` (3.06:1). No blue primary, no navy/gold legacy system, no decorative gradients.

## Typography

Source Sans 3 (English), Noto Sans Arabic (Arabic), IBM Plex Mono (code/data) — weights 400/500/600/700, locally hosted WOFF2 in `public/fonts/`. Arabic: no negative tracking, line-height ≈1.35–1.6. Scale: H1 56–68px desktop / 38–44px mobile; H2 36–44 / 28–34; H3 22–28 / 20–24; body 16–18 / 16; supporting 13–14.

## Photography & illustration direction

Genuine project screenshots and approved imagery first; otherwise clearly illustrative technical/workflow diagrams (like the homepage Understand→Build→Connect→Automate strip). No generic stock photos, no fake screenshots/logos/testimonials/metrics. Founder photography only on About.

## Motion

Thoughtful, controlled: micro-interactions 160–220ms, section reveals 300–420ms, opacity/transform only, `prefers-reduced-motion` honoured (global CSS kill-switch + Framer `MotionConfig reducedMotion="user"`). No parallax, scroll hijacking, cursor trails or constant background animation.

## Voice

Plain, specific, honest. Say what will be built, what it costs in effort, and what happens next. No invented numbers, superlatives without evidence, or competing taglines.
