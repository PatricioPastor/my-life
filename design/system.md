# my-life design tokens

The rules for using them are in [`DESIGN.md`](../DESIGN.md).

Read from the project on 2026-12-26. Artboards cannot load the site's web fonts, so they use the fallback each family declares.

## Colors

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--void` | `#07070B` | Page background | `src/shared/lib/palette.ts` |
| `--ink` | `#FBFEF9` | Text | `src/shared/lib/palette.ts` |
| `--ink-muted` | `ink at 68%` | Secondary text | `src/features/journey/theme.ts` |
| `--ink-faint` | `ink at 24%` | Hairlines and quiet borders | `src/features/journey/theme.ts` |
| `--signal` | `#FFC600` | UI accents only: primary border, focus, marks | `src/shared/lib/palette.ts` |
| `--scrim` | `void at 86%` | Behind text over the sky | `src/features/journey/theme.ts` |
| `--star-0` to `--star-3` | `#A9DBFF #A8EFCB #FFBAD9 #EEF2FB` | A star, its name and its place title | `src/shared/lib/palette.ts` (`PRISM`) |
| `veil` | the four stars: white edge, then blue, green, pink | The bands of the sky and its planet | `src/features/sky/shaders.ts` (`VEIL`) |
| `rings` | `#EEF2FB #A9DBFF #8FDDBE #F09BC2` | Portal, never text | `src/features/portal/portal-palette.ts` |

## Typography

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--font-sans` | `Silkscreen, ui-monospace` | Short labels and controls, 12px, tracked | `src/app/globals.css` |
| `--font-display` | `Doto, Silkscreen, monospace` | Titles, weight 900 | `src/app/globals.css` |
| `--font-serif` | `Spectral, Georgia` | Reading text, 21px / 1.62 | `src/app/globals.css` |
| `--type-label` | `12px` | Labels | `src/app/globals.css` |
| `--type-3` | `clamp(25px, calc(16px + 2.5vw), 28px)` | Subheadings | `src/app/globals.css` |
| `--type-6` | `clamp(49px, calc(31px + 5vw), 55px)` | Large titles | `src/app/globals.css` |

## Spacing

| Token | Value | Source |
| --- | --- | --- |
| `--space-1` | `8px` | `src/app/globals.css` |
| `--space-2` | `16px` | `src/app/globals.css` |
| `--space-3` | `24px` | `src/app/globals.css` |
| `--space-4` | `32px` | `src/app/globals.css` |
| `--space-6` | `48px` | `src/app/globals.css` |
| `--space-12` | `96px` | `src/app/globals.css` |

## Radius

Square corners for controls and panels on the galaxy (`src/features/entry/portal-entry.tsx`, `src/features/auth/ui/sign-in-panel.tsx`).

## Shadows

No elevation shadows. Text over the sky uses `0 1px 10px rgba(0,0,0,.9)` (`src/features/entry/portal-entry.tsx`).

## Motion

- Standard easing: `cubic-bezier(0.23, 1, 0.32, 1)`, 160 to 360 ms for controls and page turns (`src/app/globals.css`).
- What bends the veil of the sky, and by how much: `FILM` in `src/features/sky/film-push.ts`.
- Under `prefers-reduced-motion` content appears without travel.

## Scrolling

- Scrollbar: 6px (`--scrollbar-size`), square thumb in `--ink-faint` at 60%, full on hover, no track (`src/app/globals.css`).
- `scroll-behavior: smooth` everywhere, off with reduced motion (`src/app/globals.css`).

## Components

- **Button:** 48px high, 1px border, square, label font. Primary has a `--signal` border, never a fill.
- **Reading column:** 640px, serif (`src/features/reader/reader.tsx`).
- **Panel:** `--void` fill, 1px `--ink-faint` border (`src/features/auth/ui/sign-in-panel.tsx`).
