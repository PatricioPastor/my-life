"use client"

import { useId, useRef } from "react"
import { useReducedMotion } from "@/features/onboarding/reader/use-reduced-motion"
import { cn } from "@/shared/lib/utils"
import { GRID_X } from "@/shared/ui/grid"
import { TITLE_LABEL, usePlaceTitle } from "@/shared/ui/place-title"
import { starInk, type Facet, type FacetEntry } from "./content"

/** Whether what is listed is all there is: it may still be coming, or have failed to. */
export type PlaceState = "ready" | "loading" | "failed"

interface FacetPlaceProps {
  facet: Facet
  entries: readonly FacetEntry[]
  state?: PlaceState
  onOpenEntry: (index: number) => void
  /** Asks again for what failed. */
  onRetry?: () => void
}

/**
 * The large title at the bottom, on the grid's first column (less its first letter's side bearing, as the label is);
 * the label it becomes is the shared place title's, under the way back. A short landscape screen shrinks and lowers it.
 */
const TITLE_HERO =
  "bottom-[calc(72px+env(safe-area-inset-bottom))] left-[calc(var(--grid-left)-var(--title-bearing))] text-[clamp(56px,11.1vw,160px)] leading-[0.82] [@media(max-height:520px)]:bottom-[calc(32px+env(safe-area-inset-bottom))] [@media(max-height:520px)]:text-[32px]"

/**
 * What scrolls when a star has more entries than the screen: everything under the label and the way back (76 px down on
 * a desktop width, 53 on a phone), which it never covers. The first pixels fade, so a row leaves instead of being cut.
 */
const SCROLL =
  "absolute inset-x-0 bottom-0 top-[calc(81px+env(safe-area-inset-top))] overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,transparent,black_1rem)] md:top-[116px] [@media(max-height:520px)]:top-[96px]"

/**
 * The list, between the grid's insets. From md it is two columns every row shares: the widest name (a logo, or a title), then the summaries, as wide
 * as the longest one or as the room left, so every summary starts at one x. Neither column stretches to the list's
 * width, so a row is only as wide as what it holds.
 */
const LIST = `absolute ${GRID_X} top-4 m-0 flex list-none flex-col gap-y-1 p-0 pb-[calc(var(--space-12)+env(safe-area-inset-bottom))] md:grid md:grid-cols-[max-content_minmax(0,max-content)]`

/** A row's part of the list's two columns, passed down from the item to the button to the line that shifts on hover. */
const COLUMNS = "md:col-span-2 md:grid md:grid-cols-subgrid"

/**
 * A facet's place: its entries from the grid's first column (the axis its small title hangs from), and its name as the
 * place's title: large on arrival, in the facet's pixel face and star color, then the small label under the way back
 * (the same motion as "Recuerdos").
 */
export function FacetPlace({ facet, entries, state = "ready", onOpenEntry, onRetry }: FacetPlaceProps) {
  const reduced = useReducedMotion()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const title = usePlaceTitle(titleRef, { reduced })
  const id = useId()
  return (
    <>
      {/* The list may fall on a bright cloud of the sky: the void behind its words, thinning toward the far side,
          and under everything else in the place. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 animate-in bg-(--scrim) fade-in duration-700 motion-reduce:animate-none md:bg-transparent md:bg-[linear-gradient(to_right,var(--scrim)_52%,transparent)]" />
      <h1
        ref={titleRef}
        data-title={title.mode}
        data-fading={title.fading}
        // The same face in both states, so the FLIP scales the very word it started from.
        className={`place-title pointer-events-none absolute m-0 font-display font-black tracking-[-0.02em] ${title.mode === "hero" ? TITLE_HERO : TITLE_LABEL}`}
        style={{ color: starInk(facet.color) }}
      >
        {/* The rise on arrival lives on the word, so it never fights the FLIP on the heading. */}
        <span className="rise-late inline-block">{facet.name}</span>
      </h1>
      <div className={SCROLL}>
        {entries.length > 0 && (
          <ol className={LIST}>
            {entries.map((entry, i) => (
              <li key={entry.slug} className={cn("rise", COLUMNS)} style={{ animationDelay: `${520 + Math.min(i, 8) * 60}ms` }}>
                <EntryRow entry={entry} id={`${id}-${i}`} onOpen={() => onOpenEntry(i)} />
              </li>
            ))}
            {state === "failed" && (
              <li className={cn("py-3", COLUMNS)}>
                <Failed onRetry={onRetry}>Puede faltar algo: no se pudo cargar la lista completa.</Failed>
              </li>
            )}
          </ol>
        )}
        {entries.length === 0 && (
          <div className={`rise-late absolute ${GRID_X} top-4 font-serif text-[length:var(--type-2)] leading-[1.4] text-ink`}>
            {state === "ready" && <p className="m-0 py-4">{facet.empty}</p>}
            {state === "loading" && (
              <p role="status" className="m-0 py-4 text-ink-muted">
                Cargando…
              </p>
            )}
            {state === "failed" && <Failed onRetry={onRetry}>No se pudo cargar la lista. Revisa tu conexión y vuelve a probar.</Failed>}
          </div>
        )}
      </div>
    </>
  )
}

