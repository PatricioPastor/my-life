# my-life design tokens

The rules for using them are in [`DESIGN.md`](../DESIGN.md).

Read from the project on 2026-12-26. Artboards cannot load the site's web fonts, so they use the fallback each family declares.

## Colors

| Token | Value | Usage | Source |
| --- | --- | --- | --- |
| `--void` | `#0B0613` | Page background | `src/shared/lib/palette.ts` |
| `--ink` | `#FBFEF9` | Text | `src/shared/lib/palette.ts` |
| `--ink-muted` | `ink at 68%` | Secondary text | `src/features/journey/theme.ts` |
| `--ink-faint` | `ink at 24%` | Hairlines and quiet borders | `src/features/journey/theme.ts` |
| `--signal` | `#FFC600` | UI accents only: primary border, focus, marks | `src/shared/lib/palette.ts` |
| `--scrim` | `void at 86%` | Behind text over the sky | `src/features/journey/theme.ts` |
| `--star-0` to `--star-3` | `#BFD0F5 #74DCE8 #F9B4F5 #F4EEFC` | A star, its name and its place title: ice, cyan, blush, pearl | `src/shared/lib/palette.ts` (`STAR_COLORS`) |
| `gas` | plum `#2A1640 #4B2560 #74408A`, magenta `#B80F78 #E63BAA`, blush `#F9B4F5`; cold `#2F4C8C #BFD0F5 #74DCE8` | The galaxies and the stream, in four ramps of eight flat tones | `src/shared/lib/palette.ts` (`NEBULA`), `src/features/sky/galaxies.ts` (`RAMPS`) |
| `sparks` | `#F2A35E #EF5A5A` | Single cells, a planet's debris and one planet | `src/features/sky/galaxies.ts` (`SPARKS`) |
| `rings` | `#F4EEFC #BFD0F5 #EE6CC6 #8F62D6` | Portal, never text | `src/features/portal/portal-palette.ts` |
| `paints` | Nácar `#B0C8FF #FF5A1F #19D8FF`, Brasa `#FF7A14 #FF3A22 #4DEBFF`, Marea `#1676FF #FF7440 #FFC600`, Jade `#00AFC0 #FFB01F #FF7F5C`, Cereza `#F5122E #FFE7A6 #6FE9FF`, Noche `#6A35FF #22F0FF #FF6AD5`, Ónix `#4E4472 #F2AC32 #FF4B3A`, Rally `#F6CE96 #4C7EFF #FF4A2A`, Chicle `#FFC2EA #FF1F9C #5AF0FF`, Monte `#A98F3C #FF6A14 #3F9DFF`, Cromo `#5C7099 #A8C2F0 #FF3DE0`, Dulce `#FF7FA6 #3FC4FF #FFE66B` | The ship: hull at half light, wings and glass of each paint. Its flame, its shadow and its lit side are beside them | `src/features/ship/looks/paints.ts` (`PAINTS`) |
| `trails` | Fuego `#FFCB3D #FF5A14 #B8120E`, Hielo `#CFEFFF #6FC3FF #2F5FD8`, Iris `#4FDCF5 #4C8DFF #9A5CFF #F04BC8 #FF8A5C`, Burbujas `#FFD0F4 #C98BFF #6A48E0`, Astros `#FFD468 #FFB84D #D9582A`, Píxeles `#FFF07A #FF9A4D #FF3D8B #B52BE8 #5B2BFF`, Trenza `#8CEBFF #2E9BE8 #FF8A66 #D93A5C` | What the engines blow, when it is not the paint's own; the shots, the sparks and the aura take its flame | `src/features/ship/looks/trails.ts` (`TRAILS`), form in `src/features/ship/particles/figures.ts` and `exhausts.ts` |

The ship's tones and what is under each of its characters come from its paint, and those of its engines from its trail: `src/features/ship/solid/tones.ts`. Auras: `src/features/ship/looks/auras.ts`, drawn in `src/features/ship/aura/`. The band of void round it is 0.6 of a character wide (`MARGIN` in `src/features/ship/solid/ship-painter.ts`).

The sky's grid is 6 px (`SKY.pixel`), and a planet is drawn in squares of half that. Galaxies: `src/features/sky/galaxies.ts`. Planets: `src/features/sky/planets.ts`.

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
- What bends the gas of the sky, and by how much: `PUSH` in `src/features/sky/push.ts`. How fast it turns: `TURN` and `FLOW` in `src/features/sky/gas-glsl.ts`.
- A comet every 23 s at most, for 1.5 s: `src/features/sky/comets.ts`.
- Under `prefers-reduced-motion` content appears without travel.

## Scrolling

- Scrollbar: 6px (`--scrollbar-size`), square thumb in `--ink-faint` at 60%, full on hover, no track (`src/app/globals.css`).
- `scroll-behavior: smooth` everywhere, off with reduced motion (`src/app/globals.css`).

## Components

- **Button:** 48px high, 1px border, square, label font. Primary has a `--signal` border, never a fill.
- **Reading column:** 640px, serif (`src/features/reader/reader.tsx`).
- **Panel:** `--void` fill, 1px `--ink-faint` border (`src/features/auth/ui/sign-in-panel.tsx`).
