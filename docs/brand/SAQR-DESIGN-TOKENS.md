# SAQR — Design Tokens (as implemented)

Source of truth in code: `artifacts/saqr-portfolio/src/index.css` (`:root`, `.dark`, Tailwind v4 `@theme inline`). Every component consumes these semantic tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, …); no parallel stylesheets and no page-level brand colours.

## Brand palette

| Token | Light | Dark |
|---|---|---|
| `--brand-paper` | `#F2F1E9` | — (foreground) |
| `--brand-forest` | `#173B32` | `#111A16` surfaces |
| `--brand-sage` | `#79A88B` | `#A6C9AF` |
| `--brand-copper` | `#B77D51` | `#D69A70` |
| `--brand-copper-readable` | `#89502D` | — |
| `--logo-green` | `#173B32` | `#A6C9AF` |
| `--logo-copper` | `#B77D51` | `#D69A70` |

## Semantic tokens

| Token role | Light (HSL triplet in CSS) | Dark |
|---|---|---|
| `--background` | `#F2F1E9` paper | `#111A16` |
| `--card` / `--popover` (surface) | `#FAF9F4` | `#18251E` |
| `--secondary` (surface-raised) | `#E6EBE3` | `#203128` |
| `--foreground` | `#202923` | `#F2F1E9` |
| `--muted-foreground` | `#56645B` | `#BFCBC1` |
| `--primary` | `#173B32` (paper text 10.85:1) | `#A6C9AF` (deep-forest text 9.80:1) |
| `--primary-foreground` | `#F2F1E9` | `#111A16` |
| `--accent` (surface tint) | copper-tinted paper | copper-dark tint |
| `--accent-foreground` | `#89502D` (5.70:1 on paper) | `#D69A70` (7.37:1 on bg) |
| `--border` / `--input` | `#D7DED5` | `#34443A` |
| `--ring` (focus) | forest | `#A6C9AF` |
| `--destructive` | `#B33F39` | `#E18A7F` |
| `--success` | `#28734F` | `#79A88B` |
| `--warning` | `#956326` | `#D7A35B` |

Contrast verified by script (WCAG relative luminance): body 13.21:1 light / 15.66:1 dark; muted 5.50:1 / 10.59:1; readable copper 5.70:1; dark copper on dark bg 7.37:1. Copper `#B77D51` on paper is 3.06:1 — graphics/logo only, never body text. Full table in the delivery report.

## Typography tokens

- `--app-font-sans` / `--app-font-display`: `'Source Sans 3'` (EN-LTR); under `html[dir="rtl"]`: `'Noto Sans Arabic', 'Source Sans 3'`.
- `--app-font-mono`: `'IBM Plex Mono'`.
- Local files: `public/fonts/fonts.css` + WOFF2 subsets (latin; arabic+latin for Noto Sans Arabic), weights 400/500/600 (+700 for Arabic/Sans). Loaded via `<link rel="stylesheet" href="/fonts/fonts.css">` in `index.html`; no third-party font requests. Headings: weight 600, `letter-spacing: -0.015em` (LTR only; 0 in RTL), `text-wrap: balance`.

## Layout & component tokens

- Content width: `.container { max-width: 1240px }` (global override in `index.css`).
- Radius basis `--radius: .5rem` (8px); cards 8–12px (`.u-btn`, `rounded-xl` where pre-existing).
- Section rhythm: `.u-section` = `clamp(3.5rem, 8vw, 6.5rem)` vertical padding.
- Editorial primitives: `.u-label` (mono micro-label), `.u-display` (clamp 2.5–4.5rem), `.u-h2` (clamp 1.75–2.75rem), `.u-rule` (hairline), `.glass-card`, `.navbar-surface`, `.bg-grid` (forest-tinted hairline grid).
- Surfaces by context: public = editorial (`glass-card`, rules, asymmetric grids); student dashboard = clean product UI on `--card`; admin/Telegram = dense operational UI on `--sidebar`/`--card` — all from the same tokens.
- Motion: transitions 160–420ms, opacity/transform; global `@media (prefers-reduced-motion: reduce)` override in `index.css`.

## Files

- Tokens: `artifacts/saqr-portfolio/src/index.css`
- Fonts: `artifacts/saqr-portfolio/public/fonts/`
- Logo assets: `artifacts/saqr-portfolio/public/brand/`
- Logo component: `artifacts/saqr-portfolio/src/components/Logo.tsx`