function Failed({ children, onRetry }: { children: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 font-serif text-[length:var(--type-1)] leading-[1.4] text-ink md:col-span-2">
      <p className="m-0">{children}</p>
      <button type="button" onClick={onRetry} data-magnetic="light" className="press min-h-11 underline decoration-signal underline-offset-4">
        Reintentar
      </button>
    </div>
  )
}

/**
 * One entry, one button: from the axis, on one line, the full logo (or the title, when there is none), then after a
 * fixed gap the summary. They read as one line of type: the summary sits on the logo's baseline (an image's is its
 * foot, a wordmark's own where it has no descender), and the pair is centred in the row. The logo sits in the list's
 * first column and the summary in its second, so every row's summary starts at the same x. A phone stacks the logo over
 * the summary, both on the axis, with the same air between any two whatever they hold. The button ends where its row's content does, so the cursor's frame and the focus ring
 * hug it; on a phone it spans the column, for a wide target. It is named by what it is: the title and the summary. The
 * meta is left to the case study.
 */
function EntryRow({ entry, id, onOpen }: { entry: FacetEntry; id: string; onOpen: () => void }) {
  const ids = { name: `${id}-name`, summary: `${id}-summary` }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-labelledby={entry.summary ? `${ids.name} ${ids.summary}` : ids.name}
      data-magnetic="light"
      data-cursor-label="Abrir"
      data-ship-entry={entry.slug}
      data-ship-name={entry.title}
      className={cn("row press relative flex min-h-[72px] items-center text-left max-md:min-h-14 max-md:w-full max-md:py-3.5 [@media(max-height:520px)]:min-h-[56px]", COLUMNS)}
    >
      {/* The hover and focus mark hangs in the margin, so the row's own edge stays on the axis. */}
      <span className="mark absolute top-1/2 -left-4 size-2 -translate-y-1/2 bg-signal" />
      <span className={cn("shift flex max-md:w-full max-md:flex-col max-md:gap-1.5 md:items-baseline", COLUMNS)}>
        <span id={ids.name}>
          {entry.logo ? (
            // The full logo, a vector from public/ (next/image would serve it as is), kept to the row's height.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={entry.logo} alt={entry.title} draggable={false} className="block h-6 w-auto max-w-full md:h-7" />
          ) : (
            <span className="font-serif text-[length:var(--type-3)] leading-[1.2] break-words text-ink md:text-[30px]">
              {entry.mark && (
                // Decoration only, since the name beside it says the same; its tip dips a hair under the baseline to
                // sit optically on it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={entry.mark} alt="" draggable={false} className="mr-3 inline-block h-[0.7em] w-auto align-[-0.06em]" />
              )}
              {entry.title}
            </span>
          )}
        </span>
        {/* The gap before it is its own (2rem), so a list with no summary keeps no empty column after its names. */}
        {entry.summary && (
          <span id={ids.summary} className="font-serif text-[length:var(--type-1)] leading-[1.4] text-ink-muted md:pl-(--space-4)">
            {entry.summary}
          </span>
        )}
      </span>
    </button>
  )
}
